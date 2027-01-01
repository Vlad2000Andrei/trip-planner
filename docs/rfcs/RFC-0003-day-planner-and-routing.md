# RFC-0003 — Day Planner, Routing Engine & Order Optimization

| Field | Value |
| --- | --- |
| **ID** | `RFC-0003` |
| **Status** | `Accepted` |
| **Target Milestone** | Milestone 3 |
| **Implements FRs** | [`FR-03`](../requirements/FR-03-day-planner-and-routing.md) |
| **GitHub Milestone** | Milestone 3: Day Planner & Routing |

## Context & Goals

Milestone 3 turns the trip's curated shortlist into an interactive geographic itinerary. It introduces the `days` and `day_stops` APIs with atomic drag-and-drop reordering, a pluggable `Router` trait (Valhalla primary + OSRM fallback + straight-line/transit estimate) backed by SQLite `route_cache`, Valhalla TSP stop optimization with preview/apply, and the MapLibre route polyline + `Selected Day + Nearby Unscheduled` planning workflow.

## Detailed Technical Design

### Data Model / Migrations
Uses `days`, `day_stops`, and `route_cache` from `0001_initial_schema.sql`. No schema change required; enforce unique `(day_id, place_id)` at the service layer (returning `409 PLACE_ALREADY_SCHEDULED` on duplicate add to the same day) so users can still keep a stop on two different days if desired.

### Backend Modules & API Contracts
- **Days & Stops (`backend/src/models/day.rs`, `backend/src/routes/days.rs`, `backend/src/services/day_service.rs`):**
  - `GET /api/v1/trips/:id/days` → returns ordered `DayWithDetails[]` (`id`, `date`, `day_number`, `title`, `default_travel_mode`, `notes`, `stops[]`, `staying_accommodations[]`, `check_out_accommodations[]`, `transports[]`). Accommodation/transport arrays start empty until RFC-0004 populates them.
  - `PATCH /api/v1/days/:id` → updates `title`, `notes`, `default_travel_mode`.
  - `POST /api/v1/days/:id/stops` → validates `place.trip_id == day.trip_id`, prevents duplicate `(day_id, place_id)` (`409`), validates `start_time` (`HH:MM`), inserts at `position` (shifting subsequent stops inside transaction).
  - `PATCH /api/v1/stops/:id` → updates `start_time`, `duration_min`, `travel_mode_to_next`, `notes` (using tri-state/Option-Option or explicit PATCH semantics so nullable fields can be cleared).
  - `DELETE /api/v1/stops/:id` → deletes stop and compacts remaining positions `0..N-1` in a transaction.
  - `PUT /api/v1/days/:id/stops/reorder` → validates exact permutation of day's stop IDs inside a transaction, then writes new `0..N-1` positions atomically.
- **Router Abstraction (`backend/src/services/router.rs`):**
  - `#[async_trait] pub trait RouterProvider: Send + Sync { async fn route_leg(&self, from: Coord, to: Coord, mode: TravelMode) -> Result<LegRoute, AppError>; async fn optimize_order(&self, waypoints: &[Coord], round_trip: bool, mode: TravelMode) -> Result<OptimizeResult, AppError>; }`
  - `ValhallaRouter`:
    - Maps `walk`→`pedestrian`, `bike`→`bicycle`, `drive`→`auto`.
    - Decodes Valhalla polyline6 geometry into GeoJSON `LineString` (`[lng, lat]` pairs).
    - Uses `/optimized_route` for TSP optimization (handles fixed start/end when anchored in RFC-0004).
  - `OsrmRouter`:
    - Fallback for `walk` (`foot`), `bike` (`bike`), `drive` (`car`) using `/route/v1/{profile}/{lng1},{lat1};{lng2},{lat2}?overview=full&geometries=geojson`.
  - `estimate_leg(from, to, mode)`: Haversine distance × realistic urban detour/speed factors (`walk`: 4.8 km/h × 1.3, `bike`: 15 km/h × 1.25, `drive`: 30 km/h × 1.3, `transit`: 20 km/h × 1.3 + 5 min overhead), returning straight GeoJSON `LineString` with `provider = "estimate"`, `is_estimate = true`.
  - `CachedFallbackRouter`:
    - Cache key: `format!("v1|{:.5},{:.5}->{:.5},{:.5}|{}", from.lat, from.lng, to.lat, to.lng, mode)`.
    - For `transit`: skips upstream and returns `estimate_leg` directly (cached or computed).
    - For `walk`/`bike`/`drive`: checks `route_cache` → tries Valhalla → falls back to OSRM → falls back to `estimate_leg`. Only caches real `valhalla`/`osrm` results permanently (30-day TTL); does **not** permanently cache outage estimates so recovery is immediate.
