"""
Document chunker for the RAG ingestion pipeline.

Consumes the extractor result contract:
    result["pages"] = [{"page": int, "text": str, "ocr": bool}, ...] | None
    result["text"]  = str   (used only when pages is None, e.g. DOCX/TXT)

Produces Chunk records (doc_id, chunk_index, page_start, page_end, section, ...)
ready for the embedding + vector-store stage.

Pipeline:
    pages -> strip repeated headers/footers -> clean text
          -> paragraph / heading units -> split oversized units
          -> pack into ~max_tokens chunks with overlap -> Chunk records

Chunk IDs are deterministic (f"{doc_id}:{chunk_index}"), so re-indexing the same
document produces the same IDs and can safely replace the old vectors.
"""
from __future__ import annotations

import hashlib
import re
from collections import Counter
from dataclasses import dataclass
from typing import Any, Callable, Dict, Iterable, List, Optional, Sequence, Set, Tuple

PageUnit = Tuple[Optional[int], str]   # (page number or None, page text)
TokenCounter = Callable[[str], int]



# Token counting

def approx_tokens(text: str) -> int:
    """Dependency-free estimate (~4 chars per token for English).

    Swap in a real tokenizer via chunk_document(count_tokens=...) if you need
    exact limits for a specific embedding model.
    """
    return max(1, round(len(text) / 4))


# Output record

@dataclass
class Chunk:
    chunk_id: str
    doc_id: str
    chunk_index: int
    text: str
    page_start: Optional[int]
    page_end: Optional[int]
    section: Optional[str]
    token_count: int
    ocr: bool              # True if any part of the chunk came from OCR
    content_hash: str      # sha1 of text; useful for dedupe / change detection
    injection_flagged: bool = False   # chunk includes a page the normalizer flagged

    def metadata(self, **extra: Any) -> Dict[str, Any]:
        """Flat metadata for the vector store.

        None values are dropped because Chroma reject
        them. Pass extra fields such as owner_id, filename, embedding_model.
        """
        meta = {
            "doc_id": self.doc_id,
            "chunk_index": self.chunk_index,
            "page_start": self.page_start,
            "page_end": self.page_end,
            "section": self.section,
            "token_count": self.token_count,
            "ocr": self.ocr,
            "content_hash": self.content_hash,
            "injection_flagged": self.injection_flagged,
            **extra,
        }
        return {k: v for k, v in meta.items() if v is not None}

    def embedding_text(self, title: Optional[str] = None) -> str:
        """Text to embed: a short context header plus the chunk.

        Prefixing the document title and section noticeably improves retrieval
        for chunks that don't repeat their topic in the body text. Store
        `self.text` (not this) as the document content shown to the LLM.
        """
        header = []
        if title:
            header.append(f"Document: {title}")
        if self.section:
            header.append(f"Section: {self.section}")
        return ("\n".join(header) + "\n\n" + self.text) if header else self.text



# Adapting extractor results

def to_page_units(result: Dict[str, Any]) -> Tuple[List[PageUnit], Set[int]]:
    """Convert an extractor result into (page units, set of OCR'd page numbers)."""
    pages = result.get("pages")
    if pages:
        units = [(p["page"], p.get("text") or "") for p in pages]
        ocr_pages = {p["page"] for p in pages if p.get("ocr")}
        return units, ocr_pages
    return [(None, result.get("text") or "")], set()



# Cleaning

_HYPHEN_BREAK = re.compile(r"(\w)-\n(\w)")
_INLINE_SPACE = re.compile(r"[ \t\u00a0]+")
_MANY_NEWLINES = re.compile(r"\n{3,}")
_DIGITS = re.compile(r"\d+")


def clean_text(text: str) -> str:
    """Light normalization that is safe for any extracted text."""
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "")
    text = _HYPHEN_BREAK.sub(r"\1\2", text)          # "exam-\nple" -> "example"
    text = _INLINE_SPACE.sub(" ", text)
    text = "\n".join(line.strip() for line in text.split("\n"))
    text = _MANY_NEWLINES.sub("\n\n", text)
    return text.strip()


_MAX_HEADER_FOOTER_CHARS = 100   # running headers/footers are short; body lines are not


def _norm_line(line: str) -> str:
    # Digits normalized so "Page 3 of 40" and "Page 4 of 40" count as the same line.
    return _DIGITS.sub("#", line.strip().lower())


def _header_candidate(line: str) -> Optional[str]:
    s = line.strip()
    return _norm_line(s) if s and len(s) <= _MAX_HEADER_FOOTER_CHARS else None


