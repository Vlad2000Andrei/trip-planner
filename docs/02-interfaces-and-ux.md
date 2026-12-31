# 02 — Interfaces & UX Design

This document defines the planned user interfaces, navigation flows, and map interactions across desktop and mobile.

---

## View 1 — Trips Home

The entry point lists all trips cleanly without cluttering the screen with planning tools before a trip is selected.

- **Grouped Sections:**
  - **Upcoming** (active or future `start_date`)
  - **Draft** (missing dates or explicitly unscheduled)
  - **Past** (`end_date` in the past)
- **Trip Cards:** Title, destination/date range, day count, counts of shortlisted spots and bookings, and a single click to open the Trip Workspace.
- **Create/Edit Trip Modal:** Title, optional description, date range, and a debounced destination search input (powered by Photon geocoding) that automatically sets the trip's `center_lat` / `center_lng` so future place searches and the initial map viewport are immediately centered on the destination. Shrinking dates over days that already have scheduled stops prompts a `409 DAY_HAS_STOPS` confirmation listing affected dates before retrying with `force=true`.

---

## View 2 — Map-First Trip Workspace (Desktop)

Desktop planning uses a **persistent split-screen layout**: a focused planner panel on the left (~40% width) and an interactive MapLibre map always visible on the right (~60% width).

```text
+------------------------------------------------------------------------------+
|  Trips <  |  Kyoto Autumn 2026  (Oct 12 - Oct 18)        [+ Add Place] [...] |
+------------------------------------+-----------------------------------------+
| [ Day Planner ] [ Shortlists ] [ Logistics ]   |  Map Filter:                |
|------------------------------------|  [All] [Day] [Day + Nearby]             |
| Day 1 | Day 2 | Day 3 | Day 4 ...  |                                         |
|------------------------------------|            (Interactive                 |
| Stay: Hotel Kanra Kyoto (Night 2)  |             MapLibre GL                 |
| Transport: Shinkansen Arr 10:15    |             Vector Map)                 |
|------------------------------------|                                         |
| 1. Nishiki Market      11:00  90m  |   [H]---walk---(1)---walk---(2)         |
|    | walk: 11 min - 850 m     [v]  |                  \                      |
| 2. Weekenders Coffee   flex   30m  |               (faded pin: bar nearby)   |
|    | walk: 14 min - 1.1 km    [v]  |                                         |
| 3. Kiyomizu-dera       15:00  90m  |                                         |
|------------------------------------|                                         |
| [+ Pull from Shortlist] [Optimize] |   [Click map to drop pin]  [+ / - / ⌖]  |
+------------------------------------+-----------------------------------------+
```

### Persistent Map Behaviors (Right Pane)

- **Color- and Icon-Coded Pins by Category:**
  - **Accommodation** (anchor/bed icon — distinct color)
  - **Transport Hubs** (plane/train/bus/ferry icon — connected by subtle dashed origin-to-destination arcs)
  - **Food** (utensils icon)
  - **Coffee** (cup icon)
  - **Drinks** (glass icon)
  - **Things to Do / Activity** (compass/star icon)
  - **Numbered Badges** on stops scheduled for the currently selected day (`1`, `2`, `3`, …)
- **Two-Way Selection Sync:**
  - Hovering or clicking a stop/place card in the left panel highlights and pans to its pin on the map.
  - Clicking a pin on the map opens a compact popover with quick actions (*Add to Current Day*, *Move to Top/Bottom*, *Focus in List*, *Open in Maps*).
- **Map Filter Modes:**
  - **All Places:** Displays every trip pin (stays, hubs, shortlists, scheduled stops).
  - **Selected Day:** Displays only the selected day's accommodation anchor, day transports, numbered stops, and route polylines.
  - **Selected Day + Nearby Unscheduled Shortlist:** Highlights the active day's route while rendering unscheduled shortlist items nearby at reduced opacity so gaps between stops can be filled visually.
