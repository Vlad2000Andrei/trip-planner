# 03 — Architecture & Tech Stack

## High-Level System Architecture

```mermaid
flowchart LR
    Client["Browser / Phone PWA"] -->|"HTTPS via Tailscale (:18083)"| Container
    subgraph Pi["Raspberry Pi 5 (Docker, --network host)"]
        subgraph Container["trip-planner container (:19094)"]
            SPA["Compiled React SPA (Static Files)"]
            API["Rust Backend (Axum REST API)"]
            SQLite[("SQLite DB (WAL Mode)")]
            API <--> SQLite
        end
        HostVol["~/apps/trip_planner/data"] -.-> SQLite
    end
    Client -->|"Vector Tiles"| Tiles["OpenFreeMap Tile CDN"]
    API -->|"Cached Geocoding"| Photon["Photon API (OSM)"]
    API -->|"Cached Routing / Optimize"| Valhalla["Valhalla API (OSRM fallback)"]
```

- **Single container boundary:** The Rust server serves both `/api/*` and the compiled React static bundle with SPA fallback routing.
- **No CORS complexity:** Browser calls `/api/v1/...` on the same origin.
- **Single source of persistent truth:** SQLite database file lives on the bind-mounted host path `~/apps/trip_planner/data:/data`.

---

## Tech Stack Breakdown

### Backend — Rust
- **Web framework:** `axum` + `tokio` + `tower-http` (static file serving, SPA fallback, tracing, compression).
- **Database & migrations:** `sqlx` (bundled `libsqlite3-sys`, async pool, WAL & FK pragmas) + `sqlx::migrate!` for Flyway-style versioned, SHA-384 checksummed SQL migrations compiled directly into the binary and executed automatically on startup.
- **HTTP client & serialization:** `reqwest` (proxying Photon/Valhalla/OSRM), `serde` + `serde_json`.
- **API contract & docs:** `utoipa` (generates OpenAPI 3.1 JSON directly from Rust DTOs + optional Swagger UI at `/api/docs`).
- **Expected Pi 5 footprint:** ~10–25 MB idle RAM, sub-100 ms cold start, small static-like binary inside a slim Debian container.

### Frontend — React + TypeScript
- **Build tool:** Vite.
- **UI styling:** Tailwind CSS.
- **Map renderer:** MapLibre GL JS (smooth WebGL vector tiles, custom layers, zero API keys).
- **Drag-and-drop:** `@dnd-kit` for accessible desktop and touch-friendly day stop reordering.
- **Type safety:** TypeScript types generated from the backend's `utoipa` OpenAPI schema so Rust remains the single source of truth for DTOs.

