# 01 — Vision & Requirements

## Goal & Motivation

**Trip Planner** is a personal, self-hosted, map-first web tool for planning trips and using those plans on the go. It is designed to run efficiently 24/7 on a home **Raspberry Pi 5** behind **Tailscale HTTPS** so there are no cloud subscriptions, no scattered spreadsheets/notes apps, and no fragile third-party lock-in.

The tool solves three connected problems:

1. Keeping all **logistics** (transport and accommodation) in one clear place tied directly to dates and map locations.
2. Curating categorized **shortlists** (**Food**, **Coffee**, **Drinks**, **Things to Do**) before knowing which day each spot belongs to.
3. Turning those ideas into realistic, geographically sensible **day-by-day plans** with live maps, travel times, routes, and easy reordering.

## Core Mental Models & Workflows

Every interface in the app supports one of three natural phases of a trip:

1. **Collect & Curate**  
   Save restaurants, coffee shops, bars, landmarks, and experiences into categorized shortlists with notes, links, neighborhood labels, and priority tags—without forcing them onto a specific day yet.
2. **Schedule & Route**  
   Pick a day, see where you are waking up/sleeping (accommodation) and any arrivals/departures (transport), inspect unscheduled shortlist spots nearby on the map, pull spots onto the day timeline, reorder them with drag-and-drop, and check real walking/driving/cycling routes and durations.
3. **On-the-Trip Companion**  
   Open the app on a phone over Tailscale HTTPS to view today's ordered stops, copy booking references in one tap, check which shortlisted Food/Coffee/Drinks places are **Near Me** right now, and jump straight into Google Maps or Apple Maps for turn-by-turn navigation.

---

## Functional Requirements

High-level requirement areas are summarized below. Detailed, testable behavioral specifications live in [`docs/requirements/`](requirements/):

| Spec ID | Document | Target Milestone | Linked RFC |
| --- | --- | --- | --- |
| **`FR-00`** | [FR-00: Platform & Foundation](requirements/FR-00-platform-and-foundation.md) | Milestone 1 | [RFC-0001](rfcs/RFC-0001-platform-bootstrap-and-deployment.md) |
| **`FR-01`** | [FR-01: Multi-Trip Management](requirements/FR-01-trips-management.md) | Milestone 2 | [RFC-0002](rfcs/RFC-0002-trips-geocoding-and-shortlists.md) |
| **`FR-02`** | [FR-02: Places & Shortlists](requirements/FR-02-places-and-shortlists.md) | Milestone 2 | [RFC-0002](rfcs/RFC-0002-trips-geocoding-and-shortlists.md) |
| **`FR-03`** | [FR-03: Day Planner, Maps & Routing](requirements/FR-03-day-planner-and-routing.md) | Milestone 3 | [RFC-0003](rfcs/RFC-0003-day-planner-and-routing.md) |
| **`FR-04`** | [FR-04: Transport & Accommodation](requirements/FR-04-transport-and-accommodation.md) | Milestone 4 | [RFC-0004](rfcs/RFC-0004-transport-and-accommodation.md) |
| **`FR-05`** | [FR-05: Mobile Companion & PWA](requirements/FR-05-mobile-companion-pwa.md) | Milestone 4 | [RFC-0005](rfcs/RFC-0005-mobile-companion-pwa.md) |

### FR-1 — Multi-Trip Management
- Create, edit, and delete multiple trips.
- Store `title`, `description`, `start_date`, `end_date`, `default_map_center` (`center_lat`, `center_lng`), and optional zoom/region bias for place search.
- Categorize trips in the UI as **Upcoming**, **Draft**, or **Past** (derived from dates or unset dates).
- Updating a trip's date range automatically synchronizes the trip's `days` records without wiping stops on dates that remain inside the new range.

### FR-2 — Transport Planning
- Manage all inter-city or key travel legs: `flight`, `train`, `bus`, `ferry`, `car`, `taxi`, and `other`.
- Track `title`, `carrier`, `reference_number` (e.g., flight/train number), `booking_ref` (PNR/confirmation code), `departure_location` + coordinates, `arrival_location` + coordinates, `departure_date`/`departure_time`, `arrival_date`/`arrival_time`, and `notes`.
- Geolocated departure and arrival points render as transport hub pins on the map with a subtle arc connecting origin to destination.
- Transports automatically appear on the Day Planner for their matching departure and arrival dates.

### FR-3 — Accommodation Planning
- Manage stays (hotels, Airbnbs, hostels, apartments) with `name`, `address`, coordinates (`lat`, `lng`), `check_in_date`/`check_in_time`, `check_out_date`/`check_out_time`, `booking_ref`, `url`, and `notes`.
- Render stays as distinct anchor pins on the map.
- Automatically link each stay to its staying nights (`check_in_date <= date < check_out_date`) and show check-out reminders on `check_out_date`.
- Support using the day's accommodation as the optional **start/end anchor** when computing daily routes.

