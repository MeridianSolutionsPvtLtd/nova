# Nova

Nova is an open-source agent platform with a FastAPI backend, governed native and external MCP tools, blueprint-based custom agents, local Ollama inference, file extraction, approvals, and a web frontend.

This repository contains the backend. The companion frontend is maintained at:

```text
C:\Users\RajaduraiRajendran\Arena-Frontend
```

## Repository layout

```text
AI-Arena/
├── main.py                 # FastAPI app, startup and shutdown
├── run.py                  # Entry point (local and container)
├── runner_stub.py          # Runner for downloaded portable agents
├── nova/
│   ├── settings.py         # Environment-backed settings
│   ├── paths.py            # Repository root and shared folders
│   ├── api/                # HTTP layer: routes and middleware only
│   ├── auth/               # Login, tokens, current user, rate limits
│   ├── agents/             # Custom agents: builder, runtime, quota, threads
│   ├── orchestration/      # Shield > Planner > Compiler > Execute > Validator > Safety
│   ├── llm/                # Model clients and factories
│   ├── tools/              # Catalog, governance, MCP, built-in tools, connectors
│   ├── files/              # Upload validation, extraction, chunking, indexing
│   ├── memory/             # Vector store
│   ├── security/           # Guardrails, output and content safety, audit
│   ├── secrets/            # Key Vault, encryption, secret providers
│   ├── storage/            # MongoDB, indexes, runtime store, blob storage
│   ├── agent_hub/          # Agent registry and publishing
│   ├── integrations/       # Teams and Azure AI services
│   ├── prebuilt_agents/    # Call audit, compliance, legal, recruitment, ...
│   └── observability/      # Logging
├── tests/
├── docs/
└── outputs/                # Generated local artifacts (git-ignored)
```

Dependency rules live in `.importlinter` and run in the pipeline (`lint-imports`).

## Prerequisites

- Python 3.11 or newer
- Node.js 18 or newer for the frontend
- MongoDB (local or hosted)
- Ollama, if using local inference
- Git

## Before you push (required)

Everyone runs preflight locally before pushing. It runs the same checks as CI:
compile check, architecture rules (`.importlinter`) and the full test suite.

```powershell
pip install -r requirements-dev.txt
python scripts/preflight.py --install   # once: git runs preflight on every push
python scripts/preflight.py             # or run it by hand any time
```

`setup-venv.ps1` turns the hook on for you. If preflight fails, the push stops;
fix it first. `git push --no-verify` skips it and is for emergencies only. CI
runs the same checks after the push, so a skipped preflight shows up there.

## Backend setup

From the repository root:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
```

Start the backend from PowerShell:

```powershell
Set-Location C:\Users\RajaduraiRajendran\Agent-Integration
.\.venv\Scripts\Activate.ps1
python run.py
```

If the virtual environment has not been created yet, run the setup commands above first.

The backend is available at:

```text
API:  http://127.0.0.1:5000
Docs: http://127.0.0.1:5000/docs
```

Edit `.env` and configure at least:

```dotenv
APP_NAME=Nova
MONGODB_URI=mongodb://localhost:27017
MONGODB_DB=nova
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.1:latest
```

Interactive documentation is also available at `http://127.0.0.1:5000/redoc`.

## Frontend setup

Open a second terminal:

```powershell
Set-Location C:\Users\RajaduraiRajendran\Arena-Frontend
npm install
```

Create the frontend environment file supported by that project and point its API base URL to:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:5000
VITE_APP_NAME=Nova
```

Start the frontend:

```powershell
npm run dev
```

Use `Nova` as the product/application name in UI labels, page titles, and documentation. Keep the value in one environment variable/configuration location rather than duplicating it in components.

## Run backend and frontend together

Use two PowerShell terminals.

Terminal 1 — backend:

```powershell
Set-Location C:\Users\RajaduraiRajendran\Agent-Integration
.\.venv\Scripts\Activate.ps1
python run.py
```

Terminal 2 — frontend:

```powershell
Set-Location C:\Users\RajaduraiRajendran\Arena-Frontend
npm run dev
```

Open the frontend URL printed by Vite, commonly `http://localhost:5173`. The frontend sends API requests to `http://127.0.0.1:5000`.

