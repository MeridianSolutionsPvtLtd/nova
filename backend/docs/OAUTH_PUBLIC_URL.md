# OAuth public URL behind ingress

Configure the backend's externally reachable origin:

```dotenv
PUBLIC_BASE_URL=https://your-domain.example.com
```

Use only an origin (scheme, host, optional port), not `/dashboard`, `/api`, or the callback path. HTTPS is required except HTTP localhost/127.0.0.1 for development. An empty value retains request-derived URLs. Validation rejects credentials, paths, queries, fragments, malformed ports and embedded whitespace.

`nova/settings.py:validate_public_base_url()` validates configuration when settings load. `nova/api/routes/mcp.py:_public_url()` combines the configured origin with the named route path. OAuth start and the public client-metadata endpoint share this resolver, including the metadata client URI. `nova/tools/mcp/oauth.py` retains its callback HTTPS checks, PKCE and one-time state behavior.

## AKS rollout

1. Build/deploy an image containing this code and the updated `aks/backend-deployment.yaml`. That manifest supplies the Nova production origin; other installations must supply their own origin.
2. Apply the rendered manifest through the existing deployment pipeline. A local `.env` does not configure already-running AKS pods.
3. Confirm the rollout completes and inspect `PUBLIC_BASE_URL` in the running pod environment without printing unrelated environment variables/secrets.
4. GET `https://your-domain.example.com/api/mcp/oauth/client-metadata`.
5. Verify `client_id` is `https://your-domain.example.com/api/mcp/oauth/client-metadata`, `client_uri` is `https://your-domain.example.com`, and `redirect_uris` contains `https://your-domain.example.com/api/mcp/oauth/callback`.
6. Start a fresh OAuth transaction from the frontend. Existing transactions contain their original callback. For manually registered OAuth clients, register the exact HTTPS callback with the provider.

This configuration does not enable TLS: the public gateway must already serve valid HTTPS and route these paths to the backend. Trusted proxy forwarding remains appropriate for other request-derived URLs; this change specifically stabilizes OAuth public URLs.

Local development: leave `PUBLIC_BASE_URL` empty and use `http://localhost:5000`. Do not leave a production origin in the local environment when testing a local provider callback.

Verification: `tests/test_oauth_public_urls.py` exercises internal HTTP plus public HTTPS, empty configuration, localhost, invalid origins, and consistency between metadata and OAuth start. Live provider/browser authorization still requires deployment and a fresh authorization attempt.
