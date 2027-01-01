# FR-03 — Day-by-Day Planner, Maps & Routing

| Field | Value |
| --- | --- |
| **ID** | `FR-03` |
| **Status** | `Accepted` |
| **Target Milestone** | Milestone 3 |
| **Linked RFC** | [`RFC-0003`](../rfcs/RFC-0003-day-planner-and-routing.md) |

## Goal & User Value

Turn curated shortlists into realistic, geographically sensible daily itineraries. Let the planner pull saved spots onto a day, reorder them effortlessly with drag-and-drop, inspect real walking/cycling/driving routes and travel durations between consecutive stops, spot nearby unscheduled ideas on the map, and optimize stop order with one click.

## User Stories

- As a planner, I want to pull unscheduled shortlist items onto a specific day—sorted by proximity to what's already on that day—so that I build tight neighborhoods instead of zigzagging.
- As a planner, I want to drag and drop stops into a new order and immediately see updated routes and travel times between each pair.
- As a planner, I want both fixed-time stops (museum ticket at `15:00`) and flexible stops so that my plan reflects real reservations without forcing arbitrary clock times on every coffee break.
- As a planner, I want a **Selected Day + Nearby Unscheduled Shortlist** map mode so that I can visually fill free gaps between stops with saved spots nearby.
- As a planner, I want a one-click **Optimize Day Order** preview showing time/distance saved before applying changes.

## Functional Requirements

- **`FR-03.1` — Days & Stops CRUD API:**
  - `GET /api/v1/trips/:id/days` returns all days ordered by `date`, each containing its ordered `stops` (joined with full `place` details), plus empty arrays ready for `FR-04` accommodation/transport linking.
  - `PATCH /api/v1/days/:id` updates `title`, `notes`, and/or `default_travel_mode` (`walk|bike|drive|transit`).
  - `POST /api/v1/days/:id/stops` schedules a `place_id` (must belong to the **same trip**, else `400`/`409`) onto the day at optional `position` (defaults to end), with optional `start_time` (`HH:MM`), `duration_min`, `travel_mode_to_next`, and `notes`.
  - `PATCH /api/v1/stops/:id` updates `start_time`, `duration_min`, `travel_mode_to_next` (nullable to clear override), or `notes`.
  - `DELETE /api/v1/stops/:id` removes the stop, compacts remaining `position` values (`0..N-1`) inside a transaction, and **never** deletes the underlying `places` row.
- **`FR-03.2` — Atomic Stop Reordering:**
  - `PUT /api/v1/days/:id/stops/reorder` accepts `{ "stop_ids": [...] }`.
  - Must validate that `stop_ids` contains the exact set of stops belonging to that day (no duplicates, missing IDs, or foreign-day stop IDs → `400 VALIDATION_ERROR`).
  - Updates all `position` values (`0..N-1`) atomically inside a single SQL transaction.
- **`FR-03.3` — Routing Service & SQLite Cache (`GET /api/v1/days/:id/route`):**
  - Proxied through a `Router` trait with **Valhalla** as primary (`pedestrian`, `bicycle`, `auto`), **OSRM** as fallback for `walk`/`bike`/`drive` legs if Valhalla fails or times out, and a labeled straight-line **estimate** fallback if both fail or for `transit` legs.
  - Resolves each leg's mode as `stop.travel_mode_to_next.unwrap_or(day.default_travel_mode)`.
  - Caches every leg in SQLite `route_cache` keyed by coordinates rounded to 5 decimal places (~1 m) + travel mode. Repeat requests serve from cache without hitting upstream.
  - Returns total distance (m), total duration (s), and per-leg `{ from_stop_id, to_stop_id, mode, provider, is_estimate, distance_meters, duration_seconds, geometry_geojson, external_maps_url }` (with `external_maps_url` populated for easy transit/turn-by-turn handoff).
  - Accepts `?include_hotel_anchors=true` hook (wired fully when `FR-04` accommodations exist; safely no-ops when no stay matches).
- **`FR-03.4` — Day-Order Optimization (`POST /api/v1/days/:id/optimize`):**
  - Supports `?apply=false` (default, preview only) and `?apply=true` (atomically updates `day_stops.position` inside a transaction; rejects concurrent stop changes with `409 STOPS_CHANGED`).
  - Calls Valhalla `optimized_route` using the day's `default_travel_mode` (falls back to `walk` when mode is `transit`).
  - Returns `{ day_id, applied, unchanged, current_stop_ids, optimized_stop_ids, current_distance_meters, current_duration_seconds, optimized_distance_meters, optimized_duration_seconds, saved_distance_meters, saved_duration_seconds, stops }`.
  - If an unanchored day has `< 4` stops (since Valhalla `/optimized_route` fixes first/last locations and requires ≥ 4 locations), returns the existing order cleanly with zero savings rather than calling upstream unnecessarily.