### FR-4 — Categorized Shortlists (Single Source of Truth)
- Manage saved places grouped into categories:
  - `food` (Restaurants, street food, bakeries)
  - `coffee` (Cafés, roasters)
  - `drinks` (Bars, pubs, wine bars, cocktail spots)
  - `activity` (Things to Do: museums, viewpoints, tours, neighborhoods)
  - `other` (Shops, logistics, misc)
- Each place stores:
  - `priority`: `must_do`, `idea`, or `backup`
  - `status`: `shortlist`, `visited`, or `skipped`
  - Location metadata: `lat`, `lng`, `address`, optional `neighborhood`
  - Planning metadata: `url`, `estimated_duration_min`, `tags`, `notes`
- **No duplication invariant:** A shortlisted spot lives once in `places`. Scheduling it onto a day creates a `day_stops` reference to that place—the shortlist automatically displays a badge such as `Scheduled · Day 3`. Removing a stop from a day leaves the place intact and returns it to `Unscheduled`.

### FR-5 — Day-by-Day Planner, Maps & Routing
- Auto-generated day selector (`Day 1`, `Day 2`, …) synced from the trip's date range, with optional per-day title, notes, and `default_travel_mode` (`walk`, `bike`, `drive`, `transit`).
- Ordered list of stops per day with **drag-and-drop reordering**.
- Each stop supports an optional fixed `start_time` (e.g., timed museum entry or dinner reservation) as well as flexible order (no fixed time required), plus optional `duration_min` and `notes` overrides.
- Live **map + route polylines** between consecutive stops for the selected day, showing leg travel duration and distance connectors (e.g., `11 min · 850 m`) with per-leg travel mode overrides.
- **Smart map filters:**
  - *All Trip Pins*
  - *Selected Day Only*
  - *Selected Day + Nearby Unscheduled Shortlist* (highlights the active day's route while softly showing unscheduled saved spots nearby so gaps can be filled geographically)
- **Fast place entry:** Search by name/address (biased toward the trip's map center), click directly on the map to drop a pin, or paste coordinates/details manually.
- **Day-order optimization:** One-click route optimization (Valhalla optimized route / TSP) that previews a shorter stop order and lets the user apply or cancel it.
- **Public transit handling:** Since free OSM routing covers walking/cycling/driving well but not live transit timetables, transit legs show a sensible fallback estimate plus a 1-tap external deep-link to open that leg in Google Maps / Apple Maps transit view.

### FR-6 — Mobile "On the Trip" Companion
- Responsive mobile layout (installable as a **PWA** over Tailscale HTTPS).
- **Today** view showing the current day's timeline, accommodation address, transport confirmations, and 1-tap booking-ref copy.
- **Near Me** map mode using browser geolocation (enabled by valid HTTPS from Tailscale Serve) to surface unscheduled or nearby shortlisted **Food**, **Coffee**, **Drinks**, and **Things to Do** spots around the user's live position.
- 1-tap **"Open in Google Maps / Apple Maps"** links for live turn-by-turn navigation.

---

## Non-Functional Requirements

| Area | Requirement |
| --- | --- |
| **Performance & Footprint** | Compiled Rust backend targeting ~10–25 MB idle RAM and near-instant startup on Raspberry Pi 5 (`aarch64`). |
| **Deployment Simplicity** | Single multi-stage ARM64 Docker image serving both `/api/*` and compiled static frontend assets, matching the host's existing `~/apps/` + WUD + Tailscale Serve setup. |
| **Zero-Cost Geo Defaults** | Full map display, place search, and walking/cycling/driving routing work without paid API keys or credit cards. |
| **Resilience & Rate-Limit Courtesy** | Backend proxies and caches geocoding and routing responses in SQLite so repeat views are instant and public OSM/Photon/Valhalla servers are respected. |
| **Database Integrity** | SQLite in WAL mode with strict foreign keys and Flyway-style versioned, SHA-384 checksummed SQL migrations (`sqlx::migrate!`) applied automatically on startup. |
| **Backup Simplicity** | All persistent state lives inside a single mounted host directory (`~/apps/trip_planner/data`). |
| **Privacy & Access** | Hosted privately on the home Tailscale tailnet (`https://<host>.ts.net:18083`). No public internet exposure required. |

---

## Out of Scope for v1 (Future v2 Backlog)

These are intentionally deferred so v1 stays lean and focused:

- **Booking attachments:** Uploading and storing PDFs/screenshots (boarding passes, museum tickets) on the Pi.
- **Opening-hours conflict warnings:** Alerting if a scheduled stop appears closed on that weekday/hour.
- **Google Maps URL importer:** Pasting a shared Google Maps link to extract place name and coordinates.
- **Offline read-only PWA caching:** Service-worker caching of itineraries and bookings for zero-signal travel moments.
- **Data export:** Exporting trips as JSON, GeoJSON, or printable Markdown.
- **Optional paid geo provider plugins:** Plugging in Google Places, Mapbox, or live transit APIs via `.env` behind the existing backend traits.
- **Multi-user accounts & authentication:** Not needed for v1 while restricted to the private Tailscale tailnet.
