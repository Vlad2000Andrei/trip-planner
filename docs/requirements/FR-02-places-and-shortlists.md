# FR-02 — Geocoding, Places & Categorized Shortlists

| Field | Value |
| --- | --- |
| **ID** | `FR-02` |
| **Status** | `Accepted` |
| **Target Milestone** | Milestone 2 |
| **Linked RFC** | [`RFC-0002`](../rfcs/RFC-0002-trips-geocoding-and-shortlists.md) |

## Goal & User Value

Make collecting restaurants, coffee shops, bars, and things to do effortless before deciding which day they belong to. Provide fast, free, trip-biased place search and click-on-map pinning, and guarantee a single source of truth so shortlist items link directly into days without duplication.

## User Stories

- As a planner, I want to search for a place by name or address biased toward my trip destination so that results match the right city immediately.
- As a planner, I want to save places into **Food**, **Coffee**, **Drinks**, and **Things to Do** shortlists with priority, tags, links, neighborhood, and notes so that I never lose recommendations.
- As a planner, I want to drop a pin directly on the map for hidden viewpoints, alleys, or unmarked spots that search misses.
- As a planner, I want every shortlist card to clearly show whether it is `Unscheduled` or already scheduled on `Day N` so that I never double-book or duplicate a place.

## Functional Requirements

- **`FR-02.1` — Proxied & Cached Place Search (`GET /api/v1/geo/search`):**
  - Query parameters: `q` (required, trimmed length ≥ 2), optional `lat` & `lng` (location bias, paired), optional `limit` (default `8`, clamped `1..20`).
  - Backed by a `Geocoder` trait whose default implementation queries **Photon** (`PHOTON_BASE_URL`).
  - Normalizes upstream GeoJSON features into `{ name, address, neighborhood, lat, lng, osm_type, osm_id, category_hint }`.
  - Caches responses in SQLite `geocode_cache` keyed by normalized lowercase query + rounded bias coordinates (3 decimal places ≈ 110 m) + limit, with configurable TTL (default 30 days). Cache hits bypass outbound HTTP.
  - Upstream timeouts/failures return `502 Bad Gateway` with the unified error envelope (never panic or leak raw upstream bodies).
- **`FR-02.2` — Places / Shortlists CRUD API:**
  - `GET /api/v1/trips/:id/places` with optional filters: `category` (`food|coffee|drinks|activity|other`), `priority` (`must_do|idea|backup`), `status` (`shortlist|visited|skipped`), `unscheduled` (`true|false`), and `q` (case-insensitive substring match against `name`, `neighborhood`, `address`, `notes`, `tags`).
  - `POST /api/v1/trips/:id/places` creates a place belonging to an existing trip (`404` if trip missing).
  - `PATCH /api/v1/places/:id` supports partial updates.
  - `DELETE /api/v1/places/:id` deletes the place and cascades any linked `day_stops`.
  - Validation: non-empty `name` (1–200 chars), valid enum values, `lat ∈ [-90, 90]`, `lng ∈ [-180, 180]`, `estimated_duration_min > 0` when set, `tags` normalized (trimmed, deduplicated, stored as JSON array).
- **`FR-02.3` — Single-Source-of-Truth Schedule Projection:**
  - Every place response includes computed `scheduled_days: [{ day_id, date, day_number, stop_id }]` derived live from `day_stops` joined to `days`, sorted by date.
  - Unscheduling a stop never deletes or mutates the place record; `scheduled_days` simply updates to exclude that stop.
- **`FR-02.4` — Desktop Split-Screen Trip Workspace (~40% Left Panel / ~60% Right Map):**
  - Top header with `Trips <` back navigation, trip title & date range, quick `+ Add Place` button, and trip edit trigger.
  - Left pane provides tabs for **Day Planner**, **Shortlists**, and **Logistics** (placeholders cleanly labeled until their respective milestones land).
  - Right pane renders a persistent MapLibre GL JS canvas centered on the trip's `center_lat`/`center_lng` (or fitted bounds of existing places).
  - Distinct color/icon pins for `food`, `coffee`, `drinks`, `activity`, and `other`.
  - Two-way selection sync: hovering/clicking a place card highlights/pans to its map pin; clicking a map pin opens a compact popover with details, `Focus in List`, `Edit`, and `Add to Day` action hook (enabled in `FR-03`).
  - **Click-to-drop-pin mode:** Toggleable map mode where clicking anywhere on the map opens the Add Place form pre-populated with clicked `lat`/`lng`.
- **`FR-02.5` — Shortlists Panel UI:**
  - Category filter chips: `All`, `Food`, `Coffee`, `Drinks`, `Things to Do`, `Other`.
  - Secondary filters: Priority, Status, `Unscheduled only`, and keyword search box.
  - Place cards display category icon, name, priority chip, neighborhood/tags, notes preview, external URL link, estimated duration, live schedule badge (`Unscheduled` or `Day N`), `Focus on Map`, `Edit`, and `Delete`.
  - Fast Add bar integrates debounced Photon search (`300 ms`) with trip-center bias, plus `Drop pin on map` and manual entry options.

## Validation & Edge Cases

- `GET /api/v1/geo/search?q=a` (shorter than 2 chars) returns `400 VALIDATION_ERROR`.
- Photon returning empty features caches the empty result (or short-TTL) and returns `[]` with HTTP `200`.
- Only one of `lat`/`lng` supplied on `/geo/search` returns `400 VALIDATION_ERROR`.
- Invalid category/priority/status returns `400 VALIDATION_ERROR` (and is also enforced by SQLite `CHECK` constraints).
- Submitting empty/invalid URL returns `400 VALIDATION_ERROR` (only `http://` or `https://` allowed).
- Malformed/missing coordinates when creating a place returns `400 VALIDATION_ERROR`.

## Non-Functional Constraints

- Search input debounced (`300 ms`) on the frontend; cache hits on backend return in `< 10 ms`.
- MapLibre pins remain responsive with 200+ saved places on a single trip.

## Non-Goals

- Google Maps share URL parsing/import (v2 backlog).
- Opening-hours scraping or warnings (v2 backlog).
- Scheduling/reordering stops on a day (covered in `FR-03`).

## Acceptance Criteria Checklist

- [ ] `GET /api/v1/geo/search` returns normalized Photon results biased toward trip coordinates and serves repeat queries from `geocode_cache` without hitting upstream.
- [ ] Places CRUD validates enums, coordinates, durations, tags, and URLs, and supports all filter combinations (`category`, `priority`, `status`, `unscheduled`, `q`).
- [ ] Every place API response accurately projects `scheduled_days` from `day_stops`.
- [ ] Desktop workspace shows the ~40/60 split screen with live category-colored MapLibre pins, two-way list↔map sync, and working click-to-drop-pin creation.
- [ ] Shortlists UI lets users add places via Photon search or map pin, filter by category/priority/status/unscheduled, and edit/delete items cleanly.
