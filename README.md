# Trip Planner

A personal, self-hosted, map-first trip planning tool built to run efficiently on a home **Raspberry Pi 5** and remain accessible both at home on desktop and on mobile over **Tailscale HTTPS** while traveling.

> **Status: Phase 0 — Architecture & Documentation**  
> No application code has been written yet. This repository currently defines the project vision, interfaces, architecture, data model, API contract, and milestone roadmap.

## Tech Stack

| Layer | Choice |
| --- | --- |
| **Backend** | Rust (`axum`, `tokio`, `tower-http`, `serde`, `reqwest`, `utoipa`) |
| **Database & Migrations** | SQLite (WAL mode) via `sqlx` + `sqlx::migrate!` (Flyway-style versioned, checksummed SQL migrations) |
| **Frontend** | React + TypeScript + Vite + Tailwind CSS + MapLibre GL JS + `@dnd-kit` |
| **Maps, Search & Routing** | Free/no-key defaults: **OpenFreeMap** vector tiles, **Photon** geocoding, **Valhalla** routing (with **OSRM** fallback), cached in SQLite |
| **Packaging & Hosting** | Single multi-stage ARM64 (`aarch64`) Docker image on Raspberry Pi 5, exposed via Tailscale Serve (`:18083` → `localhost:19094`) |

## Documentation

| Document | Contents |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Operating rules and technical guardrails for future AI agents |
| [docs/01-vision-and-requirements.md](docs/01-vision-and-requirements.md) | Goals, workflows, functional/non-functional requirements, and v1 scope |
| [docs/02-interfaces-and-ux.md](docs/02-interfaces-and-ux.md) | Desktop split-screen workspace, Trips Home, and mobile companion views |
| [docs/03-architecture-and-stack.md](docs/03-architecture-and-stack.md) | System diagram, stack rationale, geo/routing design, Pi deployment, and ADRs |
| [docs/04-data-model-and-api.md](docs/04-data-model-and-api.md) | SQLite schema, ER diagram, migration rules, domain linking, and REST API contract |
| [docs/05-roadmap-and-status.md](docs/05-roadmap-and-status.md) | Milestone checklists, current progress, and open setup decisions |
