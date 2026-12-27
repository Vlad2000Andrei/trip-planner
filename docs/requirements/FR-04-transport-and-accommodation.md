# FR-04 — Transport & Accommodation Logistics

| Field | Value |
| --- | --- |
| **ID** | `FR-04` |
| **Status** | `Accepted` |
| **Target Milestone** | Milestone 4 |
| **Linked RFC** | [`RFC-0004`](../rfcs/RFC-0004-transport-and-accommodation.md) |

## Goal & User Value

Centralize every hotel/Airbnb booking and flight/train/bus/ferry/car leg in one dedicated Logistics view while automatically surfacing them on the right days and on the map—so every day knows where you wake up, where you sleep, and when you have to catch a train.

## User Stories

- As a traveler, I want all confirmation codes, addresses, check-in/out times, and terminal details in one place with 1-click copy so that I'm never digging through emails.
- As a planner, I want each day in the Day Planner to automatically show my hotel for that night (plus check-in/check-out alerts) and any arriving/departing transport.
- As a planner, I want to optionally anchor a day's route to start and end at my hotel so walking/driving totals reflect the real day from door to door.
- As a traveler, I want transport hubs and subtle origin→destination arcs drawn on the map so I can visualize the overall trip journey.

## Functional Requirements

- **`FR-04.1` — Accommodations CRUD API:**
  - `GET /api/v1/trips/:id/accommodations` (ordered by `check_in_date`, `name`).
  - `POST /api/v1/trips/:id/accommodations`, `PATCH /api/v1/accommodations/:id`, `DELETE /api/v1/accommodations/:id`.
  - Validation: non-empty `name`, valid `check_in_date` & `check_out_date` (`check_out_date >= check_in_date`), optional `HH:MM` times, paired `lat`/`lng` within valid bounds, valid `http(s)` `url` if set.
- **`FR-04.2` — Accommodation ↔ Day Linking:**
  - `GET /api/v1/trips/:id/days` dynamically populates for each day:
    - `staying_accommodations`: records where `check_in_date <= day.date AND day.date < check_out_date` (also marks `is_check_in: day.date == check_in_date`).
    - `check_out_accommodations`: records where `day.date == check_out_date`.
- **`FR-04.3` — Accommodation Route & Optimize Anchoring:**
  - When `GET /api/v1/days/:id/route?include_hotel_anchors=true` is called and a staying accommodation has coordinates (`lat`/`lng`), prepend the stay as the start anchor (leg `kind = "hotel_start"`) and append it as the end anchor (leg `kind = "hotel_end"`), using the day's `default_travel_mode`.
  - On `POST /api/v1/days/:id/optimize?include_hotel_anchors=true`, keep the hotel fixed as the start/end point while optimizing the order of scheduled stops in between (round-trip/anchored TSP).
  - If no staying accommodation has coordinates, omit anchors gracefully without error.
- **`FR-04.4` — Transports CRUD API:**
  - `GET /api/v1/trips/:id/transports` (ordered by `departure_date`, `departure_time`, `title`).
  - `POST /api/v1/trips/:id/transports`, `PATCH /api/v1/transports/:id`, `DELETE /api/v1/transports/:id`.
  - Validation: valid `mode` (`flight|train|bus|ferry|car|taxi|other`), non-empty `title`, valid `departure_date`, optional `arrival_date >= departure_date`, optional `HH:MM` times, paired `departure_lat`/`departure_lng`, paired `arrival_lat`/`arrival_lng`.
- **`FR-04.5` — Transport ↔ Day Linking:**
  - `GET /api/v1/trips/:id/days` dynamically populates `transports` for each day where `departure_date == day.date OR arrival_date == day.date`, annotated with `day_role` (`departure`, `arrival`, or `same_day`).
- **`FR-04.6` — Logistics Tab, Day Integration & Map Rendering:**
  - **Logistics tab** displays separate chronological **Accommodations** and **Transports** sections with Add/Edit/Delete forms, Photon address/hub autocomplete (biasing to trip center), 1-click copyable booking refs/PNRs with visual copied feedback, and `Focus on Map` actions.
  - **Day Planner integration:** Top of each day renders an **Accommodation Banner** (with check-in/check-out badges and a toggle for `Anchor route to stay`) and compact **Transport Cards** for arrivals/departures on that date.
  - **Map rendering:** Accommodations render with a distinct anchor/bed pin icon; Transports render origin/destination hub pins connected by a subtle curved/dashed arc (straight/great-circle GeoJSON LineString) visible in `All Places` mode and for the day's transports in `Selected Day` mode.

## Validation & Edge Cases

- Same-day accommodation (`check_in_date == check_out_date`) is valid for day-use edge cases and surfaces under `check_out_accommodations`.
- Ungeocoded stays or transports (missing `lat`/`lng`) still appear in Logistics and Day Planner banners; they simply skip map pin/arc rendering and hotel route anchoring.
- Partial `PATCH` updating only `check_out_date` validates against persisted `check_in_date` (same for `transports.arrival_date` vs `departure_date`).
- Deleting a stay or transport removes its dynamic day banner/arc immediately without affecting `days` or `day_stops`.
- Overlapping stays (e.g., transit hotel + main hotel) both appear cleanly; route anchoring uses the first staying accommodation with coordinates (deterministic by `check_in_date`, `name`).

## Non-Functional Constraints

- Hotel-anchored route legs reuse the exact same `route_cache` and `Router` trait fallback pipeline from `FR-03`.
- Copy-to-clipboard works safely over HTTPS (Tailscale) with graceful fallback feedback.

## Non-Goals

- Uploading PDF boarding passes or reservation attachments (v2 backlog).
- Live flight status polling or gate notifications (v2 backlog).

## Acceptance Criteria Checklist

- [ ] Accommodations and Transports CRUD validate dates, times, enums, URLs, and paired coordinates.
- [ ] `GET /api/v1/trips/:id/days` links staying/check-in/check-out accommodations and departing/arriving transports accurately.
- [ ] `GET /api/v1/days/:id/route?include_hotel_anchors=true` includes start/end hotel legs when coordinates exist and no-ops otherwise.
- [ ] Logistics tab supports creating/editing/deleting stays and transports with Photon search and 1-click booking-ref copy.
- [ ] Day Planner shows hotel banners (with route anchor toggle) and transport cards, and the map draws distinct stay pins, hub pins, and connecting transport arcs.
