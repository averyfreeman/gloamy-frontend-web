# Gloamy Web UI — OpenAPI Consumer & Parity Spec (`docs/openapi.json`)

- **Spec File:** [`docs/openapi.json`](./openapi.json)
- **Parity:** The table tracks a subset of the 55-operation, 46-path canonical contract; full standardized operation coverage remains in progress. Shared owner-scoped OpenAI routes are tracked separately below.

## Client-Perspective Relationship Diagram

Solid arrows (`-->`) show implemented Web UI calls; dashed arrows (`-.->`) show backend endpoints not yet wired in the Web UI.

```mermaid
flowchart LR
    W_AUTH["authentication.vue / stores/auth.ts"]
    W_CHAT["cowork.vue / stores/cowork.ts / sse.ts"]
    W_OBS["dashboard.vue / cost-tracking.vue / logs.vue"]
    W_CFG["configuration.vue / memory.vue / scheduled.vue"]
    W_TODO["Unwired Web Features"]

    EP_PAIR["POST /pair, GET /health"]
    EP_AUTH["/api/auth/login, logout, session"]
    EP_CHAT["POST /api/chat, GET /api/history, /api/session"]
    EP_WS["GET /ws/chat"]
    EP_OBS["/api/status, /api/cost*, /api/events"]
    EP_CFG["/api/config, /api/memory*, /api/cron*"]
    EP_SPEC["GET /api/openapi.json"]

    D["gloamy-backend Daemon"]

    W_AUTH --> EP_PAIR
    W_TODO -.->|"missing"| EP_AUTH
    W_CHAT --> EP_CHAT
    W_TODO -.->|"uses SSE instead"| EP_WS
    W_OBS --> EP_OBS
    W_CFG --> EP_CFG
    W_TODO -.->|"missing"| EP_SPEC

    EP_PAIR --> D
    EP_AUTH --> D
    EP_CHAT --> D
    EP_WS --> D
    EP_OBS --> D
    EP_CFG --> D
    EP_SPEC --> D
```

## Operation Parity Table

| Endpoint | Status | Web Modules |
| :--- | :--- | :--- |
| `POST /api/auth/login` | **missing** | _not wired_ |
| `POST /api/auth/logout` | **missing** | _not wired_ |
| `GET /api/auth/session` | **missing** | _not wired_ |
| `POST /api/chat` | **implemented** | `src/pages/cowork.vue` |
| `GET /api/config` | **implemented** | `src/pages/configuration.vue` |
| `PUT /api/config` | **implemented** | `src/pages/configuration.vue` |
| `GET /api/cost` | **implemented** | `src/lib/api.ts`, `src/pages/cost-tracking.vue`, `src/pages/dashboard.vue` |
| `GET /api/cost/timeline` | **implemented** | `src/pages/cost-tracking.vue`, `src/pages/dashboard.vue` |
| `GET /api/cron` | **implemented** | `src/pages/scheduled.vue` |
| `POST /api/cron` | **implemented** | `src/pages/scheduled.vue` |
| `DELETE /api/cron/{id}` | **implemented** | `src/pages/scheduled.vue` |
| `GET /api/events` | **implemented** | `src/lib/sse.ts`, `src/pages/cowork.vue`, `src/pages/logs.vue` |
| `GET /api/history` | **implemented** | `src/stores/cowork.ts` |
| `GET /api/memory` | **implemented** | `src/pages/memory.vue` |
| `POST /api/memory` | **implemented** | `src/pages/memory.vue` |
| `DELETE /api/memory/{key}` | **implemented** | `src/pages/memory.vue` |
| `GET /api/openapi.json` | **missing** | _not wired_ |
| `GET /api/session/{thread_id}` | **implemented** | `src/stores/cowork.ts` |
| `GET /api/status` | **implemented** | `src/lib/api.ts`, `src/pages/dashboard.vue`, `src/stores/auth.ts` |
| `GET /health` | **implemented** | `src/pages/authentication.vue` |
| `POST /pair` | **implemented** | `src/lib/api.ts`, `src/lib/config-schema.ts`, `src/pages/authentication.vue`, `src/stores/auth.ts` |
| `GET /ws/chat` | **missing** | _not wired_ |

## Shared owner settings

Shared API-key and ChatGPT setup use the same OpenAPI document as the thin CLI. The host issues a one-time owner code through `gloamyd owner-code`; the web app exchanges it for a 15-minute token held in memory and revokes it when the settings dialog closes. The employee session remains separate and continues to authorize chat and the filtered integration catalog.

| Endpoint | Status | Web module |
| :--- | :--- | :--- |
| `POST /api/auth/owner/exchange` | **implemented** | `src/stores/auth.ts`, OpenAI setup dialogs |
| `GET /api/auth/owner/session` | **implemented** | `src/stores/auth.ts` |
| `POST /api/auth/owner/logout` | **implemented** | OpenAI setup dialog teardown |
| `GET /api/integrations/openai-api/credential` | **implemented** | `src/components/integrations/OpenAiApiKeySetupDialog.vue` |
| `PUT /api/integrations/openai-api/credential` | **implemented** | `src/components/integrations/OpenAiApiKeySetupDialog.vue` |
| `DELETE /api/integrations/openai-api/credential` | **implemented** | `src/components/integrations/OpenAiApiKeySetupDialog.vue` |
| `POST /api/integrations/openai-api/credential/verify` | **implemented** | `src/components/integrations/OpenAiApiKeySetupDialog.vue` |
| `POST /api/integrations/openai-codex/oauth` | **implemented** | `src/components/integrations/CodexSetupDialog.vue` |
| `GET`, `DELETE /api/integrations/openai-codex/oauth/{id}` | **implemented** | `src/components/integrations/CodexSetupDialog.vue` |
| `GET /api/integrations/openai-codex/models` | **implemented** | `src/components/integrations/CodexSetupDialog.vue` |
| `POST /api/integrations/openai-codex/model` | **implemented** | `src/components/integrations/CodexSetupDialog.vue` |

The OpenAI API-key dialog reports configured source separately from provider selection and whether a config-stored key can be removed. The daemon stores this key in encrypted `openai_api_key`, separate from the generic provider `api_key`; setting or clearing it preserves the selected provider's credential. Verification calls the OpenAI models endpoint without sending a prompt; rejected credentials, insufficient permissions, and network or service failures have distinct states. The response never contains the key or upstream error body.

## Memory settings

The Memory page reads and updates the local daemon’s stored backend through the Memory backend settings panel. It handles stale revisions with a reload and shows the running backend separately.

## Office skill profiles

Agent settings lists and previews the office profile. When the daemon confirms the reviewed packages are ready, the user can start a new profiled conversation. Chat displays the profile from the local session response.

### Client release compatibility

The web and desktop apps allow gateway API patch releases in the major and minor declared in `docs/openapi.json`. On connect or retry, the UI reads `GET /api/openapi.json` before sending any credentials. If the version cannot be verified, check the daemon address and the reverse proxy route for the OpenAPI document. The UI keeps the saved token so you can reconnect after correcting the gateway.
