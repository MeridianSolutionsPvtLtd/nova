# Live agent traces

Connect to `/api/ws/trace/{trace_id}` before starting a custom agent run.
Use `wss://` on the deployed HTTPS site. Browser clients supply their existing
JWT access token using the `token` (or `access_token`) query parameter; clients
that support custom headers can use `Authorization: Bearer <access_token>`.
Refresh tokens are rejected. Query tokens should be redacted from proxy and
access logs.

Wait for the WebSocket's `open` event, then call
`POST /api/agents/{agent_id}/run` as the same authenticated user:

```json
{
  "message": "Analyze this document",
  "payload": {"trace_id": "trace_client_generated_unique_id"}
}
```

The WebSocket path must contain that exact trace ID. Each text message is a JSON
event emitted by the executor, for example:

```json
{"node": "shield", "status": "analyzing_intent"}
```

Events are isolated by authenticated user and trace ID. Multiple connections can
observe the same user's trace. Disconnecting removes only that subscription.
The subscription buffers up to 256 events, dropping the oldest if a client
cannot keep up. There is no replay; connect before starting the run.

This uses the existing process-local TraceManager. The WebSocket and run must
reach the same backend process (the current deployment uses one replica and
one Uvicorn process). Multiple replicas or workers require a shared event broker
before live events can reliably cross processes.