def strip_repeated_lines(
    pages: Sequence[PageUnit],
    edge_lines: int = 2,
    min_ratio: float = 0.5,
    min_pages: int = 4,
) -> List[PageUnit]:
    """Remove running headers/footers.

    A line counts as a header/footer if it sits in the first or last `edge_lines`
    non-empty lines of a page and appears (digit-normalized) on at least
    `min_ratio` of the pages. Skipped for short documents.
    """
    if len(pages) < min_pages:
        return list(pages)

    counts: Counter = Counter()
    for _, text in pages:
        lines = [l for l in text.split("\n") if l.strip()]
        edges = lines[:edge_lines] + lines[-edge_lines:]
        counts.update({k for k in map(_header_candidate, edges) if k})

    threshold = max(2, int(len(pages) * min_ratio))
    repeated = {line for line, c in counts.items() if line and c >= threshold}
    if not repeated:
        return list(pages)

    out: List[PageUnit] = []
    for page, text in pages:
        lines = text.split("\n")
        nonempty = [i for i, l in enumerate(lines) if l.strip()]
        edge_idx = set(nonempty[:edge_lines] + nonempty[-edge_lines:])
        kept = [
            l for i, l in enumerate(lines)
            if not (i in edge_idx and _header_candidate(l) in repeated)
        ]
        out.append((page, "\n".join(kept)))
    return out



# Units (paragraphs / headings)

@dataclass
class _Unit:
    text: str
    page: Optional[int]
    tokens: int
    section: Optional[str]
    is_heading: bool = False
    ocr: bool = False


_NUMBERED_HEADING = re.compile(r"^(\d{1,2}(\.\d{1,2})*\.?|[IVXLC]{1,6}\.|[A-Z]\.)\s+[A-Z]")
_SMALL_WORDS = {"a", "an", "and", "as", "at", "by", "for", "from", "in", "of",
                "on", "or", "the", "to", "with", "vs", "via"}
_SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(\[])")


def is_heading(line: str) -> bool:
    """Heuristic heading detection from plain text.

    Matches numbered headings ("2.1 Scope"), ALL-CAPS lines and short Title Case
    lines. Plain text has no font info, so this is approximate; false positives
    only cause an earlier chunk boundary and a section label.
    """
    s = line.strip()
    if not s or len(s) > 80:
        return False
    words = s.split()
    if len(words) > 10 or s[-1] in ".,;:!?":
        return False
    if _NUMBERED_HEADING.match(s):
        return True
    letters = [c for c in s if c.isalpha()]
    if len(letters) >= 4 and all(c.isupper() for c in letters):
        return True
    if 2 <= len(words) <= 8:
        content = [w for w in words if w.lower() not in _SMALL_WORDS and w[0].isalpha()]
        if content and all(w[0].isupper() for w in content):
            return True
    return False


def _page_to_units(page: Optional[int], text: str, section: Optional[str],
                   count: TokenCounter, ocr: bool) -> Tuple[List[_Unit], Optional[str]]:
    """Split one page into paragraph and heading units; returns updated section."""
    units: List[_Unit] = []
    para: List[str] = []

    def flush_para() -> None:
        if para:
            body = " ".join(para).strip()
            if body:
                units.append(_Unit(body, page, count(body), section, ocr=ocr))
            para.clear()

    for line in text.split("\n"):
        if not line.strip():
            flush_para()
        elif is_heading(line):
            flush_para()
            section = line.strip()
            units.append(_Unit(section, page, count(section), section, is_heading=True, ocr=ocr))
        else:
            para.append(line.strip())
    flush_para()
    return units, section


def _split_oversized(unit: _Unit, max_tokens: int, count: TokenCounter) -> List[_Unit]:
    """Break a unit larger than max_tokens by sentences, then by words."""
    if unit.tokens <= max_tokens:
        return [unit]

    pieces: List[str] = []
    for sentence in _SENTENCE_SPLIT.split(unit.text):
        if count(sentence) <= max_tokens:
            pieces.append(sentence)
            continue
        words, buf = sentence.split(), []
        for w in words:
            if buf and count(" ".join(buf + [w])) > max_tokens:
                pieces.append(" ".join(buf))
                buf = []
            buf.append(w)
        if buf:
            pieces.append(" ".join(buf))

    # Re-pack sentences up to max_tokens so we don't create one unit per sentence.
    out: List[_Unit] = []
    buf: List[str] = []
    for piece in pieces:
        candidate = " ".join(buf + [piece])
        if buf and count(candidate) > max_tokens:
            body = " ".join(buf)
            out.append(_Unit(body, unit.page, count(body), unit.section, ocr=unit.ocr))
            buf = []
        buf.append(piece)
    if buf:
        body = " ".join(buf)
        out.append(_Unit(body, unit.page, count(body), unit.section, ocr=unit.ocr))
    return out



# Main entry points

