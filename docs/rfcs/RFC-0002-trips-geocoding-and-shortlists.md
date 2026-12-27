# RFC-0002 — Trips, Geocoding Proxy & Categorized Shortlists

| Field | Value |
| --- | --- |
| **ID** | `RFC-0002` |
| **Status** | `Accepted` |
| **Target Milestone** | Milestone 2 |
| **Implements FRs** | [`FR-01`](../requirements/FR-01-trips-management.md), [`FR-02`](../requirements/FR-02-places-and-shortlists.md) |
| **GitHub Milestone** | Milestone 2: Trips, Map & Shortlists |

## Context & Goals

Milestone 2 delivers the first end-to-end user-facing workflow: creating and managing multiple trips (with safe automatic day generation), searching for real places via Photon with SQLite caching, curating categorized shortlists (`food`, `coffee`, `drinks`, `activity`, `other`), and viewing/pinning everything on the desktop split-screen Trip Workspace (~40/60).

## Detailed Technical Design

### Data Model / Migrations
Uses `trips`, `days`, `places`, `day_stops`, and `geocode_cache` from `0001_initial_schema.sql` — **no new migration expected**.

### Backend Modules & API Contracts
- **Trips (`backend/src/models/trip.rs`, `backend/src/routes/trips.rs`, `backend/src/services/trip_service.rs`):**
  - Pure date-sync helper `plan_day_sync(existing_days, existing_stop_counts, new_range) -> DaySyncPlan { to_create, to_delete_empty, conflicting_days }` unit-tested offline.
  - Endpoints: `GET /api/v1/trips`, `POST /api/v1/trips`, `GET /api/v1/trips/:id`, `PATCH /api/v1/trips/:id?force=false`, `DELETE /api/v1/trips/:id`.
  - Summary SQL uses `LEFT JOIN` subqueries to compute `day_count`, `place_count`, `accommodation_count`, `transport_count` in one query.
  - `PATCH` executes `plan_day_sync` inside a SQLite transaction; returns `409 Conflict` with `{ "error": { "code": "DAY_HAS_STOPS", "message": "...", "details": { "affected_days": [...] } } }` when `conflicting_days` is non-empty and `force != true`.