### Maps, Search & Routing (100% Free Default)
- **Map tiles:** **OpenFreeMap** vector tiles (OSM-based, no API key or billing account).
- **Place search / geocoding:** **Photon** (OSM-based autocomplete with location bias around the active trip's center coordinates).
- **Routing & stop optimization:** **Valhalla** (walking, cycling, driving routes + optimized trip/TSP ordering), with **OSRM** as a lightweight fallback for standard routing legs if Valhalla is unreachable.

### Testing & Quality Stack
All development follows strict test-first **TDD** (see [`AGENTS.md`](../AGENTS.md) for the mandatory workflow and coverage expectations):
- **Backend (Rust):** `cargo test` (co-located unit tests, repository/service component tests against ephemeral migrated SQLite DBs, and full HTTP integration tests in `backend/tests/*.rs` using `tower::ServiceExt` and `wiremock`), plus `cargo clippy --all-targets -- -D warnings` and `cargo fmt --check`.
- **Frontend (React + TypeScript):** `Vitest`, `@testing-library/react`, `@testing-library/user-event`, and `jsdom` (unit tests for utilities/hooks, component tests with MapLibre mocked, and multi-component integration tests against mocked `/api/v1` responses), plus `tsc --noEmit`.

---

## Geo & Routing Service Architecture

External map/geo services sit behind small Rust traits inside `backend/src/services/`:

- `Geocoder` trait (`search(query, bias_lat, bias_lng) -> Vec<GeoResult>`)
- `Router` trait (`route_legs(waypoints, mode) -> RouteResult`, `optimize_order(waypoints, mode) -> OptimizeResult`)

### Caching & Resilience Strategy
- **Geocode cache (`geocode_cache`):** Normalized query + rounded bias coordinates cached in SQLite with TTL to make repeat typing instant and minimize upstream load.
- **Route cache (`route_cache`):** Cached leg GeoJSON geometry, distance (meters), and duration (seconds) keyed by rounded coordinates (5 decimal places, ~1 m precision) + travel mode.
- **Transit fallback:** Public OSM routing engines do not provide live global public-transit timetables. For `transit` legs, the backend returns a straight-line distance/time estimate labeled as estimated, and the frontend pairs it with a 1-tap deep-link to Google Maps / Apple Maps transit directions.
- **Future extensibility:** Because callers only depend on the `Geocoder` and `Router` traits, optional paid providers (e.g., Google Places, Mapbox, OpenRouteService) can be added later via `.env` config without touching route handlers or UI components.

---

## Target Monorepo Layout

Planned structure once implementation begins (Milestone 1):

```text
trip-planner/
├── AGENTS.md                  # Operating guidelines for AI agents
├── README.md                  # Project overview & doc index
├── docs/                      # Architecture, specs, API contract, roadmap
├── backend/
│   ├── Cargo.toml
│   ├── migrations/
│   │   └── 0001_initial_schema.sql
│   └── src/
│       ├── main.rs            # Startup, migrations, router wiring, SPA fallback
│       ├── config.rs          # Environment config (PORT, DATABASE_URL, STATIC_DIR, geo URLs)
│       ├── db.rs              # SQLite pool + WAL/FK/busy_timeout pragmas
│       ├── error.rs           # Unified JSON error mapping
│       ├── models/            # Domain structs & utoipa OpenAPI schemas
│       ├── routes/            # health, trips, places, accommodations, transports, days, stops, geo
│       └── services/          # Geocoder (Photon), Router (Valhalla + OSRM fallback), SQLite caches
├── frontend/
│   ├── package.json
│   └── src/
│       ├── api/               # Typed client generated from OpenAPI schema
│       ├── components/        # MapCanvas, DayTimeline, ShortlistPanel, LogisticsPanel
│       └── pages/             # TripsHome, TripWorkspace, MobileToday
├── Dockerfile                 # Multi-stage: Vite build + cargo-chef Rust build + slim runtime
├── docker-compose.yml         # Local containerized development & testing
└── deploy/
    └── run.sh                 # Pi launcher matching ~/apps/<app>/run.sh + tailscale serve
```

---

## Raspberry Pi 5 Deployment Architecture

### Verified Host Environment
- **Hardware:** Raspberry Pi 5 Model B Rev 1.1 (`aarch64`, 8 GB RAM, ~5.5 GB RAM and ~36 GB storage free at architecture time).
- **OS & Runtime:** Debian GNU/Linux 13 (`trixie`), Docker 29.1.3, Tailscale Serve configured.

### Alignment with Existing `~/apps/` Convention
Existing services on the Pi live under `~/apps/<service>/run.sh` (launched by `~/apps/run_all.sh`) and follow these conventions:
- **Distribution & auto-updates (confirmed):** Multi-arch / `linux/arm64` Docker image published to **Docker Hub** (`vlad2000andrei/trip-planner:latest`) and automatically updated on the Pi by **WUD (What's Up Docker)**, matching `home-master`, `map-2-poster`, and `budget-tracker`.
- `--network host`
- `--restart always`
- `--env-file .env`
- Watch labels for WUD (What's Up Docker): `wud.watch=true` and `wud.watch.digest=true`
- Tailscale Serve HTTPS proxy (`sudo tailscale serve -bg --https=<ext> localhost:<int>`)

### Port Allocation Table

| Service | Tailscale HTTPS Port | Localhost Port | Status |
| --- | --- | --- | --- |
| `home-master` | `18080` | `19090` | Existing |
| `map-2-poster` | `18081` | `19091` | Existing |
| `budget-tracker-backend` | *(internal)* | `19092` | Existing |
| `budget-tracker-frontend` | `18082` | `19093` | Existing |
| **`trip-planner`** | **`18083`** | **`19094`** | **Confirmed (free on Pi)** |

### Single Multi-Stage `Dockerfile` Design
1. **Stage 1 (`frontend-builder`):** Node image compiles React + Vite + Tailwind into `dist/`.
2. **Stage 2 (`backend-planner` / `backend-builder`):** Rust image using `cargo-chef` to cache crate dependencies, compiling the release binary with bundled SQLite (`libsqlite3-sys`) and embedded `migrations/` for `linux/arm64` (`aarch64`).
3. **Stage 3 (`runtime`):** Slim Debian image with `ca-certificates`, copying only the compiled binary and `frontend/dist/`. Mounts `~/apps/trip_planner/data:/data` for SQLite persistence. Expected image size: ~35–50 MB.

---

## Architecture Decision Records (ADRs)

| ID | Decision | Rationale |
| --- | --- | --- |
| **ADR-001** | **Rust (`axum` + `tokio`) backend** | User preference for a compiled, efficient backend over Node/Python; minimal idle RAM (~10–25 MB) and strong type safety on Raspberry Pi 5. |
| **ADR-002** | **SQLite (WAL) + `sqlx::migrate!`** | Zero extra DB container footprint, trivial single-directory backup, and Flyway-equivalent versioned SQL files with SHA-384 checksum verification compiled into the binary. |
| **ADR-003** | **React + TypeScript + Vite + Tailwind + MapLibre GL JS** | Strongest ecosystem for interactive split-pane maps, drag-and-drop (`@dnd-kit`), and responsive mobile PWA views; compiles to static files served by Rust. |
| **ADR-004** | **Free OSM / OpenFreeMap / Photon / Valhalla (+ OSRM fallback) behind traits + SQLite cache** | Delivers full maps, autocomplete search, routing, and TSP optimization with zero API keys while preserving a clean upgrade path for optional paid providers. |
| **ADR-005** | **Single Docker container serving API + SPA** | Simplifies Tailscale Serve (one port), eliminates CORS, guarantees atomic frontend/backend updates via WUD, and matches `home-master` and `map-2-poster`. |
| **ADR-006** | **Tailscale-only access, no built-in user auth in v1** | Restricting exposure to the private Tailscale tailnet keeps v1 focused and provides valid HTTPS for phone GPS and PWA installation without auth boilerplate. |
| **ADR-007** | **Strict TDD with Unit, Component & Integration tests** | Writing tests before code across Rust modules/repos/HTTP routes and React utilities/components/flows prevents regressions during rapid iteration. |
| **ADR-008** | **Requirements → RFC → GitHub Issues ("No VibeCoding")** | Every feature begins with explicit functional requirements, a technical RFC under `docs/rfcs/`, and tracked GitHub Issues before any TDD implementation starts. |
| **ADR-009** | **Feature-Branch PR Workflow & Small PR Cap (≤ 700 target, < 1,000 max)** | Never pushing directly to `main` and capping every PR below 1,000 LOC (targeting ≤ 700 LOC, excl. lockfiles) keeps reviews fast and prevents hidden bugs. |
| **ADR-010** | **Autonomous Agent Peer Review (Plan + Fresh Code Review via Gemini Hydrogen / mid-tier)** | Every ticket undergoes plan review with a separate **Gemini Hydrogen** agent (or equivalent mid-tier model, not top-of-the-line) before coding, plus a brand-new reviewer agent for code review and thorough testing before merging its small PR into `main`—keeping reviews fast, unbiased, and quota-efficient. |
