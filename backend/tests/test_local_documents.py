"""Document-format and failure regressions shared by upload and agent tools."""
import asyncio
import io
import json

import pytest
from docx import Document

from nova.files import extractors


def word_bytes():
    document = Document()
    document.add_paragraph("Employee policy हिंदी")
    document.add_table(rows=1, cols=2).rows[0].cells[0].text = "Leave balance"
    document.add_paragraph("Closing paragraph")
    output = io.BytesIO()
    document.save(output)
    return output.getvalue()


def test_docx_order_tables_unicode_and_bound():
    data = word_bytes()
    result = extractors.extract_local_document(data, "policy.docx")
    assert result["status"] == "ok"
    assert result["engine"] == "python-docx"
    assert result["text"].index("policy") < result["text"].index("Leave balance") < result["text"].index("Closing")
    assert "हिंदी" in result["text"]
    bounded = extractors.extract_local_document(data, "policy.docx", 10)
    assert bounded["truncated"] and len(bounded["text"]) == 10


def test_upload_docx_never_needs_cloud(monkeypatch):
    def no_cloud(*args):
        pytest.fail("Digital DOCX should not load a cloud service")
    monkeypatch.setattr(extractors, "_load_service", no_cloud)
    assert asyncio.run(extractors.extract_document(word_bytes(), "policy.docx"))["status"] == "ok"


def test_corrupt_document_is_explicit_failure(monkeypatch):
    def no_cloud(*args):
        pytest.fail("Failed local extraction must not contact a cloud service")
    monkeypatch.setattr(extractors, "_load_service", no_cloud)
    result = asyncio.run(extractors.extract_document(b"invalid", "broken.docx"))
    assert result["status"] == "failed" and result["error"] and not result["text"]


def test_pptx_slide_and_table():
    from pptx import Presentation
    from pptx.util import Inches
    presentation = Presentation()
    slide = presentation.slides.add_slide(presentation.slide_layouts[5])
    slide.shapes.title.text = "Onboarding"
    slide.shapes.add_table(1, 1, Inches(1), Inches(2), Inches(4), Inches(1)).table.cell(0, 0).text = "Day one"
    output = io.BytesIO()
    presentation.save(output)
    result = extractors.extract_local_document(output.getvalue(), "slides.pptx")
    assert result["status"] == "ok"
    assert all(text in result["text"] for text in ["[slide 1]", "Onboarding", "Day one"])


def test_native_tool_shares_docx_reader_and_raises(tmp_path):
    from nova.tools.builtin.extract_data_from_file import FileExtractorTool
    path = tmp_path / "policy.docx"
    path.write_bytes(word_bytes())
    tool = FileExtractorTool()
    result = json.loads(tool._run(str(path)))
    assert result["extraction_engine"] == "python-docx"
    assert "Leave balance" in result["text_preview"]
    path.write_bytes(b"corrupt")
    with pytest.raises(ValueError):
        tool._run(str(path))


def test_html_removes_scripts():
    result = asyncio.run(extractors.extract_text(b"<h1>Policy</h1><script>secret()</script>", "policy.html"))
    assert result["text"] == "Policy"


def test_pdf_local_and_ocr_fallback(monkeypatch):
    import fitz
    from nova.tools.builtin import extract_data_from_file

    with fitz.open() as document:
        document.new_page().insert_text((72, 72), "Local PDF policy")
        data = document.tobytes()
    result = extractors.extract_local_document(data, "policy.pdf")
    assert result["engine"] == "pymupdf" and "Local PDF policy" in result["text"]

    with fitz.open() as document:
        document.new_page()
        scan = document.tobytes()
    monkeypatch.setattr(extract_data_from_file, "_OCR_ENGINES", [("test", lambda image: "Scanned text")])
    result = extractors.extract_local_document(scan, "scan.pdf")
    assert result["engine"] == "ocr:test"
    assert result["pages"] == [{"page": 1, "text": "Scanned text", "ocr": True}]