## Nova customization

Keep product configuration in environment variables instead of hardcoding it in components:

```dotenv
APP_NAME=Nova
VITE_APP_NAME=Nova
VITE_API_BASE_URL=http://127.0.0.1:5000
```

Common customizations are:

- Change `APP_NAME` and `VITE_APP_NAME` for the product name.
- Change `VITE_API_BASE_URL` when the backend runs on another host or port.
- Change the backend port in the backend run configuration and update `VITE_API_BASE_URL` to match.
- Change `OLLAMA_MODEL` and the Ollama URL in the backend `.env`.
- Replace frontend logos, colors, and page titles in the frontend project while keeping API behavior unchanged.

After changing environment variables, restart both processes so the new configuration is loaded.

## First API check

1. Open `http://127.0.0.1:5000/docs`.
2. Create a user or authenticate through the auth endpoints.
3. Create a blueprint/custom agent.
4. Upload a file if required.
5. Run the agent with `POST /api/agents/{agent_id}/run`.

Agentic requests may pause for plan or tool approval. Continue the run using the approval endpoint shown in the API response. Normal conversation requests return directly without a flight plan.

## MCP setup

Native tools are seeded at backend startup into the `capability_catalog` collection. External MCP servers use this flow:

```text
POST /api/mcp/oauth/start (OAuth servers)
POST /api/mcp/connections (API-key/bearer/no-auth servers)
POST /api/mcp/connections/{id}/{version}/validate
POST /api/capabilities/mcp_server/{id}/{version}/discover
POST /api/mcp/connections/{id}/{version}/tools
```

External tools are not executable until they are validated, discovered, selected, and activated by policy.

## Configuration and security standards

- Never commit `.env`, tokens, OAuth secrets, or private keys.
- Use `.env.example` for documented variable names only.
- Keep MCP credentials in the encrypted credential store; do not send secrets in logs.
- Use HTTPS for external MCP endpoints outside local development.
- Keep authentication enabled in shared or production environments.
- Treat generated files in `outputs/` as local artifacts unless explicitly needed.
- Pin dependency versions and review upgrades before release.
- Run tests and lint checks before opening a pull request.
- Do not expose MongoDB or Ollama directly to the public internet.

## Documentation

See `docs/CUSTOM_AGENT_LIFECYCLE.md` for the complete custom-agent lifecycle, including blueprint creation, intent classification, planning, approvals, MCP execution, validation, and final response handling.

## System architecture

Nova is divided into an API layer, an agent runtime, governed capabilities, and a frontend client:

```text
Nova frontend
    |
    | HTTP/JSON
    v
FastAPI routers and middleware
    |
    v
Agent service and runtime state
    |
    +--> Shield: classify conversation, attachment, approval, or agentic work
    +--> Planner: create a structured flight plan when tools are needed
    +--> Compiler: validate steps, tool references, and inputs
    +--> Approval service: pause and resume plan/tool approvals
    +--> Execution broker: enforce policy and dispatch tools
    +--> Validator and safety layers
    |
    +--> MongoDB: users, threads, blueprints, files, capabilities, executions
    +--> Ollama: local language-model inference
    +--> Native MCP tools or approved external MCP servers
```

## Request lifecycle

Every request is associated with a `thread_id`. A new thread starts a conversation; a later request with the same thread continues it.

```text
POST /api/agents/{agent_id}/run
    |
    +--> Authenticate the user
    +--> Load the agent blueprint and thread state
    +--> Resolve uploaded file metadata and authorized paths
    +--> Classify the current message independently
    |       |
    |       +--> Conversation or attachment question: answer directly
    |       +--> Agentic request: continue to planning
    |       +--> Approval/resume message: recover the pending state
    |
    +--> Create and compile a flight plan
    +--> Return plan approval when policy requires it
    +--> Execute approved steps through the broker
    +--> Return tool approval when a tool policy requires it
    +--> Save bounded results to thread/blackboard state
    +--> Validate and safety-check the final answer
    +--> Return the response and trace metadata
```

