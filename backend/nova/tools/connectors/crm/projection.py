"""Projection of canonical CRM records into compact, model-facing text."""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from nova.tools.connectors.crm.canonical import CanonicalRecord, ExtensionField, RecordPage

# Extensions beyond this cap are counted, not rendered; callers re-query with
# an explicit field list when they need more.
DEFAULT_MAX_EXTENSIONS = 12
_MAX_VALUE_CHARS = 300


def _fmt_date(value: Optional[datetime]) -> str:
    if value is None:
        return ""
    return value.strftime("%Y-%m-%d")


def _fmt_extension_value(value: object) -> str:
    text = "" if value is None else str(value).strip()
    if len(text) > _MAX_VALUE_CHARS:
        text = text[: _MAX_VALUE_CHARS - 1] + "…"
    return text


def _is_empty(value: object) -> bool:
    """Nulls and blanks are omitted entirely — CRM records are mostly empty."""
    if value is None:
        return True
    if isinstance(value, str) and not value.strip():
        return True
    if isinstance(value, (list, dict)) and not value:
        return True
    return False


def project_record(
    record: CanonicalRecord, *, max_extensions: int = DEFAULT_MAX_EXTENSIONS
) -> str:
    """Render one record as labeled lines: human labels, no nulls, no raw JSON."""
    lines: list[str] = []
    heading = record.record_type.value.capitalize()
    if record.name:
        heading += f" · {record.name}"
    lines.append(f"{heading}          [{record.record_id}]")

    if record.stage is not None:
        stage_bits = [record.stage.name]
        if record.stage.probability is not None:
            stage_bits.append(f"p={record.stage.probability:g}")
        stage_bits.append("closed" if record.stage.is_closed else "open")
        if record.stage.is_won:
            stage_bits.append("won")
        lines.append(f"Stage: {stage_bits[0]} ({', '.join(stage_bits[1:])})")

    inline_bits: list[str] = []
    if record.amount is not None:
        inline_bits.append(f"Amount: {record.amount.amount:,.0f} {record.amount.currency}")
    if record.close_date is not None:
        inline_bits.append(f"Close: {_fmt_date(record.close_date)}")
    if not _is_empty(record.owner):
        inline_bits.append(f"Owner: {record.owner}")
    if inline_bits:
        lines.append("   ".join(inline_bits))

    if not _is_empty(record.email):
        lines.append(f"Email: {record.email}")
    if not _is_empty(record.organization):
        lines.append(f"Organization: {record.organization}")

    rendered = 0
    for ext in record.extensions:
        if _is_empty(ext.value):
            continue
        if rendered >= max_extensions:
            remaining = sum(
                1 for e in record.extensions[record.extensions.index(ext):] if not _is_empty(e.value)
            )
            lines.append(f"(+{remaining} more fields — request them explicitly if needed)")
            break
        lines.append(f"{ext.label} ({ext.api_name}): {_fmt_extension_value(ext.value)}")
        rendered += 1

    if not _is_empty(record.last_activity):
        lines.append(f"Last activity: {record.last_activity}")
    if not _is_empty(record.url):
        lines.append(str(record.url))
    return "\n".join(lines)


def project_page(page: RecordPage, *, max_extensions: int = DEFAULT_MAX_EXTENSIONS) -> str:
    """Render a page with an explicit truncation header so the model never
    reasons over a partial set as if it were complete."""
    if not page.records:
        return "No matching records."

    shown = len(page.records)
    if page.total_count is not None and page.total_count > shown:
        header = (
            f"Showing {shown} of {page.total_count} matching records — "
            "narrow the query rather than assuming this is everything."
        )
    elif page.truncated:
        header = f"Showing {shown} records; more exist beyond this page."
    else:
        header = f"{shown} matching record{'s' if shown != 1 else ''}."

    blocks = [project_record(r, max_extensions=max_extensions) for r in page.records]
    return header + "\n\n" + "\n\n".join(blocks)


def nonempty_extensions(extensions: list[ExtensionField]) -> list[ExtensionField]:
    """Convenience filter used by providers before building a record."""
    return [e for e in extensions if not _is_empty(e.value)]