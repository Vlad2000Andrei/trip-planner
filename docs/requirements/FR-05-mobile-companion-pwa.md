# FR-05 — Mobile "On the Trip" Companion & PWA

| Field | Value |
| --- | --- |
| **ID** | `FR-05` |
| **Status** | `Accepted` |
| **Target Milestone** | Milestone 4 |
| **Linked RFC** | [`RFC-0005`](../rfcs/RFC-0005-mobile-companion-pwa.md) |

## Goal & User Value

Make Trip Planner genuinely useful while walking around a foreign city on a phone over Tailscale HTTPS. Collapse the desktop split screen into a thumb-friendly 4-tab companion with a focused `Today` timeline, live GPS `Near Me` radar for saved Food/Coffee/Drinks spots, 1-tap handoff to Google/Apple Maps, instant booking-ref lookup, and home-screen installability as a PWA.

## User Stories

- As a traveler on my phone, I want the app to open right to **Today's** stops, hotel, and transport confirmations without pinching or scrolling a desktop split pane.
- As a traveler looking for coffee or dinner nearby, I want a **Near Me** map toggle using my phone's GPS to see my saved shortlist spots sorted by distance from where I'm standing.
- As a traveler, I want 1-tap links to open any stop or transit leg directly in Google Maps or Apple Maps for turn-by-turn navigation.
- As a traveler, I want to install the app to my phone's home screen over Tailscale HTTPS so it feels like a native companion app.

## Functional Requirements

- **`FR-05.1` — Responsive Mobile Shell (`< 768px`):**
  - On viewports `< 768px`, replace the desktop split-screen pane with a single-column viewport and a fixed 4-tab bottom navigation bar: **Today**, **Map**, **Shortlists**, and **Bookings**.
  - Desktop viewports (`>= 768px`) retain the split-screen workspace unchanged.
  - Respect mobile safe-area insets (`env(safe-area-inset-bottom)`).
- **`FR-05.2` — `Today` Tab:**
  - Automatically selects the trip day matching the device's local calendar date (`YYYY-MM-DD`). If today is outside the trip range (or a draft), defaults cleanly to Day 1 (or a date picker strip to browse other days).
  - Displays compact accommodation header (address + 1-tap copy + `Open in Maps`), any transports arriving/departing today, ordered stops with times/notes, travel connectors, and 1-tap navigation links.
- **`FR-05.3` — External Map & Transit Deep-Links:**
  - Utility helper generates safe, properly encoded external URLs for:
    - Single destination navigation (Google Maps & Apple Maps).
    - Point-to-point directions between consecutive stops, preserving travel mode (`walking`, `bicycling`, `driving`, `transit`).
  - Available across `Today`, `Map` pin popovers, `Shortlists`, and desktop Day Planner transit legs.
- **`FR-05.4` — GPS `Near Me` Radar & Distance Sorting:**
  - Uses browser `navigator.geolocation.getCurrentPosition` (works on Tailscale HTTPS) only after explicit user tap (`Near Me` button) — never prompts silently on initial page load.
  - On the mobile **Map** tab, draws the user's live position marker, fits nearby pins, and filters/highlights saved `Food`, `Coffee`, `Drinks`, and `Things to Do` places with category toggle pills.
  - On the mobile **Shortlists** tab, computes live Haversine distance (meters / km) from the user's position and allows toggling `Sort by Distance`.
  - Gracefully handles denied permissions, insecure contexts, timeouts, or unsupported browsers with a clear inline message and zero crashes.
- **`FR-05.5` — Mobile `Bookings` Tab:**
  - Focused quick-reference list of all Accommodations and Transports for the active trip, highlighting booking references/PNRs, check-in/out times, addresses, and terminals with 1-click copy buttons and `Open in Maps` links.
- **`FR-05.6` — Installable PWA Manifest & Icons:**
  - Provide a valid `manifest.webmanifest` (`name`, `short_name`, `start_url`, `display: "standalone"`, `theme_color`, `background_color`, and icon set `192x192` + `512x512` PNG/SVG) linked from `index.html`, plus mobile viewport/apple-touch-icon meta tags.
  - Ensure Rust backend serves `manifest.webmanifest` with the proper MIME type (`application/manifest+json`).

## Validation & Edge Cases

- If GPS permission is denied or unavailable, `Near Me` displays a non-blocking banner and leaves the map/list fully usable.
- Draft trips with no days show an informative empty state in `Today` linking to `Shortlists` and `Bookings`.
- Very long booking codes or addresses wrap cleanly without horizontal overflow on `360px`-wide phones.
- External map URLs work even when place names contain spaces, accents, or non-Latin characters (e.g., Japanese/Greek).

## Non-Functional Constraints

- Touch targets on bottom nav and action buttons ≥ `44x44px`.
- Zero horizontal scroll on `360px`–`430px` mobile viewports.
- Does not require any backend API changes beyond serving static manifest/icon files cleanly.

## Non-Goals

- Full offline read-only service-worker caching of itineraries (deferred to v2 backlog).
- Push notifications for upcoming flights or reservations (v2 backlog).
- Native iOS/Android app wrapper (PWA over Tailscale HTTPS covers v1).

## Acceptance Criteria Checklist

- [ ] Viewports `< 768px` render the 4-tab mobile shell (`Today`, `Map`, `Shortlists`, `Bookings`) without horizontal overflow.
- [ ] `Today` selects the matching local date inside the trip range (otherwise Day 1) and lets users switch days.
- [ ] Google Maps and Apple Maps deep-link generators handle coordinates, names, and travel modes (`walk`/`bike`/`drive`/`transit`).
- [ ] `Near Me` requests GPS only on user interaction, displays the user location on MapLibre, sorts Shortlists by distance, and handles permission denial gracefully.
- [ ] `Bookings` provides fast lookup and 1-click copy for all confirmation codes.
- [ ] `manifest.webmanifest` and app icons load cleanly with valid MIME type and pass basic installability checks.
