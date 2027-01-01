# Trip Planner

A personal, self-hosted, map-first trip planning tool built to run efficiently on a home **Raspberry Pi 5** and remain accessible both at home on desktop and on mobile over **Tailscale HTTPS** while traveling.

> **Status: v1 Feature Complete — Milestones 1–4 Complete (`#1`–`#34`)**  
> Backend REST API + SQLite WAL/FK migrations, Photon geocoding, Valhalla/OSRM routing & TSP optimization, React + TypeScript + MapLibre GL JS desktop workspace, Transport & Accommodation logistics, responsive 4-tab mobile companion with GPS `Near Me`, installable PWA manifest & icons, and single-container ARM64 Docker packaging are all complete. See [`docs/05-roadmap-and-status.md`](docs/05-roadmap-and-status.md) for details and the v2 backlog.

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
| [docs/05-roadmap-and-status.md](docs/05-roadmap-and-status.md) | Milestone checklists, current progress, and confirmed setup decisions |
| [docs/requirements/](docs/requirements/) | Detailed Functional Requirements (`FR-00`–`FR-05`) and template |
| [docs/rfcs/](docs/rfcs/) | Technical RFCs (`RFC-0001`–`RFC-0005`) and template |
| [.agents/skills/](.agents/skills/) | Repository agent workflow skills (`start-feature-requirements`, `write-feature-rfc`, `create-rfc-issues`, `develop-github-issue`, `peer-review`) |
| [GitHub Issues](https://github.com/Vlad2000Andrei/trip-planner/issues) | Jira-style ticket tracking across [Milestones](https://github.com/Vlad2000Andrei/trip-planner/milestones) |

## Local Docker & Raspberry Pi Deployment

- **Local container test:**
  ```bash
  cp .env.example .env
  docker compose up --build
  ```
  Serves the compiled React SPA and Rust API on `http://localhost:19094` with SQLite data persisted in `./data`.
- **Raspberry Pi 5 (`~/apps/trip_planner/`):**
  Copy `.env.example` to `~/apps/trip_planner/.env` and `deploy/run.sh` to `~/apps/trip_planner/run.sh`, then run `./run.sh` to pull `vlad2000andrei/trip-planner:latest`, mount `~/apps/trip_planner/data:/data` with WUD auto-update labels, and expose Tailscale HTTPS `:18083` → `localhost:19094`.