def chunk_document(
    doc_id: str,
    pages: Sequence[PageUnit],
    *,
    max_tokens: int = 700,
    overlap_tokens: int = 100,
    min_tokens: int = 150,
    count_tokens: TokenCounter = approx_tokens,
    ocr_pages: Optional[Iterable[int]] = None,
    flagged_pages: Optional[Iterable[int]] = None,
    clean: bool = True,
) -> List[Chunk]:
    """Chunk a document's pages into overlapping, page-aware chunks.

    max_tokens:     target upper bound per chunk.
    overlap_tokens: trailing context carried into the next chunk (whole
                    paragraphs/sentences only; never across a section heading).
    min_tokens:     a heading starts a new chunk only if the current chunk has
                    at least this many tokens (avoids tiny fragments).
    """
    if overlap_tokens >= max_tokens:
        raise ValueError("overlap_tokens must be smaller than max_tokens")

    ocr_set = set(ocr_pages or ())
    flagged_set = set(flagged_pages or ())
    if clean:
        pages = strip_repeated_lines(pages)
        pages = [(p, clean_text(t)) for p, t in pages]

    # 1. Units
    units: List[_Unit] = []
    section: Optional[str] = None
    for page, text in pages:
        if not text.strip():
            continue
        page_units, section = _page_to_units(page, text, section, count_tokens, page in ocr_set)
        for u in page_units:
            units.extend(_split_oversized(u, max_tokens, count_tokens))

    # 2. Pack
    chunks: List[Chunk] = []
    cur: List[_Unit] = []
    cur_tokens = 0
    new_in_cur = 0   # units in `cur` that are not overlap carried from the last chunk

    def emit() -> None:
        body = "\n\n".join(u.text for u in cur).strip()
        if not body:
            return
        pages_in = [u.page for u in cur if u.page is not None]
        first_content = next((u for u in cur if not u.is_heading), cur[0])
        idx = len(chunks)
        chunks.append(Chunk(
            chunk_id=f"{doc_id}:{idx}",
            doc_id=doc_id,
            chunk_index=idx,
            text=body,
            page_start=min(pages_in) if pages_in else None,
            page_end=max(pages_in) if pages_in else None,
            section=first_content.section,
            token_count=count_tokens(body),
            ocr=any(u.ocr for u in cur),
            content_hash=hashlib.sha1(body.encode("utf-8")).hexdigest(),
            injection_flagged=any(u.page in flagged_set for u in cur),
        ))

    def tail_overlap() -> List[_Unit]:
        carry: List[_Unit] = []
        total = 0
        for u in reversed(cur):
            if u.is_heading or total + u.tokens > overlap_tokens:
                break
            carry.insert(0, u)
            total += u.tokens
        if carry or not cur or cur[-1].is_heading or overlap_tokens <= 0:
            return carry

        # Last paragraph is bigger than the overlap budget: carry its trailing
        # sentences instead, so context still flows into the next chunk.
        last = cur[-1]
        tail: List[str] = []
        for sentence in reversed(_SENTENCE_SPLIT.split(last.text)):
            if count_tokens(" ".join([sentence] + tail)) > overlap_tokens:
                break
            tail.insert(0, sentence)
        if not tail:
            return []
        body = " ".join(tail)
        return [_Unit(body, last.page, count_tokens(body), last.section, ocr=last.ocr)]

    for u in units:
        if u.is_heading and cur and cur_tokens >= min_tokens:
            emit()                                   # new section: no overlap
            cur, cur_tokens, new_in_cur = [], 0, 0
        elif cur and cur_tokens + u.tokens > max_tokens:
            emit()
            carry = tail_overlap()
            if sum(c.tokens for c in carry) + u.tokens > max_tokens:
                carry = []
            cur, cur_tokens, new_in_cur = carry, sum(c.tokens for c in carry), 0
        cur.append(u)
        cur_tokens += u.tokens
        new_in_cur += 1

    if cur and new_in_cur:
        emit()

    return chunks


def chunk_extraction_result(doc_id: str, result: Dict[str, Any], **kwargs: Any) -> List[Chunk]:
    """Convenience wrapper: extractor result dict -> chunks."""
    pages, ocr_pages = to_page_units(result)
    return chunk_document(doc_id, pages, ocr_pages=ocr_pages, **kwargs)


def chunk_pages(
    doc_id: str,
    pages: Sequence[Dict[str, Any]],
    flagged_pages: Optional[Iterable[int]] = None,
    **kwargs: Any,
) -> List[Chunk]:
    """Chunk sanitized pages as stored by AttachmentStore (the .pages.json sidecar).

    pages:         [{"page": int, "text": str, "ocr": bool}, ...], e.g. from
                   AttachmentStore.get_pages(file_id, user_id). These have
                   already passed through InputNormalizer, so this is the
                   entry point the indexer should use, not chunk_extraction_result.
    flagged_pages: attachment["safety"]["injection_pages"]; chunks touching
                   these pages get injection_flagged=True.
    """
    units = [(p.get("page"), p.get("text") or "") for p in pages or []]
    ocr = {p.get("page") for p in pages or [] if p.get("ocr")}
    return chunk_document(doc_id, units, ocr_pages=ocr, flagged_pages=flagged_pages, **kwargs)