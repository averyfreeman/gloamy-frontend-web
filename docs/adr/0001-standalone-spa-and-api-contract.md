# ADR-0001: Standalone Vue 3 SPA & Runtime-Guarded Desktop Bridge

**Status:** Accepted  
**Date:** 2026-12-03  

## Context
The Gloamy web interface was originally embedded inside `gloamy-backend` and later patched via brittle `overlays/` and `.patch` files inside `gloamy-frontend-desktop`. That coupled web development to Rust/Tauri toolchains and caused frequent merge conflicts.

## Decision
1. **Standalone SPA:** `gloamy-frontend-web` is maintained as an independent Vue 3 + TypeScript + Vite repository with zero `src-tauri/` host code.
2. **Runtime-Guarded Desktop IPC:** Desktop-only commands (`get_daemon_status`, `request_pairing_code`, `get_keep_daemon_running`, `set_keep_daemon_running`) live in `src/lib/desktop.ts` behind `window.__TAURI__?.core` guards so the exact same build runs cleanly in browsers and inside Tauri 2.
3. **API Contract:** All backend calls conform to `gloamy-backend/docs/openapi.json` (`/api/auth/login`, `/api/status`, `/api/chat`, `/ws/chat`, opt-in `/api/events`).

## Consequences
- Web CI (`pnpm test:unit && pnpm build`) runs in seconds with no Rust or WebKitGTK dependency.
- `gloamy-frontend-desktop` consumes this repo cleanly via a pinned `ui/` git submodule.
