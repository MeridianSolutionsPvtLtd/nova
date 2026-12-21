"""
Per-modality extraction helpers for the ingestion layer.

Every extractor takes raw bytes and returns a plain result dict:
    {"text", "engine", "status", "truncated", "error", "metadata"}

Extractors never raise on bad content. A file that cannot be read comes back
with status "failed" and an error string, so one unreadable attachment can
never abort an agent run.
"""
import importlib
import asyncio
import io
import logging
import os
from typing import Any, Dict, Optional, List

logger = logging.getLogger(__name__)

# ─── Extraction status values ───
STATUS_OK = "ok"
STATUS_PARTIAL = "partial"    # text recovered but degraded (OCR, truncation, neutralised content)
STATUS_EMPTY = "empty"        # extractor ran, found nothing (silent audio, blank scan)
STATUS_FAILED = "failed"      # extractor errored; file unusable as context

# Modality services, imported lazily so a missing optional SDK only disables
# that one modality.
_SERVICE_MODULES = {
    "keyvault_service": "nova.secrets.key_vault",
    "speech_service": "nova.integrations.azure_ai.speech_service",
    "vision_service": "nova.integrations.azure_ai.vision_service",
}


def _load_service(module_name: str, attr: str):
    """Lazily import a modality service. Returns None if unavailable."""
    try:
        module = importlib.import_module(_SERVICE_MODULES[module_name])
        return getattr(module, attr, None)
    except Exception as e:
        logger.warning(f"[INGEST] Service {module_name}.{attr} unavailable: {e}")
        return None


async def _resolve_credentials(user_id: Optional[str], keys: list, per_user: bool = False) -> Dict[str, Any]:
    """
    Credentials for a provider call.

    Agent traffic defaults to platform credentials (an empty dict makes the
    services fall through to settings.*), because a user who built a custom
    agent has not necessarily configured their own Azure keys. Arena traffic
    passes per_user=True to keep using the encrypted per-user credentials.
    """
    if not per_user or not user_id:
        return {}

    get_user_credentials = _load_service("keyvault_service", "get_user_credentials")
    if get_user_credentials is None:
        return {}
    try:
        return await get_user_credentials(user_id, keys) or {}
    except Exception as e:
        logger.warning(f"[INGEST] Per-user credential lookup failed for {user_id}: {e}")
        return {}