- **`FR-03.5` — Day Planner Panel UI:**
  - Horizontal day selector pills (`Day 1 · Mon Oct 12`, …), editable day title/notes, and default travel mode picker (`Walk`, `Bike`, `Drive`, `Transit`).
  - Drag-and-drop stop timeline powered by `@dnd-kit` (supporting mouse and touch). Optimistically reorders UI and rolls back with error toast if `PUT /reorder` fails.
  - Stop cards show order number, category icon, place name, fixed `start_time` (or `Flexible`), duration (`override` or place default), notes snippet, edit controls, and `Remove from Day` (returning place to `Unscheduled` immediately in Shortlists).
  - Travel connector badges between consecutive stops (`Walk · 11 min · 850 m`) with per-leg mode selector (`Default / Walk / Bike / Drive / Transit`). Transit legs display `Est.` badge + 1-tap `Transit in Google Maps` link.
  - `+ Pull from Shortlist` modal/drawer listing unscheduled places, defaulting to proximity sort (Haversine distance to the day's last/centroid stop) when stops exist on the day.
  - `Optimize Day Order` button displays a preview modal comparing current vs. optimized order and saved time/distance, with `Apply` and `Cancel`.
- **`FR-03.6` — Smart Map Modes & Route Visualization:**
  - Segmented Map Filter bar: `All Places`, `Selected Day`, and `Selected Day + Nearby Unscheduled`.
  - `Selected Day` shows numbered stop markers (`1`, `2`, `3`, …) and GeoJSON route polylines styled distinctly by mode (`walk` dotted/solid teal, `bike` green, `drive` blue, `transit`/estimate dashed amber).
  - `Selected Day + Nearby Unscheduled` renders the active day cleanly at full opacity and overlays unscheduled shortlist places at reduced opacity (clickable to add straight to the current day).
- **`FR-03.7` — Shortlist Integration:**
  - Clicking `Add to Day X` on any shortlist card or map popover calls `POST /api/v1/days/:id/stops`, immediately updating both the Shortlist badge (`Day X`) and the Day Planner timeline.

## Validation & Edge Cases

- Scheduling a `place_id` belonging to a different trip returns `400 VALIDATION_ERROR`.
- Allowing the same place twice on a day is prevented? **Rule:** Permit scheduling a place on different days if desired, and guard against accidental duplicate insertion on the **same** day with `409 Conflict` (`PLACE_ALREADY_SCHEDULED`). *(Wait: users who want to revisit a favorite café on Day 1 and Day 3 can do so cleanly; accidental double-click on Day 1 is prevented.)*
- Invalid `start_time` format (not `HH:MM` 00:00–23:59) returns `400 VALIDATION_ERROR`.
- Draft trip with 0 days shows a helpful empty state in Day Planner prompting the user to add dates in Trip Settings.
- Reorder payload with missing/extra/duplicate stop IDs returns `400 VALIDATION_ERROR` and leaves DB unchanged.
- Valhalla outage transparently falls back to OSRM for non-transit legs and sets `provider = "osrm"`; total outage falls back to straight-line estimate with `is_estimate = true` so the timeline never breaks.

## Non-Functional Constraints

- Cached `/route` requests return in `< 20 ms`.
- Upstream routing calls enforce sensible timeouts (e.g., `8 s`) so the UI never hangs.
- Drag-and-drop stays responsive and accessible (keyboard-compatible sensors via `@dnd-kit`).

## Non-Goals

- Live public-transit timetable lookups (handled via estimate + Google Maps deep-link).
- Automatic time-slot scheduling around opening hours (v2 backlog).
- Multi-day drag-and-drop moving stops across tabs in a single gesture (users remove/re-add in v1).

## Acceptance Criteria Checklist

- [ ] Creating, updating, reordering, and removing day stops persist accurately and preserve underlying `places` rows.
- [ ] Reorder rejects invalid stop ID sets atomically with `400`.
- [ ] Route endpoint hits Valhalla, falls back to OSRM on error, falls back to estimate on double error or `transit`, and serves repeated queries from `route_cache`.
- [ ] Optimize endpoint supports preview (`apply=false`) and atomic persistence (`apply=true`).
- [ ] Day Planner UI supports `@dnd-kit` drag-and-drop, proximity-sorted shortlist picker, per-leg mode override, transit external link, and Optimize preview modal.
- [ ] Map displays numbered stops, mode-styled polylines, and `Selected Day + Nearby Unscheduled` overlay.