Normal conversation does not need a flight plan. A request such as “hello” should be answered by the conversation path. A request such as “search the web and create a report” uses the agentic path and may require plan approval. A write or destructive capability may additionally require tool approval.

## Custom-agent lifecycle

```text
Create blueprint
    -> select tools and sub-agent roles
    -> save blueprint
    -> run with a message and optional file_ids
    -> classify intent
    -> plan only when work requires tools
    -> approve plan, if required
    -> execute each step through the governed broker
    -> approve individual tool, if required
    -> validate output
    -> return final result
```

The blueprint describes what an agent is allowed to do. The runtime still checks the current user, agent assignment, capability status, input schema, risk, and approval policy at execution time.

## Files and attachments

Upload a document first, then pass its returned `file_id` to the run endpoint:

```text
POST /api/agents/files
POST /api/agents/{agent_id}/run
```

The file service extracts text and stores metadata. The runtime reuses the extracted content for attachment questions when possible. It only invokes a file tool when the current task needs a new operation, such as structured extraction or analysis. Follow-up requests should reuse the same `thread_id` and file context.

File paths are authorization-bound. Never pass an arbitrary local path from a client; use the file ID returned by the upload API.

## MCP and capability flow

Native tools are registered during backend startup. External MCP servers follow this controlled lifecycle:

```text
OAuth start or connection create
    -> endpoint and credential validation
    -> tool discovery
    -> user/admin selects tool names
    -> candidate promotion and capability review
    -> capability activation
    -> blueprint assignment
    -> broker execution
```

Relevant endpoints are documented in the MCP setup section. A discovered external tool is not executable until it is approved and active. Credentials are stored through the protected credential flow and must never be written to logs.

## Persistence model

MongoDB stores durable state. The main logical collections include:

```text
users and authentication records
agent blueprints and custom agents
threads and conversation turns
agent files and extracted-file metadata
capability_catalog
tool_executions
MCP connections, OAuth state, and audit records
```

Thread history is conversation context. Blackboard/tool outputs are intermediate workflow data. Metadata contains routing, status, trace, and approval state. Prompts should receive only the current task and relevant bounded context, not every historical tool output.

## Observability and troubleshooting

Use the `trace_id`, `thread_id`, `run_id`, and `tool_execution_id` from API responses to correlate logs. The normal pipeline events are:

```text
request_received
agent_loaded
attachments_resolved
intent_started
intent_completed
plan_created
plan_pending or plan_approved
step_started
tool_started
tool_completed or tool_failed
tool_pending or tool_approved
validation_started
response_sent
```

Common failures:

- `401`: authentication header or token is missing/invalid.
- `400`: request schema or blueprint data is invalid.
- `403`: policy or authorization rejected the operation.
- `422`: invalid MCP endpoint, credential, or request value.
- `503`: a local model, MCP service, database, or dependency is unavailable.
- `504`: an external MCP or model operation exceeded its timeout.
- `File path is outside the request authorization boundary`: the run did not carry an authorized file ID/path into the resumed execution.

Check the first failing pipeline event and its trace ID rather than treating the final HTTP status as the root cause.

## Component reference

### Application entry points

| Component | Location | Responsibility |
|---|---|---|
| FastAPI application | `main.py` | Creates the API app, mounts routers, and owns the startup/shutdown lifespan. |
| Local runner | `run.py` | Starts the backend for local development. |
| Configuration | `nova/settings.py`, `.env` | Loads model, database, authentication, MCP, and runtime settings. |
| Middleware | `middleware/` | Authentication, request logging, error translation, and request context. |
| Frontend | `C:\Users\RajaduraiRajendran\Arena-Frontend` | User interface for authentication, agents, files, approvals, and results. |

### Runtime orchestration

