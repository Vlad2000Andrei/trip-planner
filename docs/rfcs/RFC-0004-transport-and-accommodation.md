# RFC-0004 — Transport, Accommodation & Logistics Integration

| Field | Value |
| --- | --- |
| **ID** | `RFC-0004` |
| **Status** | `Accepted` |
| **Target Milestone** | Milestone 4 |
| **Implements FRs** | [`FR-04`](../requirements/FR-04-transport-and-accommodation.md) |
| **GitHub Milestone** | Milestone 4: Transport, Accommodation & Mobile Companion |

## Context & Goals

Milestone 4 connects trip logistics (stays and inter-city transport) directly into the daily timeline, routing engine, and map canvas—ensuring every day automatically shows where you sleep, any check-in/check-out transitions, and flights/trains arriving or departing that date.

## Detailed Technical Design

### Data Model / Migrations
Uses `accommodations` and `transports` from `0001_initial_schema.sql` — **no new migration required**.

### Backend Modules & API Contracts
- **Accommodations (`backend/src/models/accommodation.rs`, `backend/src/routes/accommodations.rs`, `backend/src/services/accommodation_service.rs`):**
  - Endpoints: `GET /api/v1/trips/:id/accommodations`, `POST /api/v1/trips/:id/accommodations`, `PATCH /api/v1/accommodations/:id`, `DELETE /api/v1/accommodations/:id`.
  - Pure linking helper `link_accommodations_to_day(day_date, stays) -> (staying, check_outs)` where:
    - `staying`: `check_in_date <= day_date && day_date < check_out_date` (annotated with `is_check_in: check_in_date == day_date`).
    - `check_outs`: `day_date == check_out_date`.
- **Transports (`backend/src/models/transport.rs`, `backend/src/routes/transports.rs`, `backend/src/services/transport_service.rs`):**
  - Endpoints: `GET /api/v1/trips/:id/transports`, `POST /api/v1/trips/:id/transports`, `PATCH /api/v1/transports/:id`, `DELETE /api/v1/transports/:id`.
  - Pure linking helper `link_transports_to_day(day_date, transports) -> Vec<DayTransportLink>` matching `departure_date == day_date || arrival_date == day_date`, annotated with `day_role` (`departure`, `arrival`, `same_day`).
- **Day Hydration & Route Anchoring Updates:**
  - `GET /api/v1/trips/:id/days` populates `staying_accommodations`, `check_out_accommodations`, and `transports`.
  - `GET /api/v1/days/:id/route?include_hotel_anchors=true` and `POST /api/v1/days/:id/optimize?include_hotel_anchors=true` pick the first `staying_accommodations` row with non-null `lat`/`lng` (deterministic order: `check_in_date`, `name`) and wrap stops as `[hotel, ...stops, hotel]`, labeling outer legs `kind: "hotel_start"` / `"hotel_end"` and interior legs `kind: "stop"`.

