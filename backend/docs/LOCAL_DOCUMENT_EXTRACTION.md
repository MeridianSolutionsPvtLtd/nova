# Local document extraction

Uploads retain the existing attachment contract, ownership, thread association and conversation routing. Extraction changes are format-level changes, not domain-specific agent rules.

| Format | Local path |
|---|---|
| PDF | Existing PyMuPDF text reader, then existing local OCR fallback |
| DOCX | python-docx paragraphs and tables in document body order |
| PPTX | python-pptx slide text and tables, with slide markers |
| HTML/HTM | BeautifulSoup readable text, excluding script/style/noscript |
| TXT/MD and supported text formats | Existing text decoding |
| CSV/TSV/XLSX/XLS | Existing tabular extraction |

Install updated `requirements.txt` before deploying; it now includes `python-pptx`. Existing `python-docx` and `beautifulsoup4` dependencies are reused. OCR still requires an installed Tesseract executable and Python wrapper, or EasyOCR and its model dependencies. These OCR installations are not added by this change.

`nova/files/extractors.py:extract_local_document()` is synchronous. Upload ingestion calls it through `asyncio.to_thread`; the native extraction tool calls it from its existing worker-thread execution. This avoids nested event loops. CSV/Excel native-tool payloads are preserved.

Document extraction is local only, including failed/empty extraction. It does not call Azure Document Intelligence or require Azure document credentials. There is no cloud fallback setting. Separate image/audio services and explicit Azure service APIs are outside this document-path change.

Successful extraction remains `{text, engine, status, truncated, error, metadata}`. Agent tool document output retains `text_preview` and adds engine, metadata and truncation. Empty/unreadable/unsupported tool inputs raise failures so the gateway can mark the execution failed; they are not returned as normal error text.

Scope limitations: this does not implement local legacy DOC/RTF conversion, embedded-image OCR in Office files, comprehensive headers/footnotes/notes extraction, or local image-service replacement. Office formats contain structured text; OCR is not required for their ordinary paragraphs/tables. Both upload document extraction and native document tool extraction are local.

Tests: `tests/test_local_documents.py` and `tests/test_file_precision.py`. The PDF OCR test verifies fallback routing using a stand-in, not real OCR model accuracy. Full deployed upload/run/resume tests still require the application environment and backend credentials.