- **Route Polylines:** Drawn sequentially between stops of the selected day (optionally anchored to start/end at that night's accommodation), styled differently by travel mode (`walk`, `bike`, `drive`, `transit` fallback).
- **Click-to-Drop-Pin Mode:** Clicking directly on the map lets the user drop a custom pin (e.g., scenic viewpoint, hidden alley bar, or Airbnb entrance) and save it immediately as a shortlist item, stop, or accommodation.

### Left Tab A — Day Planner (Itinerary)

- **Horizontal Day Selector:** Auto-generated pills (`Day 1 · Mon Oct 12`, `Day 2 · Tue Oct 13`, …) synced from trip dates.
- **Per-Day Header:** Optional day title, notes, and default travel mode selector (`walk` / `bike` / `drive` / `transit`).
- **Auto-Linked Anchors at Top of Day:**
  - **Accommodation Banner:** Automatically shows where you are staying that night (and flags check-in/check-out day). Toggle to include/exclude the stay as start/end route anchor.
  - **Transport Cards:** Automatically lists any flights, trains, buses, or ferries departing or arriving on that date, with times and booking reference.
- **Drag-and-Drop Ordered Timeline (`@dnd-kit`):**
  - Supports both **fixed-time** stops (e.g., `15:00` reservation) and **flexible** stops (ordered without a rigid clock time).
  - Each stop card shows category badge, name, optional time/duration override, notes snippet, and quick actions (*Edit*, *Remove from Day* → returns to shortlist as `Unscheduled`).
- **Travel Connectors Between Stops:**
  - Rendered between consecutive cards (e.g., `Walk · 11 min · 850 m`), sourced from the cached Valhalla/OSRM backend route.
  - Per-leg travel mode switcher to override the day default for a single leg (e.g., walk all day except take a taxi to dinner).
  - Transit legs display an estimate plus a 1-tap **"Transit in Google Maps"** link.
- **Quick Planning Actions:**
  - **+ Pull from Shortlist:** Opens a compact picker of unscheduled places, optionally sorted by straight-line proximity to the day's existing stops.
  - **Optimize Day Order:** Calls the backend optimization endpoint, shows the proposed stop order and saved time/distance, and lets the user **Apply** or **Cancel**.

### Left Tab B — Shortlists (Saved Places)

- **Category Tabs/Chips:** `All`, `Food`, `Coffee`, `Drinks`, `Things to Do` (`activity`), `Other`.
- **Filters:** Priority (`Must-Do`, `Idea`, `Backup`), status (`Shortlist`, `Visited`, `Skipped`), and schedule state (`Unscheduled` vs `Scheduled`).
- **Place Cards:**
  - Name, category icon, priority chip, neighborhood/tags, quick notes, external URL link, and estimated duration.
  - Schedule status badge (`Unscheduled` or `Day 3`) reflecting the live `day_stops` relationship.
  - 1-click **"Add to Day X"**, **"Focus on Map"**, and **Edit / Delete**.
- **Fast Entry Bar:** Location-biased Photon autocomplete search box plus a shortcut for dropping a pin on the map or entering manual details.

### Left Tab C — Logistics (Transport & Accommodation)

- **Accommodations Section:** Chronological list of stays with check-in/out dates & times, address, 1-click copyable booking reference, check-in notes, link, and map-focus button.
- **Transports Section:** Chronological list of flights/trains/buses/ferries/car rentals with mode icon, carrier + reference number, departure → arrival locations & times, 1-click copyable PNR/booking code, notes, and map-focus button (highlights both hubs and the connecting arc).

---

## View 3 — Mobile Companion ("On the Trip")

On narrow viewports (phones over Tailscale HTTPS), the desktop split screen collapses into a thumb-friendly layout with a **4-tab bottom navigation bar** and installable PWA manifest.

| Tab | Purpose |
| --- | --- |
| **Today** | Defaults to today's trip day (if inside trip dates) or Day 1. Clean vertical timeline of accommodation, transport, stops, travel connectors, and 1-tap **"Open in Maps"** buttons. |
| **Map** | Full-screen MapLibre map with a floating **"Near Me"** button (uses browser GPS over Tailscale HTTPS) and quick category toggles (`Food`, `Coffee`, `Drinks`, `Things to Do`) to spot saved places within walking distance. |
| **Shortlists** | Fast searchable/filterable list of saved places, showing distance from current location when GPS permission is granted. |
| **Bookings** | Focused lookup of confirmation codes, addresses, check-in/out times, and transport reference numbers with 1-click copy buttons. |
