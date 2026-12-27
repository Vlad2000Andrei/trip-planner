# 05 — Roadmap & Project Status

## Current Status

- **Active Phase:** **Phase 0 — Repository & Architecture Documentation (Complete)**
- **Code Written:** None yet (intentionally deferred until documentation and setup choices are finalized).
- **Target Deployment:** Raspberry Pi 5 (`aarch64`, Docker, Tailscale Serve `:18083` → `localhost:19094`).

---

## Milestone Roadmap

> **Mandatory workflow:** All Milestone 1–4 implementation follows strict test-first **TDD** (unit, component, and integration tests written before code) as defined in [`AGENTS.md`](../AGENTS.md).

### Phase 0 — Repository & Documentation Bootstrap
- [x] Inspect target Raspberry Pi 5 hardware, Docker setup, and `~/apps/` + Tailscale Serve layout
- [x] Finalize stack decisions (Rust + `axum` + `sqlx::migrate!` + SQLite; React + TS + Vite + Tailwind + MapLibre; OpenFreeMap / Photon / Valhalla; single ARM64 Docker image)
- [x] Initialize Git repository (`main`) with `.gitignore`, `README.md`, and `AGENTS.md`
- [x] Author architecture and requirements suite in `docs/` (`01` through `05`)
- [x] Publish repository to GitHub (`Vlad2000Andrei/trip-planner`)
- [x] Codify mandatory TDD & testing-pyramid policy (unit, component, and integration tests) in `AGENTS.md`
- [x] Install local Rust toolchain (`rustup`, `rustc 1.101.0`, `cargo 1.101.0`, `clippy`, `rustfmt`) on Windows

### Milestone 1 — Bootstrap & Deploy Skeleton
- [ ] Set up backend test harness (ephemeral migrated SQLite helper, `wiremock`, `tower::ServiceExt`) and write failing-then-passing `/api/v1/health` integration test first
- [ ] Scaffold `backend/` (`Cargo.toml`, `config.rs`, `db.rs`, `error.rs`, `main.rs`, `GET /api/v1/health`) with unit tests for config/error mapping
- [ ] Author initial Flyway-style migration `backend/migrations/0001_initial_schema.sql` with DB component tests verifying auto-run, checksum tracking, WAL/FK pragmas, `CHECK` constraints, and `ON DELETE CASCADE`
- [ ] Wire `utoipa` OpenAPI endpoint (`/api/openapi.json`) and test generated spec
- [ ] Set up frontend test harness (`Vitest`, `@testing-library/react`, `@testing-library/user-event`, `jsdom`) and write initial failing-then-passing component tests first
- [ ] Scaffold `frontend/` (React + TypeScript + Vite + Tailwind + MapLibre GL JS rendering an OpenFreeMap base map)
- [ ] Add multi-stage ARM64 `Dockerfile`, `docker-compose.yml`, and `deploy/run.sh` (Docker Hub + WUD + Tailscale Serve `:18083` → `19094`)
- [ ] Smoke-test container build locally and deploy skeleton to the Pi over Tailscale Serve

### Milestone 2 — Trips, Map & Shortlists
- [ ] Trips CRUD (`GET/POST/PATCH/DELETE /api/v1/trips`) with automatic `days` sync
- [ ] Trips Home UI (Upcoming / Draft / Past) + Create Trip modal with destination search
- [ ] Backend `Geocoder` trait + Photon client + SQLite `geocode_cache` (`GET /api/v1/geo/search`)
- [ ] Places / Shortlists CRUD (`Food`, `Coffee`, `Drinks`, `Things to Do`, `Other`)
- [ ] Desktop split-screen workspace with live category-colored MapLibre pins, hover/click sync, and click-to-drop-pin entry

### Milestone 3 — Day Planner & Routing
- [ ] Day tabs, day metadata editing, and `+ Pull from Shortlist` picker (with proximity sorting)
- [ ] Drag-and-drop stop reordering (`@dnd-kit`) backed by atomic `PUT /api/v1/days/:id/stops/reorder`
- [ ] Backend `Router` trait + Valhalla client (with OSRM fallback) + SQLite `route_cache`
- [ ] Route polylines, travel leg connectors (`distance` / `duration`), and per-leg travel mode overrides
- [ ] Transit fallback estimate + 1-tap external Google Maps transit link
- [ ] Smart map filter mode: *Selected Day + Nearby Unscheduled Shortlist*
- [ ] One-click *Optimize Day Order* preview & apply (`POST /api/v1/days/:id/optimize`)

### Milestone 4 — Transport, Accommodation & Mobile Companion
- [ ] Accommodations CRUD + map anchor pins + auto-linking to staying nights & check-out day
- [ ] Transports CRUD + origin/destination hub pins & map arcs + auto-linking to departure/arrival days
- [ ] Optional accommodation start/end anchoring in daily route computation
- [ ] Dedicated Logistics tab UI with 1-click booking-reference copy
- [ ] Responsive Mobile Companion views (`Today`, `Map` w/ GPS *Near Me*, `Shortlists`, `Bookings`) + PWA manifest

### v2 Backlog (Deferred Beyond v1)
- [ ] File attachments (PDFs/screenshots for boarding passes & confirmations) stored on `/data`
- [ ] Opening-hours conflict hints
- [ ] Google Maps shared URL importer
- [ ] Read-only offline PWA caching via service worker
- [ ] Trip export (JSON, GeoJSON, Markdown)
- [ ] Optional paid `Geocoder` / `Router` provider plugins (Google Places, Mapbox, live transit)

---

## Confirmed Setup Decisions

1. **Local Rust toolchain:** `rustup` installed locally on Windows (`stable-x86_64-pc-windows-msvc`, `rustc 1.101.0`, `cargo 1.101.0`, `clippy`, `rustfmt`) for fast local iteration and TDD.
2. **Pi deployment workflow:** Single multi-stage ARM64 Docker image published to **Docker Hub** (`vlad2000andrei/trip-planner:latest`) and automatically updated on the Pi via **WUD (What's Up Docker)**, matching the existing Pi apps (`home-master`, `map-2-poster`, `budget-tracker`).
3. **Port allocation:** Tailscale HTTPS `:18083` → `localhost:19094` (verified unused on the Raspberry Pi via `ss -tln` and `tailscale serve status`).
4. **Development methodology:** Strict test-first **TDD** with unit, component, and integration tests written before implementation code (codified in [`AGENTS.md`](../AGENTS.md)).