def _result(
    text: str = "",
    engine: str = "none",
    status: str = STATUS_OK,
    truncated: bool = False,
    error: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
    pages: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    return {
        "text": text,
        "engine": engine,
        "status": status,
        "truncated": truncated,
        "error": error,
        "metadata": metadata or {},
        "pages": pages,
    }


def _truncate(text: str, limit: int) -> tuple:
    """Returns (text, was_truncated)."""
    body = text or ""
    if len(body) <= limit:
        return body, False
    return body[:limit], True


# ─────────────────────────── TEXT ───────────────────────────
async def extract_text(data: bytes, filename: str, user_id: str = None,
                       max_chars: int = 60000, per_user_credentials: bool = False) -> Dict[str, Any]:
    if filename.lower().endswith((".html", ".htm")):
        return await asyncio.to_thread(extract_local_document, data, filename, max_chars)
    for encoding in ("utf-8", "utf-16", "latin-1"):
        try:
            decoded = data.decode(encoding)
            body, truncated = _truncate(decoded, max_chars)
            return _result(
                text=body,
                engine=f"decode:{encoding}",
                status=STATUS_OK if body.strip() else STATUS_EMPTY,
                truncated=truncated,
                metadata={"encoding": encoding, "raw_chars": len(decoded)},
            )
        except UnicodeDecodeError:
            continue

    decoded = data.decode("utf-8", errors="replace")
    body, truncated = _truncate(decoded, max_chars)
    return _result(
        text=body,
        engine="decode:replace",
        status=STATUS_PARTIAL,
        truncated=truncated,
        error="File contained bytes that are not valid text; undecodable characters were replaced.",
    )


# ─────────────────────────── AUDIO ───────────────────────────
async def extract_audio(data: bytes, filename: str, user_id: str = None,
                        max_chars: int = 60000, per_user_credentials: bool = False) -> Dict[str, Any]:
    speech_to_text = _load_service("speech_service", "speech_to_text")
    if speech_to_text is None:
        return _result(status=STATUS_FAILED, error="Speech service is unavailable on this deployment.")

    creds = await _resolve_credentials(
        user_id, ["AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION"], per_user_credentials
    )

    try:
        result = await speech_to_text(data, credentials=creds, auto_detect_language=False)
    except Exception as e:
        logger.error(f"[INGEST] STT failed for {filename}: {e}", exc_info=True)
        return _result(engine="azure_speech", status=STATUS_FAILED, error=f"Transcription failed: {e}")

    transcript = (result or {}).get("text", "") or ""
    segments = (result or {}).get("segments", []) or []

    if not transcript.strip():
        return _result(
            engine="azure_speech",
            status=STATUS_EMPTY,
            error="No speech was detected in the audio.",
            metadata={"segment_count": 0},
        )

    body, truncated = _truncate(transcript, max_chars)
    logger.info(f"[INGEST] Transcribed {filename}: {len(segments)} segments, {len(transcript)} chars")
    return _result(
        text=body,
        engine="azure_speech",
        status=STATUS_PARTIAL if truncated else STATUS_OK,
        truncated=truncated,
        metadata={"segment_count": len(segments), "transcript_chars": len(transcript)},
    )


# ─────────────────────────── DOCUMENTS ───────────────────────────
def _build_paged_result(pages: List[Dict[str, Any]], max_chars: int):
    """Truncate a page list to max_chars; return (text, kept_pages, truncated)."""
    kept, total, truncated = [], 0, False
    for p in pages:
        header = f"[page {p['page']}]\n"
        block_len = len(header) + len(p["text"]) + 2   # +2 for the "\n\n" joiner
        if total + block_len > max_chars:
            remaining = max_chars - total - len(header)
            if remaining > 200:   # keep a partial page only if it's worth it
                kept.append({**p, "text": p["text"][:remaining], "truncated": True})
            truncated = True
            break
        kept.append(p)
        total += block_len

    text = "\n\n".join(f"[page {p['page']}]\n{p['text']}" for p in kept)
    return text, kept, truncated

def _pymupdf_extract(data: bytes, max_chars: int) -> Optional[Dict[str, Any]]:
    """Local PDF text-layer extraction. No network, no per-page billing."""
    try:
        import fitz
    except Exception:
        return None

    try:
        with fitz.open(stream=data, filetype="pdf") as doc:
            page_count = doc.page_count
            pages, empty_pages, running = [], [], 0
            for i, page in enumerate(doc):
                page_text = (page.get_text() or "").strip()
                if not page_text:
                    empty_pages.append(i + 1)        # likely a scanned page
                    continue
                pages.append({"page": i + 1, "text": page_text, "ocr": False})
                running += len(page_text)
                if running >= max_chars:             # same early stop as before
                    break
    except Exception as e:
        logger.warning(f"[INGEST] PyMuPDF extraction failed: {e}")
        return None

    if not pages:
        return None

    text, kept, truncated = _build_paged_result(pages, max_chars)
    return _result(
        text=text,
        engine="pymupdf",
        status=STATUS_PARTIAL if truncated else STATUS_OK,
        truncated=truncated,
        metadata={"page_count": page_count, "empty_pages": empty_pages},
        pages=kept,
    )


def _ocr_extract(data: bytes, max_chars: int) -> Optional[Dict[str, Any]]:
    """Last-resort OCR for scanned PDFs. Reuses the existing tool engine."""
    try:
        from nova.tools.builtin.extract_data_from_file import _ocr_fallback

        ocr = _ocr_fallback(data=data) or {}
        if not (ocr.get("ocr_text") or "").strip():
            return None

        pages = [
            {"page": p["page"], "text": p["text"], "ocr": True}
            for p in ocr.get("ocr_pages") or [] if p["text"]
        ]
        body, kept, truncated = _build_paged_result(pages, max_chars)

        return _result(
            text=body,
            engine=f"ocr:{ocr.get('ocr_engine') or 'unknown'}",
            status=STATUS_PARTIAL,
            truncated=truncated,
            metadata={"ocr_used": True},
            pages=kept,
        )
    except Exception as e:
        logger.warning(f"[INGEST] OCR fallback failed: {e}")
        return None

MAX_OCR_FILL_PAGES = 20   # cap inline OCR work; raise it for the background indexing path

def _fill_scanned_pages(result: Dict[str, Any], data: bytes, max_chars: int,
                        max_fill_pages: int) -> Dict[str, Any]:
    """OCR pages that had no text layer and merge them into a PyMuPDF result.
    Never raises: on any failure, returns the original result unchanged."""
    empty = result.get("metadata", {}).get("empty_pages") or []
    if not empty:
        return result

    to_fill = empty[:max_fill_pages]
    try:
        from nova.tools.builtin.extract_data_from_file import _ocr_fallback
        ocr = _ocr_fallback(data=data, page_numbers=to_fill)
    except Exception as e:
        logger.warning(f"[INGEST] OCR fill for scanned pages failed: {e}")
        return result

    filled = [
        {"page": p["page"], "text": p["text"], "ocr": True}
        for p in ocr.get("ocr_pages") or [] if p["text"]
    ]
    if not filled:
        return result

    merged = sorted(result["pages"] + filled, key=lambda p: p["page"])
    text, kept, truncated = _build_paged_result(merged, max_chars)
    result.update(
        text=text,
        pages=kept,
        truncated=truncated,
        engine=f"pymupdf+ocr:{ocr.get('ocr_engine') or 'unknown'}",
        status=STATUS_PARTIAL,   # some content is OCR, so lower confidence
    )
    result["metadata"]["ocr_filled_pages"] = [p["page"] for p in filled]
    result["metadata"]["empty_pages"] = [n for n in empty if n not in result["metadata"]["ocr_filled_pages"]]
    return result


def _extract_pdf(data: bytes, max_chars: int,
                 max_fill_pages: int = MAX_OCR_FILL_PAGES) -> Dict[str, Any]:
    """Text layer first, OCR the gaps, full OCR as last resort."""
    result = _pymupdf_extract(data, max_chars)
    if result:
        return _fill_scanned_pages(result, data, max_chars, max_fill_pages)

    return _ocr_extract(data, max_chars) or _result(
        status=STATUS_FAILED,
        error="No readable PDF text; local OCR was unavailable or found no text.",
    )

def _flatten_document_result(result: Any, max_chars: int) -> Dict[str, Any]:
    """Flatten an Azure Document Intelligence payload into prompt-ready text."""
    data = result if isinstance(result, dict) else {}
    sections = []

    content = (data.get("content") or "").strip()
    if content:
        sections.append(content)

    kv_pairs = data.get("key_value_pairs") or []
    if kv_pairs:
        lines = []
        for pair in kv_pairs[:120]:
            key = ((pair.get("key") or {}).get("content") or "").strip()
            value = ((pair.get("value") or {}) or {}).get("content") if pair.get("value") else ""
            if key:
                lines.append(f"{key}: {(value or '').strip()}")
        if lines:
            sections.append("[Detected fields]\n" + "\n".join(lines))

    tables = data.get("tables") or []
    for t_index, table in enumerate(tables[:10]):
        grid = {}
        for cell in table.get("cells") or []:
            grid.setdefault(cell.get("row_index", 0), {})[cell.get("column_index", 0)] = (
                cell.get("content") or ""
            ).strip()
        if not grid:
            continue
        rows = []
        for row_index in sorted(grid)[:60]:
            row = grid[row_index]
            rows.append(" | ".join(row.get(c, "") for c in sorted(row)))
        sections.append(f"[Table {t_index + 1}]\n" + "\n".join(rows))

    joined = "\n\n".join(s for s in sections if s.strip())
    if not joined.strip():
        return _result(engine="azure_document_intelligence", status=STATUS_EMPTY)

    body, truncated = _truncate(joined, max_chars)
    return _result(
        text=body,
        engine="azure_document_intelligence",
        status=STATUS_PARTIAL if truncated else STATUS_OK,
        truncated=truncated,
        metadata={
            "page_count": len(data.get("pages_info") or []),
            "table_count": len(tables),
            "kv_pair_count": len(kv_pairs),
        },
    )


def extract_local_document(data: bytes, filename: str, max_chars: int = 60000,
                           max_fill_pages: int = MAX_OCR_FILL_PAGES) -> Dict[str, Any]:
    """Shared synchronous readers; safe to call from the native tool's worker thread."""
    extension = os.path.splitext(filename)[1].lower()
    blocks = []
    metadata = {}
    try:
        if data.startswith(b"%PDF-") or extension == ".pdf":
            return _extract_pdf(data, max_chars, max_fill_pages)
        if extension in {".html", ".htm"}:
            from bs4 import BeautifulSoup
            soup = BeautifulSoup(data, "html.parser")
            for element in soup(["script", "style", "noscript"]):
                element.decompose()
            blocks.append(soup.get_text("\n", strip=True))
            engine = "beautifulsoup"
        elif extension == ".docx":
            from docx import Document
            from docx.oxml.ns import qn
            from docx.table import Table
            from docx.text.paragraph import Paragraph
            document = Document(io.BytesIO(data))
            # Walk XML children to preserve paragraph/table order.
            for child in document.element.body:
                if child.tag == qn("w:p"):
                    blocks.append(Paragraph(child, document).text)
                elif child.tag == qn("w:tbl"):
                    table = Table(child, document)
                    blocks.append("\n".join(" | ".join(cell.text for cell in row.cells) for row in table.rows))
            engine = "python-docx"
            metadata = {"paragraph_count": len(document.paragraphs), "table_count": len(document.tables)}
        elif extension == ".pptx":
            from pptx import Presentation
            presentation = Presentation(io.BytesIO(data))
            for index, slide in enumerate(presentation.slides, 1):
                blocks.append(f"[slide {index}]")
                for shape in slide.shapes:
                    if shape.has_text_frame:
                        blocks.append(shape.text)
                    if shape.has_table:
                        blocks.append("\n".join(" | ".join(cell.text for cell in row.cells) for row in shape.table.rows))
            engine = "python-pptx"
            metadata = {"slide_count": len(presentation.slides)}
        else:
            return _result(status=STATUS_FAILED, error=f"No local reader for {extension}; convert to PDF or DOCX.")
        text, truncated = _truncate("\n\n".join(block for block in blocks if block.strip()), max_chars)
        return _result(text=text, engine=engine, metadata=metadata, truncated=truncated,
                       status=STATUS_PARTIAL if truncated else (STATUS_OK if text else STATUS_EMPTY))
    except ImportError as exc:
        return _result(status=STATUS_FAILED, error=f"Local document reader dependency unavailable: {exc.name}")
    except Exception:
        logger.warning("[INGEST] Local document reader failed for %s", extension, exc_info=True)
        return _result(status=STATUS_FAILED, error="Document could not be read; it may be damaged, encrypted, or incorrectly named.")


async def extract_document(data: bytes, filename: str, user_id: str = None,
                           max_chars: int = 60000, per_user_credentials: bool = False) -> Dict[str, Any]:
    """
    Local document readers and PDF OCR only. No cloud service is invoked.
    Credential arguments remain for compatibility with the modality dispatcher.
    """
    return await asyncio.to_thread(extract_local_document, data, filename, max_chars)


# ─────────────────────────── TABULAR ───────────────────────────
def _tabular_extract(data: bytes, filename: str, max_chars: int, max_rows: int) -> Dict[str, Any]:
    try:
        import pandas as pd
    except Exception:
        return _result(status=STATUS_FAILED, error="pandas is not installed.")

    lower = filename.lower()
    frames = {}

    try:
        if lower.endswith((".xlsx", ".xls")):
            excel = pd.read_excel(io.BytesIO(data), sheet_name=None)
            frames = {str(name): df for name, df in (excel or {}).items()}
        else:
            separator = "\t" if lower.endswith(".tsv") else None    # None = sniff
            frames = {
                "data": pd.read_csv(io.BytesIO(data), sep=separator, engine="python", on_bad_lines="skip")
            }
    except Exception as e:
        return _result(engine="pandas", status=STATUS_FAILED, error=f"Could not parse table: {e}")

    sections = []
    metadata = {"sheets": {}}

    for name, df in frames.items():
        if df is None or df.empty:
            continue
        rows, cols = df.shape
        metadata["sheets"][name] = {"rows": int(rows), "columns": int(cols)}
        preview = df.head(max_rows)
        sections.append(
            f"[Sheet: {name}] {rows} rows x {cols} columns\n"
            f"Columns: {', '.join(str(c) for c in df.columns)}\n"
            f"{preview.to_csv(index=False)}"
            + (f"\n[... {rows - max_rows} further rows not shown ...]" if rows > max_rows else "")
        )

    if not sections:
        return _result(engine="pandas", status=STATUS_EMPTY, metadata=metadata)

    body, truncated = _truncate("\n\n".join(sections), max_chars)
    return _result(
        text=body,
        engine="pandas",
        status=STATUS_PARTIAL if truncated else STATUS_OK,
        truncated=truncated,
        metadata=metadata,
    )


async def extract_tabular(data: bytes, filename: str, user_id: str = None,
                          max_chars: int = 60000, per_user_credentials: bool = False) -> Dict[str, Any]:
    return await asyncio.to_thread(_tabular_extract, data, filename, max_chars, 200)


# ─────────────────────────── IMAGES ───────────────────────────
def _flatten_vision_result(result: Any) -> Dict[str, Any]:
    """Azure Vision returns SDK objects; pull out caption, OCR lines and tags."""
    out = {"caption": "", "confidence": None, "lines": [], "tags": []}

    caption = getattr(result, "caption", None)
    if caption is not None:
        out["caption"] = getattr(caption, "text", "") or ""
        out["confidence"] = getattr(caption, "confidence", None)

    read = getattr(result, "read", None)
    if read is not None:
        for block in getattr(read, "blocks", []) or []:
            for line in getattr(block, "lines", []) or []:
                text = getattr(line, "text", "") or ""
                if text.strip():
                    out["lines"].append(text.strip())

    tags = getattr(result, "tags", None)
    if tags is not None:
        for tag in getattr(tags, "list", []) or []:
            name = getattr(tag, "name", "") or ""
            if name:
                out["tags"].append(name)

    return out


async def extract_image(data: bytes, filename: str, user_id: str = None,
                        max_chars: int = 60000, per_user_credentials: bool = False) -> Dict[str, Any]:
    analyze_image = _load_service("vision_service", "analyze_image")
    if analyze_image is None:
        return _result(status=STATUS_FAILED, error="Vision service is unavailable on this deployment.")

    creds = await _resolve_credentials(
        user_id, ["AZURE_VISION_ENDPOINT", "AZURE_VISION_API_KEY"], per_user_credentials
    )

    try:
        raw = await asyncio.to_thread(analyze_image, data, creds)
    except Exception as e:
        logger.error(f"[INGEST] Vision failed for {filename}: {e}", exc_info=True)
        return _result(engine="azure_vision", status=STATUS_FAILED, error=f"Image analysis failed: {e}")

    flat = _flatten_vision_result(raw)
    sections = []
    if flat["caption"]:
        sections.append(f"[Image description] {flat['caption']}")
    if flat["tags"]:
        sections.append("[Detected objects/tags] " + ", ".join(flat["tags"][:25]))
    if flat["lines"]:
        sections.append("[Text found in image]\n" + "\n".join(flat["lines"]))

    if not sections:
        return _result(engine="azure_vision", status=STATUS_EMPTY)

    body, truncated = _truncate("\n\n".join(sections), max_chars)
    return _result(
        text=body,
        engine="azure_vision",
        status=STATUS_PARTIAL if truncated else STATUS_OK,
        truncated=truncated,
        metadata={
            "caption_confidence": flat["confidence"],
            "ocr_line_count": len(flat["lines"]),
            "tag_count": len(flat["tags"]),
        },
    )


# ─── Dispatch table, keyed by InputNormalizer kind ───
EXTRACTORS = {
    "text": extract_text,
    "audio": extract_audio,
    "document": extract_document,
    "tabular": extract_tabular,
    "image": extract_image,
}


async def extract(kind: str, data: bytes, filename: str, user_id: str = None,
                  max_chars: int = 60000, per_user_credentials: bool = False) -> Dict[str, Any]:
    handler = EXTRACTORS.get(kind)
    if handler is None:
        return _result(status=STATUS_FAILED, error=f"No extractor for kind '{kind}'.")
    return await handler(
        data,
        filename,
        user_id=user_id,
        max_chars=max_chars,
        per_user_credentials=per_user_credentials,
    )
