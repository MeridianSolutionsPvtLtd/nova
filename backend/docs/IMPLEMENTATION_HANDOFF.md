# Nova implementation handoff

Updated 2026-11-04. Read this file when resuming the document/OAuth work or Microsoft support integration. This is project context, not a substitute for checking current code and Git status.

## Saved branch: fix/document-intelligence

Document extraction commit: `a2458b0` (already pushed).

* Local document extraction in `nova/files/extractors.py`, shared with `nova/tools/builtin/extract_data_from_file.py` for PDF/DOCX/PPTX/HTML.
* DOCX paragraphs/tables, PPTX slide text/tables, HTML cleanup; existing PDF reader/OCR routing reused.
* Document upload extraction no longer calls Azure Document Intelligence.
* Existing CSV/Excel tool payloads and attachment/thread contracts preserved.
* Extraction tool errors raise failures instead of returning normal JSON error text.
* Added `python-pptx`, upload extensions, documentation and extraction tests.
* Limitations: local OCR dependencies still need deployment installation; no legacy DOC/RTF readers or embedded-image OCR for Office. Separate image/audio/Azure APIs were not replaced.
* Reference: `docs/LOCAL_DOCUMENT_EXTRACTION.md`.

OAuth public URL changes are being committed/pushed on the same branch at the user's request:

* `nova/settings.py`: `PUBLIC_BASE_URL` setting and origin validation.
* `nova/api/routes/mcp.py`: shared resolver for OAuth start and client metadata, preserving request-derived URLs when setting is empty.
* `.env.example`: optional public-origin example setting.
* Deployment manifests: set the public base URL to your own domain.
* Existing OAuth HTTPS validation/PKCE/state behavior retained.
* Reference: `docs/OAUTH_PUBLIC_URL.md`; tests: `tests/test_oauth_public_urls.py`.
* Latest local verification before this handoff: document tests 12 passed; OAuth/new and existing MCP connection tests 23 passed. Re-run before further changes.
* Not deployed by this assistant. Deployment must rebuild the image, apply environment configuration and verify public metadata advertises HTTPS, then start a fresh OAuth transaction.

## Git recovery information

OAuth changes were saved in a stash named `OAuth public URL changes before Microsoft support feature`, created on `fix/document-intelligence`, then restored with `git stash apply` so the backup remains. Once committed/pushed, do not blindly reapply that old stash: it contains the same changes. Check `git stash list` because numeric stash indices can move.

## New branch: feature/microsoft-support-integration-mcp

Created locally from freshly fetched Azure DevOps `origin/main`, commit `7be9418`. It has no integration implementation yet. Check remote tracking before assuming it has been pushed.

Current intended scope is a configurable custom Microsoft MCP server exposing Partner Center and Microsoft Graph REST operations to Nova, plus a separate Zoho ticket integration. Teams UI integration is deferred.

* Partner Center: customers, subscriptions and supported service-request retrieval/update operations.
* Graph: authorized user details, licensing, service health and sign-in evidence; permissions/authentication differ per operation.
* Partner relationship alone does not authorize every customer's Graph data. Resolve customer scope and consent/GDAP as applicable; tokens have separate resource audiences.
* Ticket product remains to be clarified: Zoho CRM Cases versus Zoho Desk tickets.
* Prefer focused tools and structured errors; never let the LLM supply arbitrary URLs/tokens or bypass tenant authorization.
* Nova remains domain independent; Microsoft support/HRMS are configurations/use cases rather than hardcoded core behavior.

## Other local documents

`docs/CORE_CODE_WALKTHROUGH.md`, `docs/CORE_FOLDER_REFERENCE.md` and `docs/BENCHMARK_EXPERIMENT_PROPOSAL.md` are local untracked guides at handoff time. They are deliberately not included in the focused OAuth commit. `outputs/` contains generated reports and must remain excluded from this push.

Benchmark numbers discussed were preliminary estimates, not measured capacity. No load experiment has been executed. The benchmark proposal records references and the planned staging experiment.