- **Geocoder (`backend/src/services/geocoder.rs`, `backend/src/routes/geo.rs`):**
  - `#[async_trait] pub trait Geocoder: Send + Sync { async fn search(&self, req: &GeoSearchRequest) -> Result<Vec<GeoResult>, AppError>; }`
  - `PhotonGeocoder` queries `{PHOTON_BASE_URL}/api/?q=...&limit=...&lat=...&lon=...` with `8 s` timeout and `User-Agent: trip-planner/0.1`.
  - `CachedGeocoder<G: Geocoder>` wraps any `Geocoder` with SQLite `geocode_cache`:
    - Key format: `format!("v1|q={}|lat={}|lng={}|lim={}", q.trim().to_lowercase(), round3(lat), round3(lng), limit)`.
    - Default TTL: 30 days (empty results cached for 1 hour so transient gaps don't stick).
  - Route: `GET /api/v1/geo/search?q=...&lat=...&lng=...&limit=8`.
- **Places / Shortlists (`backend/src/models/place.rs`, `backend/src/routes/places.rs`, `backend/src/services/place_service.rs`):**
  - Enums with `serde` + `utoipa`: `PlaceCategory`, `PlacePriority`, `PlaceStatus`.
  - Validation helpers: URL scheme (`http`/`https`), lat/lng range, positive duration, tag normalization (trim, lowercase optional or preserve casing, deduplicate case-insensitively).
  - Projection query attaches `scheduled_days: Vec<ScheduledDayRef>` (`day_id`, `date`, `day_number`, `stop_id`) by joining `day_stops` → `days` ordered by `days.date`.
  - Endpoints: `GET /api/v1/trips/:id/places` (filters: `category`, `priority`, `status`, `unscheduled`, `q`), `POST /api/v1/trips/:id/places`, `PATCH /api/v1/places/:id`, `DELETE /api/v1/places/:id`.
  - Shared `utoipa` annotations exposed in `/api/openapi.json`; generate/update `frontend/src/api/schema.ts`.

### Frontend Components & State
- Routing: client-side routes `/` (`TripsHome`) and `/trips/:tripId` (`TripWorkspace`) via `react-router-dom`.
- `pages/TripsHome.tsx`: Groups trips into `Upcoming`, `Draft`, `Past` via pure helper `groupTripsByStatus(trips, todayStr)`.
- `components/TripFormModal.tsx`: Create/Edit trip modal with debounced Photon destination search populating `center_lat`/`center_lng`.
- `pages/TripWorkspace.tsx`: Split-screen layout (~40% left panel / ~60% right persistent MapLibre canvas) with header, tab bar (`Day Planner` placeholder until M3, `Shortlists` active, `Logistics` placeholder until M4), selected/hovered `placeId` sync state, and `dropPinMode` toggle.
- `components/ShortlistPanel.tsx`: Category chips (`All`, `Food`, `Coffee`, `Drinks`, `Things to Do`, `Other`), priority/status/`Unscheduled only` filters, keyword search, `PlaceCard` list with schedule badges (`Unscheduled` / `Day N`).
- `components/PlaceFormModal.tsx`: Debounced Photon autocomplete (`300 ms`) biased by trip center, plus manual/drop-pin pre-filled coordinates, category/priority/status selectors, tags input, duration, URL, notes.
- `components/TripMap.tsx`: Extends `BaseMap` with category-colored markers, hover/active highlight, compact click popover, bounds fitting, and click-to-drop-pin cursor/handler.

### Error Handling & Edge Cases
- Paired validation on `start_date`/`end_date`, `center_lat`/`center_lng`, and `/geo/search` `lat`/`lng`.
- Shrinking a trip onto empty days succeeds; shrinking onto days with stops returns `409 DAY_HAS_STOPS`.
- Photon network/HTTP/JSON parse error returns `502 BAD_GATEWAY` cleanly.
- Tag arrays serialize as valid JSON even if empty (`"[]"`).

## Alternatives Considered & Trade-offs

| Option | Pros | Cons | Decision |
| --- | --- | --- | --- |
| Browser calls Photon directly | Saves backend hop | No centralized SQLite cache, harder to swap provider later | Rejected |
| Backend `Geocoder` trait + SQLite cache | Repeat queries instant, rate-limit friendly, pluggable paid provider path | Slight extra Rust module | **Chosen** |
| Duplicate place rows on day scheduling | Simpler naive SQL | Edits drift out of sync, shortlist badges break | Rejected |
| Relational `places` + `day_stops` projection | Single source of truth, clean `Unscheduled` ↔ `Day N` badges | Join query on list | **Chosen** |

## TDD Test Plan (Write First)

### Unit Tests
- Backend: `plan_day_sync` (create, extend, shift, clear, conflict detection, force override), trip date/zoom/lat-lng validation, `geocode_cache` key normalization & rounding, URL/tag/enum validation, `groupTripsByStatus` in frontend `utils/trips.test.ts`, debounce/filter helpers.

### Component Tests
- Backend (ephemeral migrated SQLite): `trip_service` summary counts & transactional day sync, `CachedGeocoder` cache hit vs miss vs expired TTL with mock `Geocoder`, `place_service` filters + `scheduled_days` projection + deleting a trip cascades places.
- Frontend (RTL + mocked MapLibre): `TripsHome.test.tsx`, `TripFormModal.test.tsx` (destination search fills coords), `ShortlistPanel.test.tsx` (category/priority/unscheduled filtering, badges), `PlaceFormModal.test.tsx` (validation + drop-pin prefill), `TripMap.test.tsx` (pin sync & drop-pin callback).

### Integration Tests
- Backend (`backend/tests/trips_geo_places.rs`): Full HTTP CRUD flows for trips (incl. `409 DAY_HAS_STOPS` and `?force=true`), `/api/v1/geo/search` against `wiremock` Photon (verifies upstream called once across 2 identical requests, and `502` on timeout/500), and places CRUD + filters + cascade delete.
- Frontend: `TripWorkspace.integration.test.tsx` simulating creating a place via search/drop-pin, filtering by category, editing, and verifying map pin selection sync against mocked `/api/v1`.

## Ticket Breakdown

| Ticket | GitHub Issue | Area | Priority | Est. LOC | Summary |
| --- | --- | --- | --- | --- | --- |
| T6 | [#6](https://github.com/Vlad2000Andrei/trip-planner/issues/6) | Backend / DB | P0 | ~450 | Trip models, date-sync algorithm & transactional trip service |
| T23 | [#23](https://github.com/Vlad2000Andrei/trip-planner/issues/23) | Backend | P0 | ~400 | Trips CRUD REST endpoints (`/api/v1/trips`), OpenAPI & HTTP integration tests |
| T7 | [#7](https://github.com/Vlad2000Andrei/trip-planner/issues/7) | Backend | P0 | ~620 | `Geocoder` trait, Photon client, SQLite `geocode_cache` & `/api/v1/geo/search` |
| T8 | [#8](https://github.com/Vlad2000Andrei/trip-planner/issues/8) | Backend / DB | P0 | ~440 | Place models, validation & Shortlist service with scheduled-day projection |
| T24 | [#24](https://github.com/Vlad2000Andrei/trip-planner/issues/24) | Backend | P0 | ~380 | Places/Shortlists REST endpoints, OpenAPI & HTTP integration tests |
| T9 | [#9](https://github.com/Vlad2000Andrei/trip-planner/issues/9) | Frontend | P0 | ~420 | Trips API client, router & Trips Home page (`Upcoming`/`Draft`/`Past`) |
| T25 | [#25](https://github.com/Vlad2000Andrei/trip-planner/issues/25) | Frontend | P0 | ~420 | Create/Edit Trip modal with Photon destination search & `409` date-shrink guard |
| T10 | [#10](https://github.com/Vlad2000Andrei/trip-planner/issues/10) | Frontend | P0 | ~360 | Desktop split-screen Trip Workspace shell & Places API client |
| T26 | [#26](https://github.com/Vlad2000Andrei/trip-planner/issues/26) | Frontend | P0 | ~560 | Shortlists panel (filters & badges) & Place add/edit modal with Photon search |
| T27 | [#27](https://github.com/Vlad2000Andrei/trip-planner/issues/27) | Frontend | P0 | ~500 | Category-coded pins, list-map selection sync, popovers & click-to-drop-pin on `TripMap` |
