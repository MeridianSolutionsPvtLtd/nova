import json
import os
import logging
from typing import Any, Dict, Iterable, Optional, Type

import numpy as np
import fitz
import pandas as pd
from crewai.tools import BaseTool
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)

# ---------------- OCR ENGINE ----------------
_easyocr_reader = None

def _get_easyocr_reader():
    """EasyOCR model load is slow (seconds); do it once per process."""
    global _easyocr_reader
    if _easyocr_reader is None:
        import easyocr
        _easyocr_reader = easyocr.Reader(["en"], gpu=False, verbose=False)
    return _easyocr_reader


def _rasterize(page, zoom: float = 2.0) -> np.ndarray:
    pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
    return np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)


def _tesseract_page(img: np.ndarray) -> str:
    import pytesseract
    return pytesseract.image_to_string(img)


def _easyocr_page(img: np.ndarray) -> str:
    return "\n".join(_get_easyocr_reader().readtext(img, detail=0, paragraph=True))


_OCR_ENGINES = [("tesseract", _tesseract_page), ("easyocr", _easyocr_page)]


def _ocr_fallback(
    file_path: Optional[str] = None,
    page_numbers: Optional[Iterable[int]] = None,
    data: Optional[bytes] = None,
) -> Dict[str, Any]:
    """
    OCR fallback with status tracking.

    file_path / data: PDF on disk, or raw bytes (no temp file needed).
    page_numbers:     1-based pages to OCR; None = all pages.

    Returns (on success):
        ocr_used, ocr_engine,
        ocr_text  - all page text joined (unchanged for existing callers)
        ocr_pages - [{"page": int, "text": str}, ...]
    """
    try:
        doc = fitz.open(stream=data, filetype="pdf") if data is not None else fitz.open(file_path)
    except Exception as e:
        return {"ocr_used": False, "ocr_error": f"Rasterization failed: {e}"}

    with doc:
        if page_numbers:
            targets = sorted({n for n in page_numbers if 1 <= n <= doc.page_count})
        else:
            targets = list(range(1, doc.page_count + 1))

        for engine_name, ocr_page in _OCR_ENGINES:
            try:
                pages = []
                for n in targets:
                    img = _rasterize(doc[n - 1])   # one page in memory at a time
                    pages.append({"page": n, "text": (ocr_page(img) or "").strip()})
            except Exception as e:
                logger.warning(f"{engine_name} failed: {e}")
                continue

            if any(p["text"] for p in pages):
                return {
                    "ocr_used": True,
                    "ocr_engine": engine_name,
                    "ocr_text": "\n".join(p["text"] for p in pages if p["text"]),
                    "ocr_pages": pages,
                }

    return {"ocr_used": False, "ocr_error": "OCR failed on both engines"}


# ---------------- DATAFRAME HANDLER ----------------
def _dataframe_to_payload(df: pd.DataFrame, name="default") -> Dict[str, Any]:
    """Improved structured dataframe output"""

    # Normalize columns
    df.columns = [str(c).strip() for c in df.columns]

    # Drop fully empty rows
    df = df.dropna(how="all")

    row_count = len(df)

    # Smart truncation
    preview_df = df if row_count <= 500 else df.head(200)

    return {
        "name": name,
        "columns": list(df.columns),
        "row_count": int(row_count),
        "preview_rows": preview_df.fillna("").to_dict(orient="records"),
        "truncated": row_count > 500,
        "data_quality": {
            "empty_rows_removed": True,
            "column_count": len(df.columns)
        }
    }


# ---------------- INPUT SCHEMA ----------------
class FileExtractorInput(BaseModel):
    file_path: str = Field(..., description="Absolute path to file")


# ---------------- MAIN TOOL ----------------
class FileExtractorTool(BaseTool):
    name: str = "extract_data_from_file"
    description: str = "Extract text and tables from PDF, DOCX, PPTX, HTML, CSV, Excel, JSON, TXT and MD files"
    args_schema: Type[BaseModel] = FileExtractorInput

    def _run(self, file_path: str) -> str:
        
        if not file_path or not os.path.exists(file_path):
            raise FileNotFoundError("Requested extraction file was not found")

        ext = os.path.splitext(file_path)[1].lower()

        try:
            if ext in {".pdf", ".docx", ".pptx", ".html", ".htm"}:
                from nova.files.extractors import extract_local_document
                with open(file_path, "rb") as source:
                    result = extract_local_document(source.read(), file_path, max_chars=15000)
                if result["status"] in {"failed", "empty"}:
                    raise ValueError(result.get("error") or "Document contains no readable text")
                return json.dumps({
                    "file_type": ext,
                    "text_length": len(result["text"]),
                    "text_preview": result["text"],
                    "extraction_quality": result["status"],
                    "extraction_engine": result["engine"],
                    "metadata": result["metadata"],
                    "truncated": result["truncated"],
                    "ocr_metadata": {"ocr_used": result["metadata"].get("ocr_used", False)},
                }, indent=2)
            # ---------------- TEXT ----------------
            if ext in [".txt", ".md"]:
                with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
                    text = f.read()

                return json.dumps({
                    "file_type": ext,
                    "text_length": len(text),
                    "text_preview": text[:15000]
                }, indent=2)

            # ---------------- JSON ----------------
            if ext == ".json":
                with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
                    data = json.load(f)

                return json.dumps({
                    "file_type": ext,
                    "keys": list(data.keys()) if isinstance(data, dict) else "list",
                    "preview": str(data)[:15000]
                }, indent=2)

            # ---------------- CSV ----------------
            if ext == ".csv":
                df = None

                for enc in ["utf-8", "latin-1", "cp1252", "utf-16"]:
                    try:
                        df = pd.read_csv(file_path, encoding=enc)
                        break
                    except Exception:
                        continue

                if df is None:
                    raise ValueError("CSV decoding failed")

                return json.dumps({
                    "file_type": ext,
                    "structure": _dataframe_to_payload(df, "csv"),
                    "extraction_quality": "good"
                }, indent=2)

            # ---------------- EXCEL ----------------
            if ext in [".xlsx", ".xls"]:
                sheets = pd.read_excel(file_path, sheet_name=None)

                payload = {}
                for name, df in sheets.items():
                    payload[name] = _dataframe_to_payload(df, name)

                return json.dumps({
                    "file_type": ext,
                    "sheet_count": len(payload),
                    "sheets": payload,
                    "extraction_quality": "good"
                }, indent=2)

            raise ValueError(f"Unsupported file type: {ext}")

        except Exception:
            logger.warning("File extraction failed", exc_info=True)
            raise