- **Routing Endpoints (`backend/src/routes/days.rs`):**
  - `GET /api/v1/days/:id/route?include_hotel_anchors=false` → resolves legs sequentially across ordered stops (plus optional anchor hook for RFC-0004), returning totals, per-leg geometry, `provider`, `is_estimate`, and `external_maps_url`.
  - `POST /api/v1/days/:id/optimize?apply=false&include_hotel_anchors=false` → compares current order total vs Valhalla `/optimized_route` order total; short-circuits cleanly if `< 4` stops (when unanchored, since Valhalla fixes start/end and requires ≥ 4 locations; `< 3` stops when hotel-anchored round trip in RFC-0004). When `apply=true`, reorders `day_stops` atomically inside a transaction (guarding concurrent edits with `409 STOPS_CHANGED`).

### Frontend Components & State
- Pure helpers: `utils/geo.ts` (`haversineMeters`, `formatDistance`, `formatDuration`, `buildGoogleMapsDirectionsUrl`, `buildAppleMapsUrl`).
- `components/DayPlannerPanel.tsx`: Day pills, editable day title/mode/notes, `@dnd-kit` sortable timeline (`StopCard`), `LegConnector` between consecutive stops with mode override dropdown & transit Google Maps link, `+ Pull from Shortlist` button, `Optimize Day Order` button.
- `components/PullShortlistModal.tsx`: Filters unscheduled places, sorts by Haversine distance from existing day stops (centroid or last stop), 1-click adds to active day.
- `components/OptimizePreviewModal.tsx`: Side-by-side comparison of current vs. proposed stop order with delta distance/duration, `Apply` / `Cancel`.
- `components/TripMap.tsx` enhancements:
  - Map filter segmented control: `All Places` | `Selected Day` | `Day + Nearby Unscheduled`.
  - GeoJSON `LineString` layer styled by travel mode (solid/dotted teal walk, green bike, blue drive, dashed amber transit/estimate).
  - Numbered marker badges (`1`, `2`, `3`, …) for the selected day; faded interactive markers for unscheduled shortlist in `Day + Nearby Unscheduled` mode with quick `Add to Day` popover button.

### Error Handling & Edge Cases
- Foreign-trip `place_id` rejected (`400`); duplicate place on same day rejected (`409`).
- Reorder mismatch rolls back transaction (`400`) and UI reverts optimistic order with toast.
- Valhalla down → seamless OSRM fallback (`provider: "osrm"`); both down → straight-line estimate (`is_estimate: true`) so UI stays functional.
- Polyline6 decoding validated against known test vectors.

## Alternatives Considered & Trade-offs

| Option | Pros | Cons | Decision |
| --- | --- | --- | --- |
| Browser calls Valhalla/OSRM directly | Lower backend code | No shared cache, CORS/rate-limit issues, leaks fallback logic to UI | Rejected |
| Backend `RouterProvider` + `route_cache` | Fast repeat views, graceful Valhalla → OSRM → estimate chain | Needs polyline6 decoder in Rust | **Chosen** |
| Cache outage estimates in SQLite | Fewer retries during outage | Masks recovery for weeks | Rejected (cache only `valhalla`/`osrm`) |
| Auto-apply Optimize without preview | One less click | Surprising UX that can break timed reservations | Rejected (preview default, `apply=true` explicit) |