| Component | Location | Responsibility |
|---|---|---|
| Agent service | `nova/agents/service.py` | Public run orchestration, thread persistence, attachments, approvals, and response shaping. |
| Runtime service | `nova/agents/runtime/service.py` | Runtime state, context assembly, token accounting, and execution coordination. |
| Shield | `nova/orchestration/steps/shield.py` | Classifies the current message and handles approval/resume intent. |
| Planner | `nova/orchestration/steps/planner.py` | Converts an agentic request into ordered role/tool steps. |
| Compiler | `nova/orchestration/steps/compiler.py` | Validates the plan schema, tool names, inputs, and dependencies. |
| Execution node | `nova/orchestration/steps/execute.py` | Runs plan steps and passes bounded outputs between steps. |
| Validator | `nova/orchestration/steps/validator.py` | Checks final output quality and required evidence. |
| Safety layer | `nova/orchestration/steps/safety.py` | Applies final safety and policy checks before returning output. |
| LangGraph/executor | `nova/orchestration/graph.py` | Routes state between shield, planner, compiler, execution, validator, and safety nodes. |

### Storage and context

| Component | Location | Responsibility |
|---|---|---|
| Ingestion store | `nova/files/store.py` | Stores uploaded files, extraction metadata, and bounded previews. |
| Capability catalog | `nova/tools/catalog/capability_catalog.py` | Registry for tools, MCP servers, policies, versions, lifecycle, and ownership. |
| Execution store | `nova/tools/governance/tool_execution_store.py` | Durable tool execution state, idempotency, approval, expiry, and audit data. |
| Thread state | `nova/orchestration/state.py` | Typed workflow state passed between orchestration nodes. |
| Agent tool policy | `nova/tools/governance/agent_tool_policy.py` | Applies agent assignment, timeout, risk, and governance constraints. |
| Secrets | `nova/secrets/resolver.py` | Protects user and MCP credentials; secrets must not enter prompts or logs. |

## Backend startup in detail

```text
python run.py
  |
  +--> Load process environment and .env
  +--> Create FastAPI application in main.py
  +--> Enter the FastAPI lifespan
  |      |
  |      +--> Connect MongoDB and initialize stores/indexes
  |      +--> Register native tools in the runtime registry
  |      +--> Seed code-owned capability_catalog records
  |      +--> Ensure tool-execution and OAuth indexes
  |      +--> Start Ollama/model warmup where configured
  |      +--> Mount authentication, agent, file, capability, and MCP routers
  |
  +--> Start HTTP server on the configured host/port
```

Startup seeding is idempotent. It creates missing code-owned records but should not silently overwrite administrator-owned capability changes. If a timeout or policy value in MongoDB differs from source code, inspect the stored `capability_catalog` document and apply an explicit catalog migration or administrative update.

## Agent creation and execution

### Blueprint creation

The frontend submits a blueprint containing the agent name, goal, backstory, sub-agent roles, selected tools, and governance settings. The backend validates the blueprint and stores its version. Tool selection is stored by capability ID and version, not by an arbitrary implementation string.

### Run request

The frontend sends:

```json
{
  "message": "Search the web and prepare a report.",
  "thread_id": null,
  "file_ids": [],
  "payload": {}
}
```

The backend authenticates the request, loads the agent, creates or resumes the thread, resolves file IDs, and assigns a trace ID and run ID.

### Intent classification

The shield examines the current message together with only the relevant thread metadata. It may produce:

```text
conversation       direct answer; no tools
attachment_qa      answer using an already extracted file
file_analysis      use an authorized file operation
execution          plan and execute tools
approval           resume a pending plan or tool execution
```

Classification is performed for each new message. A previous agentic task is not automatically reused unless the message is an explicit approval/resume action or the current thread state identifies a pending execution.

### Planning and compilation

For agentic work, the planner creates steps such as:

```text
Searcher -> web_search
Summarizer -> summarize_content
Report Generator -> generate_report
```

The compiler verifies that every tool is assigned to the agent, active in the catalog, compatible with the input schema, and allowed by policy. Invalid plans fail before any tool is executed.

### Approval states

There are two separate human-in-the-loop pauses:

```text
approval_type = plan
    The user must approve the proposed flight plan.

approval_type = tool
    The user must approve a specific tool execution.
```

After approval, the frontend sends the returned run/thread/tool execution identifiers with the approval decision. The backend restores the persisted checkpoint; it does not rebuild the request from an empty context.

## MCP integration in detail

Nova supports two MCP execution types.

### Native MCP

Native MCP tools are application-owned Python tools exposed behind an MCP-compatible boundary:

