# 05 — Roadmap & Project Status

## Current Status

- **Active Phase:** **Phase 0 — Requirements, RFCs, Governance & Issue Tracking (Complete)**
- **Code Written:** None yet (intentionally deferred until Vlad reviews FRs, RFCs, and tickets and gives the go-ahead).
- **Tracking Board:** [GitHub Issues](https://github.com/Vlad2000Andrei/trip-planner/issues) · [GitHub Milestones](https://github.com/Vlad2000Andrei/trip-planner/milestones) (22 tickets across 4 milestones).
- **Target Deployment:** Raspberry Pi 5 (`aarch64`, Docker Hub + WUD, Tailscale Serve `:18083` → `localhost:19094`).

---

## Milestone Roadmap

> **Mandatory workflow ("No VibeCoding"):** Every feature flows through **Functional Requirements (`docs/requirements/`) → Technical RFC (`docs/rfcs/`) → GitHub Issue (`#N`) → Strict test-first TDD** as defined in [`AGENTS.md`](../AGENTS.md).

### Phase 0 — Repository, Architecture, FRs, RFCs & Issue Tracking
- [x] Inspect target Raspberry Pi 5 hardware, Docker setup, and `~/apps/` + Tailscale Serve layout
- [x] Finalize stack decisions (Rust + `axum` + `sqlx::migrate!` + SQLite; React + TS + Vite + Tailwind + MapLibre; OpenFreeMap / Photon / Valhalla; single ARM64 Docker image)
- [x] Initialize Git repository (`main`) with `.gitignore`, `README.md`, and `AGENTS.md`
- [x] Author architecture and requirements suite in `docs/` (`01` through `05`)
- [x] Publish repository to GitHub (`Vlad2000Andrei/trip-planner`)
- [x] Codify mandatory TDD & testing-pyramid policy (unit, component, and integration tests) in `AGENTS.md`
- [x] Install local Rust toolchain (`rustup`, `rustc 1.101.0`, `cargo 1.101.0`, `clippy`, `rustfmt`) on Windows
- [x] Codify "No VibeCoding" lifecycle (`FR → RFC → GitHub Issues → TDD`) and templates (`docs/requirements/TEMPLATE.md`, `docs/rfcs/TEMPLATE.md`)
- [x] Author Functional Requirements for all v1 features (`FR-00` through `FR-05`)
- [x] Author Technical RFCs derived from FRs (`RFC-0001` through `RFC-0005`)
- [x] Create GitHub labels (12), milestones (4), and Jira-style issues (`#1`–`#22`) linked back to FRs & RFCs
- [x] Create repository workflow skills under `.agents/skills/` (`start-feature-requirements`, `write-feature-rfc`, `create-rfc-issues`, `develop-github-issue`)

### Milestone 1 — Bootstrap & Deploy Skeleton
*FR: [`FR-00`](requirements/FR-00-platform-and-foundation.md) · RFC: [`RFC-0001`](rfcs/RFC-0001-platform-bootstrap-and-deployment.md)*
- [ ] [`#1`](https://github.com/Vlad2000Andrei/trip-planner/issues/1) — Scaffold Rust Axum server, config, error envelope, OpenAPI & `/api/v1/health` (with `tower::ServiceExt` TDD harness)
- [ ] [`#2`](https://github.com/Vlad2000Andrei/trip-planner/issues/2) — Create `0001_initial_schema.sql` migration, SQLite WAL/FK pool & ephemeral DB test harness
- [ ] [`#3`](https://github.com/Vlad2000Andrei/trip-planner/issues/3) — Scaffold React + TS + Vite + Tailwind + Vitest/RTL/jsdom test harness
- [ ] [`#4`](https://github.com/Vlad2000Andrei/trip-planner/issues/4) — Implement MapLibre GL JS base map component with OpenFreeMap tiles
- [ ] [`#5`](https://github.com/Vlad2000Andrei/trip-planner/issues/5) — Multi-stage ARM64 Dockerfile, `docker-compose.yml`, Pi `deploy/run.sh` & Tailscale smoke deploy

### Milestone 2 — Trips, Map & Shortlists
*FRs: [`FR-01`](requirements/FR-01-trips-management.md), [`FR-02`](requirements/FR-02-places-and-shortlists.md) · RFC: [`RFC-0002`](rfcs/RFC-0002-trips-geocoding-and-shortlists.md)*
- [ ] [`#6`](https://github.com/Vlad2000Andrei/trip-planner/issues/6) — Implement Trips CRUD API & date-range auto-sync for `days` (incl. `409 DAY_HAS_STOPS` guard)
- [ ] [`#7`](https://github.com/Vlad2000Andrei/trip-planner/issues/7) — Implement `Geocoder` trait, Photon client, SQLite `geocode_cache` & `/api/v1/geo/search`
- [ ] [`#8`](https://github.com/Vlad2000Andrei/trip-planner/issues/8) — Implement Places/Shortlists CRUD API with scheduled-day projection & filters
- [ ] [`#9`](https://github.com/Vlad2000Andrei/trip-planner/issues/9) — Build Trips Home page (`Upcoming`/`Draft`/`Past`) & Create/Edit Trip modal with destination search
- [ ] [`#10`](https://github.com/Vlad2000Andrei/trip-planner/issues/10) — Build desktop split-screen Trip Workspace, Shortlists panel & interactive MapLibre pins/drop-pin

### Milestone 3 — Day Planner & Routing
*FR: [`FR-03`](requirements/FR-03-day-planner-and-routing.md) · RFC: [`RFC-0003`](rfcs/RFC-0003-day-planner-and-routing.md)*
- [ ] [`#11`](https://github.com/Vlad2000Andrei/trip-planner/issues/11) — Implement Days metadata, Day Stops CRUD & atomic stop reorder transaction
- [ ] [`#12`](https://github.com/Vlad2000Andrei/trip-planner/issues/12) — Implement `Router` trait, Valhalla client, OSRM fallback, `route_cache` & `/api/v1/days/:id/route`
- [ ] [`#13`](https://github.com/Vlad2000Andrei/trip-planner/issues/13) — Implement Valhalla TSP day-order optimization endpoint (`/api/v1/days/:id/optimize`)
- [ ] [`#14`](https://github.com/Vlad2000Andrei/trip-planner/issues/14) — Build Day Planner timeline with `@dnd-kit` drag-and-drop, proximity shortlist picker & leg connectors
- [ ] [`#15`](https://github.com/Vlad2000Andrei/trip-planner/issues/15) — Render day route polylines, numbered pins, `Day + Nearby Unscheduled` map mode & Optimize preview

### Milestone 4 — Transport, Accommodation & Mobile Companion
*FRs: [`FR-04`](requirements/FR-04-transport-and-accommodation.md), [`FR-05`](requirements/FR-05-mobile-companion-pwa.md) · RFCs: [`RFC-0004`](rfcs/RFC-0004-transport-and-accommodation.md), [`RFC-0005`](rfcs/RFC-0005-mobile-companion-pwa.md)*
- [ ] [`#16`](https://github.com/Vlad2000Andrei/trip-planner/issues/16) — Implement Accommodations CRUD, dynamic day night/check-out linking & hotel route anchoring
- [ ] [`#17`](https://github.com/Vlad2000Andrei/trip-planner/issues/17) — Implement Transports CRUD & automatic departure/arrival day linking
- [ ] [`#18`](https://github.com/Vlad2000Andrei/trip-planner/issues/18) — Build Logistics tab (Accommodations & Transports) with 1-click booking-ref copy & hub search
- [ ] [`#19`](https://github.com/Vlad2000Andrei/trip-planner/issues/19) — Integrate hotel anchors & transport cards into Day Planner and render stay pins/transport arcs on map
- [ ] [`#20`](https://github.com/Vlad2000Andrei/trip-planner/issues/20) — Build responsive mobile shell (4-tab bottom nav), `Today` view & external Google/Apple Maps deep-links
- [ ] [`#21`](https://github.com/Vlad2000Andrei/trip-planner/issues/21) — Implement browser GPS `Near Me` map radar & live distance sorting on Shortlists/Bookings
- [ ] [`#22`](https://github.com/Vlad2000Andrei/trip-planner/issues/22) — Add PWA Web App Manifest, app icons & mobile viewport polish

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
4. **Development methodology:** Strict **FR → RFC → GitHub Issues → test-first TDD** workflow with unit, component, and integration tests written before implementation code (codified in [`AGENTS.md`](../AGENTS.md)).