### Frontend Components & State
- `components/CopyButton.tsx`: Reusable 1-click clipboard button (`navigator.clipboard.writeText` with graceful fallback feedback toast/checkmark).
- `components/LogisticsPanel.tsx`: Separate chronological **Accommodations** and **Transports** sections with Add/Edit/Delete buttons, `CopyButton` for booking refs/PNRs, external link opener, and `Focus on Map`.
- `components/AccommodationFormModal.tsx`: Photon address search (trip-biased), check-in/out dates & times, booking ref, URL, notes.
- `components/TransportFormModal.tsx`: Mode selector (`flight`/`train`/`bus`/`ferry`/`car`/`taxi`/`other`), Photon autocomplete for **departure** and **arrival** hubs, carrier, reference number, PNR/booking ref, dates/times, notes.
- `components/DayPlannerPanel.tsx`: Renders top **Accommodation Banner** (stay name, check-in/out badge, `Anchor route to stay` toggle wired to `include_hotel_anchors`) and compact **Transport Cards** for the day.
- `components/TripMap.tsx`:
  - Distinct bed/anchor marker for accommodations (shown in `All Places` and `Selected Day` when staying/checking out).
  - Origin/destination hub markers + dashed great-circle GeoJSON arc helper `buildArcLineString(from, to, segments=24)` for transports (visible in `All Places` and for the selected day's transports in `Selected Day`).

### Error Handling & Edge Cases
- Paired coordinates enforced on stays (`lat`/`lng`) and both ends of transports (`departure_lat`/`lng`, `arrival_lat`/`lng`).
- Partial `PATCH` validates `check_out_date >= check_in_date` and `arrival_date >= departure_date` against persisted values.
- Ungeocoded stays/transports display in Logistics and Day banners without attempting map rendering or anchoring.
- Deleting a stay/transport removes dynamic day links immediately without touching `days` or `day_stops`.

## Alternatives Considered & Trade-offs

| Option | Pros | Cons | Decision |
| --- | --- | --- | --- |
| Explicit join table `day_accommodations` | Supports manual overrides | Goes stale whenever stay dates change | Rejected |
| Dynamic date-range matching | Always consistent when dates shift; zero extra table | Simple date comparison per day in Rust | **Chosen** |
| Curved great-circle arc in pure TS | Looks crisp on MapLibre for flights/trains | ~20 lines of pure math | **Chosen** |

## TDD Test Plan (Write First)

### Unit Tests
- Backend: `link_accommodations_to_day` (check-in night, middle night, check-out day, same-day stay, overlapping stays), `link_transports_to_day` (`departure`, `arrival`, `same_day`), date/coord/URL validation helpers.
- Frontend: `buildArcLineString` (endpoint fidelity, midpoint curvature, segment count), `CopyButton` helper logic.

### Component Tests
- Backend (ephemeral migrated SQLite): Accommodations & Transports CRUD, partial `PATCH` date cross-validation, cascade delete on trip delete, day hydration accuracy.
- Frontend (RTL + mocked MapLibre): `LogisticsPanel.test.tsx`, `AccommodationFormModal.test.tsx`, `TransportFormModal.test.tsx`, `CopyButton.test.tsx`, `DayPlannerPanel.test.tsx` hotel banner & anchor toggle.

### Integration Tests
- Backend (`backend/tests/logistics_and_anchors.rs`): Full CRUD + `GET /trips/:id/days` dynamic linking + `GET /days/:id/route?include_hotel_anchors=true` (verifying `hotel_start`/`hotel_end` legs with `wiremock` and graceful no-op when hotel lacks coords) + anchored `POST /days/:id/optimize`.
- Frontend: `LogisticsFlow.integration.test.tsx` verifying adding a hotel and train updates both Logistics tab and the matching Day Planner banner/card.

## Ticket Breakdown

| Ticket | GitHub Issue | Area | Priority | Est. LOC | Summary |
| --- | --- | --- | --- | --- | --- |
| T16 | [#16](https://github.com/Vlad2000Andrei/trip-planner/issues/16) | Backend / DB | P0 | ~480 | Accommodations CRUD API & dynamic staying/check-out day linking |
| T32 | [#32](https://github.com/Vlad2000Andrei/trip-planner/issues/32) | Backend | P0 | ~380 | Hotel start/end route anchoring on `/days/:id/route` & `/days/:id/optimize` |
| T17 | [#17](https://github.com/Vlad2000Andrei/trip-planner/issues/17) | Backend / DB | P0 | ~600 | Transports CRUD API & automatic departure/arrival day linking |
| T18 | [#18](https://github.com/Vlad2000Andrei/trip-planner/issues/18) | Frontend | P0 | ~480 | `CopyButton`, Logistics API client & Accommodations tab/modal |
| T33 | [#33](https://github.com/Vlad2000Andrei/trip-planner/issues/33) | Frontend | P0 | ~480 | Transports section & dual-hub Photon modal on Logistics tab |
| T19 | [#19](https://github.com/Vlad2000Andrei/trip-planner/issues/19) | Frontend | P0 | ~620 | Hotel anchors & transport cards in Day Planner + stay pins/transport arcs on map |