```text
nova/tools/mcp/native_server.py
    -> declares native MCP operations
nova/tools/mcp/native_gateway.py
    -> checks the runtime registry and enforces the timeout
nova/tools/mcp/client.py
    -> invokes the in-process MCP operation and normalizes errors
nova/tools/governance/execution_broker.py
    -> applies assignment, policy, approval, and audit checks
```

Native tools are seeded by `nova/tools/catalog/capability_seed.py`. Examples include file extraction, web search, summarization, report generation, speech-to-text, and email operations.

### External MCP registration

External MCP onboarding is deliberately multi-stage:

```text
1. User chooses a template or supplies an endpoint.
2. Backend creates an owner-scoped MCP server record.
3. Credentials are stored in the protected credential store.
4. Endpoint, protocol, authentication, and health are validated.
5. The server's tools/list schema is discovered.
6. Discovered schemas are stored as immutable candidates.
7. User/admin selects the allowed remote tool names.
8. Candidates are promoted into governed tool records.
9. Server and tools pass lifecycle/activation checks.
10. Agent Builder assigns active tool versions to a blueprint.
11. The execution broker invokes the external MCP endpoint.
```

The HTTP layer is in `nova/api/routes/mcp.py` and the service layer is in `nova/tools/mcp/connections.py`.

The main endpoints are:

```text
GET  /api/mcp/templates
POST /api/mcp/oauth/start
GET  /api/mcp/oauth/callback
POST /api/mcp/connections
GET  /api/mcp/connections
POST /api/mcp/connections/{id}/{version}/validate
POST /api/capabilities/mcp_server/{id}/{version}/discover
POST /api/mcp/connections/{id}/{version}/tools
POST /api/capabilities/mcp-tool-candidates/{id}/{version}/promote
```

### External MCP OAuth

For OAuth-enabled providers:

```text
POST /api/mcp/oauth/start
    -> discover provider metadata
    -> create PKCE state
    -> return authorization_url

Browser authorization
    -> provider redirects to /api/mcp/oauth/callback
    -> backend exchanges the code
    -> encrypted credential/connection is stored
```

The OAuth state is short-lived and tied to the authenticated owner. Never copy the authorization code or access token into an issue, log, prompt, or README.

### External MCP validation and discovery

Validation checks endpoint reachability, protocol response, authentication, tool schema shape, and configured limits. Discovery does not activate tools. It creates evidence records so a reviewer can inspect the remote names and input schemas before promotion.

### MCP execution

```text
Execution node
  -> ExecutionBroker
  -> active capability lookup
  -> agent assignment check
  -> policy/risk/approval check
  -> McpToolClient
       -> NativeToolGateway, or
       -> External MCP client
  -> normalized ToolResult
  -> ToolExecutionStore and thread blackboard
```

All results should be normalized into a success or typed error envelope. A timeout, unavailable MCP service, invalid schema, unauthorized file, or rejected approval must remain an error state and must not be returned as ordinary successful text.

## Frontend responsibilities

The frontend should treat the backend response as a state machine:

```text
success                  render the answer and artifacts
pending_approval/plan    show the flight plan and Approve/Reject actions
pending_approval/tool    show the exact tool and requested inputs
error                    show the code, message, retryability, and trace ID
```

The frontend should persist the `thread_id` for the active conversation, preserve `file_ids` for attachment follow-ups, and submit approval decisions with the exact execution identifier returned by the backend. It should not invent a new thread when continuing an approval.

## Production deployment checklist

- Set a strong application secret and production authentication configuration.
- Use a managed MongoDB deployment with backups and TLS.
- Run the API behind HTTPS and a reverse proxy.
- Restrict MCP endpoint hosts and outbound network access.
- Store OAuth/API credentials in a secret manager or encrypted credential store.
- Configure request, model, MCP, and tool timeouts independently.
- Set bounded prompt, response, file, and tool-result sizes.
- Enable structured logs with trace correlation but redact credentials and document contents.
- Add health checks for MongoDB, Ollama, and required MCP servers.
- Use a separate frontend build environment with the production API URL.
- Review capability lifecycle and tool approvals before activating external tools.