## TDD Test Plan (Write First)

### Unit Tests
- Backend: `validate_time_hhmm`, `validate_reorder_ids`, polyline6 decoder (known coordinates), route cache key rounding (5 decimals), `estimate_leg` math per mode, `external_maps_url` encoding, Valhalla/OSRM JSON payload builders & parsers.
- Frontend: `utils/geo.test.ts` (Haversine distance, formatting, Google/Apple Maps URLs with Unicode names).

### Component Tests
- Backend (ephemeral migrated SQLite): `day_service` add/insert-at-position/update/clear-nullable/delete-compacts-positions/reorder-atomic/duplicate-409/cross-trip-400; `CachedFallbackRouter` hit vs miss vs Valhalla→OSRM fallback vs double-failure estimate (verifies estimate not persisted in `route_cache`).
- Frontend (RTL + mocked MapLibre): `DayPlannerPanel.test.tsx` (day switch, travel mode change, leg connector override, transit link, remove returns place to unscheduled), `PullShortlistModal.test.tsx` (proximity sort & add), `OptimizePreviewModal.test.tsx` (delta display & apply/cancel).

### Integration Tests
- Backend (`backend/tests/days_and_routing.rs`): Full flow (`create trip → create places → schedule onto day → reorder → remove stop without deleting place`); `GET /days/:id/route` with `wiremock` Valhalla, OSRM fallback, cache hit assertion (upstream hit count == 1), and `transit` bypass; `POST /days/:id/optimize` preview (`apply=false`) vs persist (`apply=true`).
- Frontend: `DayPlanning.integration.test.tsx` verifying adding a place from Shortlists immediately updates both the Shortlist badge (`Day X`) and Day Planner timeline, and removing it flips the badge back to `Unscheduled`.

## Ticket Breakdown

| Ticket | GitHub Issue | Area | Priority | Est. LOC | Summary |
| --- | --- | --- | --- | --- | --- |
| T11 | [#11](https://github.com/Vlad2000Andrei/trip-planner/issues/11) | Backend / DB | P0 | ~480 | Days & Day Stops models, validation & transactional service (incl. atomic reorder) |
| T28 | [#28](https://github.com/Vlad2000Andrei/trip-planner/issues/28) | Backend | P0 | ~420 | Days & Day Stops REST endpoints (`/days`, `/stops`, `/reorder`) & HTTP integration tests |
| T12 | [#12](https://github.com/Vlad2000Andrei/trip-planner/issues/12) | Backend | P0 | ~520 | `RouterProvider` trait, polyline6 decoder, Valhalla/OSRM clients & leg estimator |
| T29 | [#29](https://github.com/Vlad2000Andrei/trip-planner/issues/29) | Backend | P0 | ~460 | SQLite `route_cache` fallback orchestrator & `GET /api/v1/days/:id/route` |
| T13 | [#13](https://github.com/Vlad2000Andrei/trip-planner/issues/13) | Backend | P1 | ~500 | Valhalla TSP day-order optimization endpoint (`/days/:id/optimize`) |
| T14 | [#14](https://github.com/Vlad2000Andrei/trip-planner/issues/14) | Frontend | P0 | ~560 | Day Planner panel, day tabs & `@dnd-kit` sortable stop timeline |
| T30 | [#30](https://github.com/Vlad2000Andrei/trip-planner/issues/30) | Frontend | P0 | ~520 | Geo utilities, proximity Pull from Shortlist modal & travel leg connectors |
| T15 | [#15](https://github.com/Vlad2000Andrei/trip-planner/issues/15) | Frontend | P0 | ~460 | Day route polylines, numbered pins & `Day + Nearby Unscheduled` map filter modes |
| T31 | [#31](https://github.com/Vlad2000Andrei/trip-planner/issues/31) | Frontend | P1 | ~360 | Optimize Day Order preview/apply modal & route refresh flow |
