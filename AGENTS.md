# AGENTS.md — Gloamy Frontend Web Engineering Protocol

Scope: [`gloamy-frontend-web`](https://github.com/averyfreeman/gloamy-frontend-web) (Vue 3 + TypeScript + Vite SPA).

---

## 1. Product Identity & Ecosystem Boundary

`gloamy-frontend-web` is a **thin, standalone Vue 3 + TypeScript browser SPA** that talks exclusively to `gloamy-backend` over HTTP (`/api/*`), WebSocket (`/ws/chat`), and opt-in SSE (`/api/events`). It contains **zero** Rust/Tauri host code (`src-tauri/` lives in `gloamy-frontend-desktop`).

### The 4-Repo Gloamy Ecosystem
- **`gloamy-backend`**: Rust API server, daemon, CLI, and canonical OpenAPI 3.1 contract (`GET /api/openapi.json` + `docs/openapi.json`).
- **`gloamy-frontend-web`** (this repo): Browser SPA + runtime-guarded Tauri IPC bridge (`src/lib/desktop.ts`).
- **`gloamy-frontend-desktop`**: Tauri 2 Rust desktop shell pinning this repo as its `ui/` submodule.
- **`gloamy-mobile-client`**: Parallel native Android (Kotlin/Compose) and iOS (Swift/SwiftUI) monorepo.

---

## 2. Mandatory Engineering Rules

1. **Contract-First API Calls:** Match request/response shapes against `gloamy-backend/docs/openapi.json`. Keep desktop IPC strictly runtime-guarded via `window.__TAURI__?.core` in `src/lib/desktop.ts` so browser-only builds never break.
2. **Anti-Monolith Ceiling:** Do **not** create new `.vue` or `.ts` files exceeding ~500 lines. When substantively modifying large pages (`configuration.vue`, `scheduled.vue`, `CodexSetupDialog.vue`), extract cohesive subcomponents under `src/components/`.
3. **English-Only Documentation:** Keep repository docs (`README.md`, `docs/`, `docs/adr/`) in English only. (App runtime i18n JSONs under `src/i18n/locales/` are separate from repo docs.)
4. **ADRs:** Record significant architectural decisions in `docs/adr/000X-<slug>.md`.

---

## 3. Golden Verification Command

Before committing or claiming work complete, run and pass:

```bash
pnpm test:unit && pnpm build
```
