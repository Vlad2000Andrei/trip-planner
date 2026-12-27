# FR-01 — Multi-Trip Management

| Field | Value |
| --- | --- |
| **ID** | `FR-01` |
| **Status** | `Accepted` |
| **Target Milestone** | Milestone 2 |
| **Linked RFC** | [`RFC-0002`](../rfcs/RFC-0002-trips-geocoding-and-shortlists.md) |

## Goal & User Value

Allow the traveler to organize multiple trips (draft ideas, upcoming adventures, and past archives) with date ranges, default map centers for location-biased place search, and automatic day-by-day scaffolding that adapts safely when trip dates shift.

## User Stories

- As a traveler, I want to create a new trip with a title and destination so that the workspace opens already centered on the right city or region.
- As a traveler, I want my trips grouped into **Upcoming**, **Draft**, and **Past** so that I can quickly jump into active plans without past trips cluttering the view.
- As a planner, I want changing a trip's date range to automatically add or adjust day tabs without wiping stops I already planned on dates that remain in the trip.
- As a planner, I want to be warned before accidentally shrinking dates in a way that would discard scheduled stops.

## Functional Requirements

- **`FR-01.1` — Trip CRUD API:** Expose `GET /api/v1/trips`, `POST /api/v1/trips`, `GET /api/v1/trips/:id`, `PATCH /api/v1/trips/:id`, and `DELETE /api/v1/trips/:id`.
  - Summary list responses include derived `status` (`upcoming`, `draft`, `past`), `day_count`, `place_count`, `accommodation_count`, and `transport_count`.
- **`FR-01.2` — Date Range & Coordinate Validation:**
  - `title` must be non-empty after trimming (1–200 chars).
  - `start_date` and `end_date` must either **both** be omitted/null (Draft trip) or **both** be valid `YYYY-MM-DD` dates with `end_date >= start_date`.
  - Maximum trip span guard: reject spans > 365 days with `400 Bad Request` to prevent accidental huge day generation.
  - `center_lat` ∈ `[-90, 90]`, `center_lng` ∈ `[-180, 180]`, and `default_zoom` ∈ `[1, 20]` when provided; `center_lat` and `center_lng` must be provided as a pair.
- **`FR-01.3` — Automatic `days` Synchronization:**
  - Creating a trip with `start_date`..`end_date` creates one `days` row per inclusive calendar date inside a single SQL transaction.
  - Updating dates adds missing `days` rows inside the new range while preserving existing `days` rows (IDs, titles, notes, `default_travel_mode`, and linked `day_stops`) for all retained dates.
  - Shifting dates away from empty days deletes those empty `days` rows cleanly.
  - Clearing dates on a trip removes empty `days` rows, or follows the conflict guard below if any day contains stops.
- **`FR-01.4` — Destructive Date-Shrink Safeguard (`409 Conflict`):**
  - If a `PATCH /api/v1/trips/:id` date change would drop one or more `days` that still have `day_stops`, reject the request with HTTP `409 Conflict` listing the affected dates/stop counts, leaving the DB unchanged.
  - Repeating the request with `?force=true` removes those dropped `days` (cascading only their `day_stops`, **never** deleting the underlying `places` shortlist records) inside a single transaction.
- **`FR-01.5` — Cascade Delete:** `DELETE /api/v1/trips/:id` deletes the trip and cascades `days`, `day_stops`, `places`, `accommodations`, and `transports`. Non-existent IDs return `404`.
- **`FR-01.6` — Trips Home UI & Create/Edit Modal:**
  - Group trip cards into **Upcoming** (`end_date >= today`), **Draft** (`start_date`/`end_date` null), and **Past** (`end_date < today`), sorted logically (upcoming soonest first, past most recent first, drafts most recently updated first).
  - Each card shows title, formatted date range (or `Draft`), day count, place count, booking count, and quick Edit/Delete actions (with delete confirmation).
  - Create/Edit modal integrates a destination search field (using `FR-02.1` geocoding) that pre-fills `center_lat`/`center_lng` automatically, while still allowing manual editing or leaving coordinates blank.
  - Empty state clearly invites creating the user's first trip.

## Validation & Edge Cases

- Partial update (`PATCH`) providing only `start_date` must validate against the persisted `end_date` (and vice versa).
- `PATCH` changing only `title` or `description` leaves `days` untouched.
- Empty/whitespace-only `title` returns `400 VALIDATION_ERROR`.
- `end_date < start_date` returns `400 VALIDATION_ERROR`.
- Unscheduled dates (`null`/`null`) yield `status = "draft"` and `day_count = 0`.
- Trip currently in progress (`start_date <= today <= end_date`) appears under **Upcoming** (active/upcoming).

## Non-Functional Constraints

- Date sync and `409` check run inside a single SQLite transaction to avoid partial updates.
- Trip list endpoint executes aggregate counts in SQL without N+1 queries.

## Non-Goals

- Trip sharing/collaboration or multi-user ownership (v1 is single-user on Tailscale).
- Trip duplication/templates or JSON/Markdown export (v2 backlog).

## Acceptance Criteria Checklist

- [ ] Creating a 5-day trip creates exactly 5 sequential `days` rows inside one transaction.
- [ ] Extending a trip preserves existing `day_id`s, notes, and scheduled stops on retained dates.
- [ ] Shrinking dates over a day with stops returns `409 Conflict` listing affected dates; `?force=true` succeeds and keeps the underlying `places` in the shortlist.
- [ ] Trips with missing dates validate cleanly as Drafts and appear in the Draft section.
- [ ] Trips Home UI displays Upcoming, Draft, and Past sections with summary counts and a working destination-search Create/Edit modal.
