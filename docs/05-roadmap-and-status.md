# 05 — Roadmap & Project Status

## Current Status

- **Active Phase:** **Milestone 4 — Transport, Accommodation & Mobile Companion (Next: `#33`)**
- **Code Written:** Backend SQLite schema (`0001_initial_schema.sql`), WAL/FK pool & DB test harness (`#2`); Axum server, `AppConfig`, unified `AppError` envelope, OpenAPI 3.1 + vendored Swagger UI, `/api/v1/health`, and SPA/API 404 isolation (`#1`); React + TypeScript + Vite + Tailwind CSS frontend scaffold, typed API client, live health indicator, and Vitest/RTL/jsdom test harness with reusable `maplibre-gl` mock (`#3`); reusable MapLibre GL JS `BaseMap` component with OpenFreeMap vector tiles, navigation controls, resize handling, and error fallback (`#4`); multi-stage ARM64 `Dockerfile`, `.dockerignore`, `.env.example`, `docker-compose.yml`, and Pi `deploy/run.sh` with Tailscale Serve `:18083` (`#5`); Trip `utoipa` DTOs & validation helpers, pure `plan_day_sync` date-sync planner, and transactional `trip_service` with single-query summary counts and `409 DAY_HAS_STOPS` / `?force=true` guard (`#6`); Trips CRUD REST endpoints (`/api/v1/trips`, `/api/v1/trips/{id}?force=false`), JSON validation extractors, `utoipa` OpenAPI registration, and HTTP integration tests (`#23`); `Geocoder` trait, `PhotonGeocoder` (`8 s` timeout, GeoJSON normalization, location bias), SQLite-backed `CachedGeocoder` (`geocode_cache` with 3-decimal rounding & 30d/1h TTL), and `GET /api/v1/geo/search` (`#7`); Place `utoipa` DTOs (`PlaceCategory`, `PlacePriority`, `PlaceStatus`, `ScheduledDayRef`, `Place`, `PlaceFilter`), validation helpers (`http`/`https` URLs, WGS-84 bounds, duration, deduplicated `tags`), and `place_service` CRUD with keyword/facet filtering and live `scheduled_days` projection (`#8`); Places/Shortlists REST endpoints (`GET/POST /api/v1/trips/{id}/places`, `PATCH/DELETE /api/v1/places/{id}`), `PlaceFilter` query validation, `utoipa` OpenAPI registration, and HTTP integration tests (`#24`); Frontend Trips API client (`frontend/src/api/trips.ts`), pure trip grouping/date formatting helpers (`frontend/src/utils/trips.ts`), `react-router-dom` routing (`/` and `/trips/:tripId` workspace stub), and `TripsHome` page with `Upcoming`/`Draft`/`Past` sections, summary counts, empty state, and delete confirmation (`#9`); Typed Geo Search API client (`frontend/src/api/geo.ts`), trip form validation & `409 DAY_HAS_STOPS` conflict parser (`frontend/src/utils/tripForm.ts`), and `TripFormModal` wired into `TripsHome` with `300 ms` debounced Photon destination search and `?force=true` date-shrink confirmation (`#25`); Typed Places API client (`frontend/src/api/places.ts`) and desktop ~40/60 split-screen `TripWorkspace` shell with `< Trips` header, `Add Place` hook, accessible `Day Planner` / `Shortlists` / `Logistics` tabs, 404/error/retry states, and trip-centered `BaseMap` (`#10`); Shortlists helpers (`frontend/src/utils/places.ts`), `ShortlistPanel` (category chips, priority/status/`Unscheduled only`/keyword filters, live `Unscheduled`/`Day N` badges, safe external links, `Focus`/`Edit`/`Delete` confirmation), and `PlaceFormModal` (trip-biased `300 ms` debounced Photon search, `initialCoords` hook, manual entry, validation) wired into `TripWorkspace` (`#26`); `TripMap` (`frontend/src/components/TripMap.tsx`) and `mapGeometry` helpers (`frontend/src/utils/mapGeometry.ts`) extending `BaseMap` with category-coded pins, bounds fitting, two-way list-map hover/selection sync, XSS-safe pin popover, and click-to-drop-pin mode wired into `TripWorkspace` and `ShortlistPanel` (`#27`); Day & DayStop `utoipa` DTOs (`TravelMode`, `DayWithStops`, `DayStop`, `DayStopPlace`, tri-state PATCH requests), strict `HH:MM` and permutation validators, and transactional `day_service` (list/update days, cross-trip & duplicate-guarded stop scheduling, nullable override clearing, atomic delete compaction & stop reordering) (`#11`); Days & Day Stops REST endpoints (`GET /api/v1/trips/{id}/days`, `PATCH /api/v1/days/{id}`, `POST /api/v1/days/{id}/stops`, `PATCH/DELETE /api/v1/stops/{id}`, `PUT /api/v1/days/{id}/stops/reorder`), `utoipa` OpenAPI registration, and HTTP integration tests (`#28`); Routing DTOs (`RoutePoint`, `GeoJsonLineString`, `RoutedLeg`), object-safe `RouterProvider` trait, pure `decode_polyline6` decoder, Haversine detour-adjusted `estimate_leg`, `ValhallaRouter`, and `OsrmRouter` fallback client (`#12`); SQLite `route_cache`-backed `CachedFallbackRouter` (5-decimal rounding key, 30-day TTL, Valhalla → OSRM → `estimate_leg` fallback without caching outage estimates, `transit` bypass), Google Maps `external_maps_url` builder, and `GET /api/v1/days/{id}/route` endpoint + OpenAPI & `wiremock` integration tests (`#29`); Valhalla `/optimized_route` TSP optimizer (`RouterProvider::optimize_order`, `transit` → `walk`/`pedestrian` costing fallback, strict `original_index` permutation validation), `day_service::optimize_day` (`< 4` stop short-circuit, `?apply=false` preview vs atomic `?apply=true` transaction with `409 STOPS_CHANGED` concurrency guard), and `POST /api/v1/days/{id}/optimize` endpoint + OpenAPI & `wiremock` integration tests (`#13`); Frontend Days/Stops API client (`frontend/src/api/days.ts`), pure day/stop helpers (`frontend/src/utils/days.ts`), and `@dnd-kit` sortable `DayPlannerPanel` (synced day tabs, draft empty state, day title/notes/mode editor, stop inline overrides/removal, optimistic reorder with rollback alert, Shortlists `Unscheduled` sync) wired into `TripWorkspace` (`#14`); Geo & proximity utilities (`frontend/src/utils/geo.ts`), `getDayRoute` client (`frontend/src/api/days.ts`), proximity-sorted `PullShortlistModal` (`frontend/src/components/PullShortlistModal.tsx`), and per-leg `LegConnector` with mode override, `Est.` badge, and Google Maps transit link (`frontend/src/components/LegConnector.tsx`) wired into `DayPlannerPanel` & `TripWorkspace` (`#30`); `TripMap` segmented filter bar (`All Places`, `Selected Day`, `Day + Nearby Unscheduled`), numbered stop pins (`1..N`), GeoJSON `LineString` route layers (`walk`/`bike`/`drive`/`transit`/estimate dashed) via `buildRouteFeatureCollection` & `computeMapPinItems` (`frontend/src/utils/mapGeometry.ts`), and faded nearby unscheduled pins with 1-click `Add to Day` popover action wired into `TripWorkspace` (`#15`); `optimizeDayOrder` API client (`frontend/src/api/days.ts`), `formatRouteDelta` & `mapOptimizeStops` helpers (`frontend/src/utils/geo.ts`, `frontend/src/utils/days.ts`), and `OptimizePreviewModal` (`frontend/src/components/OptimizePreviewModal.tsx`) wired into `DayPlannerPanel` (`>= 3` stops guard) and `TripWorkspace` with atomic `listDays` + `dayRoute` / `TripMap` polyline refresh on apply (`#31`); Accommodation `utoipa` DTOs (`Accommodation`, `DayStayingAccommodation`, tri-state `UpdateAccommodationRequest`), date/time/URL/paired-coordinate validators, pure `link_accommodations_to_day` matcher, `accommodation_service` CRUD, `GET/POST /api/v1/trips/{id}/accommodations` & `PATCH/DELETE /api/v1/accommodations/{id}` endpoints, and single-query dynamic day hydration on `DayWithStops` (`#16`); hotel start/end route anchoring (`RouteLegKind`, deterministic geocoded stay selection, `?include_hotel_anchors=true` on `/days/{id}/route` and `/days/{id}/optimize` round-trip TSP) (`#32`); Transport `utoipa` DTOs (`TransportMode`, `TransportDayRole`, `Transport`, `DayTransport`, tri-state `UpdateTransportRequest`), date/time/paired-coordinate/text validators, pure `link_transports_to_day` matcher, `transport_service` CRUD, `GET/POST /api/v1/trips/{id}/transports` & `PATCH/DELETE /api/v1/transports/{id}` endpoints, and single-query dynamic day hydration on `DayWithStops` (`#17`); reusable `CopyButton` (`navigator.clipboard.writeText` + `execCommand` fallback), Accommodations API client (`frontend/src/api/logistics.ts`), stay formatting/validation helpers (`frontend/src/utils/logistics.ts`), `LogisticsPanel` (chronological stays, booking-ref copy, `Focus on Map`, `Ungeocoded` chip, delete confirmation, `#33` Transports placeholder), and trip-biased Photon `AccommodationFormModal` wired into `TripWorkspace` & `TripMap` with silent `listDays` re-sync (`#18`).
- **Tracking Board:** [GitHub Issues](https://github.com/Vlad2000Andrei/trip-planner/issues) · [GitHub Milestones](https://github.com/Vlad2000Andrei/trip-planner/milestones) (34 small-PR tickets across 4 milestones).
- **Target Deployment:** Raspberry Pi 5 (`aarch64`, Docker Hub + WUD, Tailscale Serve `:18083` → `localhost:19094`).

---

## Milestone Roadmap

> **Mandatory workflow ("No VibeCoding"):** Every feature flows through **Functional Requirements (`docs/requirements/`) → Technical RFC (`docs/rfcs/`) → Right-Sized Issues (`#N`) → Feature Branch + Plan → Peer Plan Review → TDD & Thorough Testing → Small PR (`≤ 700 LOC` target, `< 1,000 LOC` hard cap) → Fresh Peer Code Review → Final Test & Merge to `main`** as defined in [`AGENTS.md`](../AGENTS.md).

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
- [x] Create GitHub labels (12), milestones (4), and Jira-style issues (`#1`–`#34`, right-sized to ≤ 700 LOC target / < 1,000 LOC cap) linked back to FRs & RFCs
- [x] Create repository workflow skills under `.agents/skills/` (`start-feature-requirements`, `write-feature-rfc`, `create-rfc-issues`, `develop-github-issue`, `peer-review`)

### Milestone 1 — Bootstrap & Deploy Skeleton
*FR: [`FR-00`](requirements/FR-00-platform-and-foundation.md) · RFC: [`RFC-0001`](rfcs/RFC-0001-platform-bootstrap-and-deployment.md)*
- [x] [`#2`](https://github.com/Vlad2000Andrei/trip-planner/issues/2) — Create `0001_initial_schema.sql` migration, SQLite WAL/FK pool & ephemeral DB test harness (~500 LOC)
- [x] [`#1`](https://github.com/Vlad2000Andrei/trip-planner/issues/1) — Scaffold Rust Axum server, config, error envelope, OpenAPI & `/api/v1/health` (~520 LOC, deps: `#2`)
- [x] [`#3`](https://github.com/Vlad2000Andrei/trip-planner/issues/3) — Scaffold React + TS + Vite + Tailwind + Vitest/RTL/jsdom test harness (~480 LOC)
- [x] [`#4`](https://github.com/Vlad2000Andrei/trip-planner/issues/4) — Implement MapLibre GL JS base map component with OpenFreeMap tiles (~300 LOC)
- [x] [`#5`](https://github.com/Vlad2000Andrei/trip-planner/issues/5) — Multi-stage ARM64 Dockerfile, `docker-compose.yml`, Pi `deploy/run.sh` & Tailscale smoke deploy (~220 LOC)

### Milestone 2 — Trips, Map & Shortlists
*FRs: [`FR-01`](requirements/FR-01-trips-management.md), [`FR-02`](requirements/FR-02-places-and-shortlists.md) · RFC: [`RFC-0002`](rfcs/RFC-0002-trips-geocoding-and-shortlists.md)*
- [x] [`#6`](https://github.com/Vlad2000Andrei/trip-planner/issues/6) — Trip models, date-sync algorithm & transactional trip service (~450 LOC)
- [x] [`#23`](https://github.com/Vlad2000Andrei/trip-planner/issues/23) — Trips CRUD REST endpoints (`/api/v1/trips`), OpenAPI & HTTP integration tests (~400 LOC)
- [x] [`#7`](https://github.com/Vlad2000Andrei/trip-planner/issues/7) — `Geocoder` trait, Photon client, SQLite `geocode_cache` & `/api/v1/geo/search` (~620 LOC)
- [x] [`#8`](https://github.com/Vlad2000Andrei/trip-planner/issues/8) — Place models, validation & Shortlist service with scheduled-day projection (~440 LOC)
- [x] [`#24`](https://github.com/Vlad2000Andrei/trip-planner/issues/24) — Places/Shortlists REST endpoints, OpenAPI & HTTP integration tests (~380 LOC)
- [x] [`#9`](https://github.com/Vlad2000Andrei/trip-planner/issues/9) — Trips API client, router & Trips Home page (`Upcoming`/`Draft`/`Past`) (~420 LOC)
- [x] [`#25`](https://github.com/Vlad2000Andrei/trip-planner/issues/25) — Create/Edit Trip modal with Photon destination search & `409` date-shrink guard (~420 LOC)
- [x] [`#10`](https://github.com/Vlad2000Andrei/trip-planner/issues/10) — Desktop split-screen Trip Workspace shell & Places API client (~360 LOC)
- [x] [`#26`](https://github.com/Vlad2000Andrei/trip-planner/issues/26) — Shortlists panel (filters & badges) & Place add/edit modal with Photon search (~560 LOC)
- [x] [`#27`](https://github.com/Vlad2000Andrei/trip-planner/issues/27) — Category-coded pins, list-map selection sync, popovers & click-to-drop-pin on `TripMap` (~500 LOC)

### Milestone 3 — Day Planner & Routing
*FR: [`FR-03`](requirements/FR-03-day-planner-and-routing.md) · RFC: [`RFC-0003`](rfcs/RFC-0003-day-planner-and-routing.md)*
- [x] [`#11`](https://github.com/Vlad2000Andrei/trip-planner/issues/11) — Days & Day Stops models, validation & transactional service (incl. atomic reorder) (~480 LOC)
- [x] [`#28`](https://github.com/Vlad2000Andrei/trip-planner/issues/28) — Days & Day Stops REST endpoints (`/days`, `/stops`, `/reorder`) & HTTP integration tests (~420 LOC)
- [x] [`#12`](https://github.com/Vlad2000Andrei/trip-planner/issues/12) — `RouterProvider` trait, polyline6 decoder, Valhalla/OSRM clients & leg estimator (~520 LOC)
- [x] [`#29`](https://github.com/Vlad2000Andrei/trip-planner/issues/29) — SQLite `route_cache` fallback orchestrator & `GET /api/v1/days/:id/route` (~460 LOC)
- [x] [`#13`](https://github.com/Vlad2000Andrei/trip-planner/issues/13) — Valhalla TSP day-order optimization endpoint (`/api/v1/days/:id/optimize`) (~500 LOC)
- [x] [`#14`](https://github.com/Vlad2000Andrei/trip-planner/issues/14) — Day Planner panel, day tabs & `@dnd-kit` sortable stop timeline (~560 LOC)
- [x] [`#30`](https://github.com/Vlad2000Andrei/trip-planner/issues/30) — Geo utilities, proximity Pull from Shortlist modal & travel leg connectors (~520 LOC)
- [x] [`#15`](https://github.com/Vlad2000Andrei/trip-planner/issues/15) — Day route polylines, numbered pins & `Day + Nearby Unscheduled` map filter modes (~460 LOC)
- [x] [`#31`](https://github.com/Vlad2000Andrei/trip-planner/issues/31) — Optimize Day Order preview/apply modal & route refresh flow (~360 LOC)

### Milestone 4 — Transport, Accommodation & Mobile Companion
*FRs: [`FR-04`](requirements/FR-04-transport-and-accommodation.md), [`FR-05`](requirements/FR-05-mobile-companion-pwa.md) · RFCs: [`RFC-0004`](rfcs/RFC-0004-transport-and-accommodation.md), [`RFC-0005`](rfcs/RFC-0005-mobile-companion-pwa.md)*
- [x] [`#16`](https://github.com/Vlad2000Andrei/trip-planner/issues/16) — Accommodations CRUD API & dynamic staying/check-out day linking (~480 LOC)
- [x] [`#32`](https://github.com/Vlad2000Andrei/trip-planner/issues/32) — Hotel start/end route anchoring on `/days/:id/route` & `/days/:id/optimize` (~380 LOC)
- [x] [`#17`](https://github.com/Vlad2000Andrei/trip-planner/issues/17) — Transports CRUD API & automatic departure/arrival day linking (~600 LOC)
- [x] [`#18`](https://github.com/Vlad2000Andrei/trip-planner/issues/18) — `CopyButton`, Logistics API client & Accommodations tab/modal (~480 LOC)
- [ ] [`#33`](https://github.com/Vlad2000Andrei/trip-planner/issues/33) — Transports section & dual-hub Photon modal on Logistics tab (~480 LOC)
- [ ] [`#19`](https://github.com/Vlad2000Andrei/trip-planner/issues/19) — Hotel anchors & transport cards in Day Planner + stay pins/transport arcs on map (~620 LOC)
- [ ] [`#20`](https://github.com/Vlad2000Andrei/trip-planner/issues/20) — Maps deep-link utils, responsive `MobileNav` & Mobile `Today` view (~480 LOC)
- [ ] [`#34`](https://github.com/Vlad2000Andrei/trip-planner/issues/34) — Mobile `Bookings` quick-lookup view & mobile navigation integration tests (~350 LOC)
- [ ] [`#21`](https://github.com/Vlad2000Andrei/trip-planner/issues/21) — Browser GPS `Near Me` map radar & live distance sorting on Shortlists (~540 LOC)
- [ ] [`#22`](https://github.com/Vlad2000Andrei/trip-planner/issues/22) — PWA Web App Manifest, app icons & mobile viewport polish (~260 LOC)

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
4. **Development methodology:** Strict **FR → RFC → GitHub Issues → Feature Branch + TDD → Small PR** workflow with unit, component, and integration tests written before implementation code (codified in [`AGENTS.md`](../AGENTS.md)).
5. **Branching & PR size policy:** Never push directly to `main`. Every issue ships as its own small Pull Request targeting **≤ 700 changed lines** (hard cap **< 1,000 changed lines**, excluding lockfiles) reviewed before merging into `main`.
6. **Autonomous peer-review workflow:** Plan Review → TDD & thorough testing → Small PR → **fresh** Code Review using a separate **Gemini Hydrogen** (`gemini-4-hydrogen-medium`/`high`) agent or equivalent mid-tier model (not top-of-the-line) → Merge to `main`.
