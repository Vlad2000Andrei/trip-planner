# 05 — Roadmap & Project Status

## Current Status

- **Active Phase:** **Phase 0 — Repository & Architecture Documentation (Complete)**
- **Code Written:** None yet (intentionally deferred until documentation and setup choices are finalized).
- **Target Deployment:** Raspberry Pi 5 (`aarch64`, Docker, Tailscale Serve `:18083` → `localhost:19094`).

---

## Milestone Roadmap

### Phase 0 — Repository & Documentation Bootstrap
- [x] Inspect target Raspberry Pi 5 hardware, Docker setup, and `~/apps/` + Tailscale Serve layout
- [x] Finalize stack decisions (Rust + `axum` + `sqlx::migrate!` + SQLite; React + TS + Vite + Tailwind + MapLibre; OpenFreeMap / Photon / Valhalla; single ARM64 Docker image)
- [x] Initialize Git repository (`main`) with `.gitignore`, `README.md`, and `AGENTS.md`
- [x] Author architecture and requirements suite in `docs/` (`01` through `05`)
- [x] Publish repository to GitHub (`Vlad2000Andrei/trip-planner`)

### Milestone 1 — Bootstrap & Deploy Skeleton
- [ ] Scaffold `backend/` (`Cargo.toml`, `config.rs`, `db.rs`, `error.rs`, `main.rs`, `GET /api/v1/health`)
- [ ] Author initial Flyway-style migration `backend/migrations/0001_initial_schema.sql` and verify auto-run + checksum tracking on startup
- [ ] Wire `utoipa` OpenAPI endpoint (`/api/openapi.json`)
- [ ] Scaffold `frontend/` (React + TypeScript + Vite + Tailwind + MapLibre GL JS rendering an OpenFreeMap base map)
- [ ] Add multi-stage ARM64 `Dockerfile`, `docker-compose.yml`, and `deploy/run.sh`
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

## Open Setup Decisions (To Confirm Before Milestone 1)

1. **Local Rust toolchain:** Install `rustup` locally on the Windows dev machine for fast `cargo test` / `cargo run` feedback, or compile strictly inside Docker?
2. **Pi deployment workflow:** Push ARM64 images to Docker Hub (`vlad2000andrei/trip-planner:latest`) with WUD auto-update (matching other Pi apps), build directly on the Pi over SSH while iterating, or use both (SSH builds during active development, Docker Hub + WUD once stable)?
3. **Port allocation:** Confirm Tailscale HTTPS `:18083` → `localhost:19094` is acceptable for `trip-planner`.
