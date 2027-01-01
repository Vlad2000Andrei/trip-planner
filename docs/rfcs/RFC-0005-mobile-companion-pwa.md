# RFC-0005 — Mobile Companion Views & PWA Setup

| Field | Value |
| --- | --- |
| **ID** | `RFC-0005` |
| **Status** | `Accepted` |
| **Target Milestone** | Milestone 4 |
| **Implements FRs** | [`FR-05`](../requirements/FR-05-mobile-companion-pwa.md) |
| **GitHub Milestone** | Milestone 4: Transport, Accommodation & Mobile Companion |

## Context & Goals

Because Tailscale Serve exposes the Pi service over valid HTTPS (`:18083`), phones can install Trip Planner as a standalone PWA and access browser geolocation (`Near Me`). This RFC defines the responsive `< 768px` companion shell, external Google/Apple Maps deep-links, GPS-driven nearby discovery, quick booking-ref lookup, and Web App Manifest.

## Detailed Technical Design

### Data Model / Migrations
No database or backend API changes required (reuses `/api/v1/trips/:id/*` endpoints and static file serving).

### Backend Adjustments
- Ensure `tower_http::services::ServeDir` serves `.webmanifest` with `Content-Type: application/manifest+json` (add small header/MIME fallback check in test).

### Frontend Components & State
- Pure helpers:
  - `utils/mapsLinks.ts`: `buildGoogleMapsUrl(target, mode?, origin?)`, `buildAppleMapsUrl(target, mode?, origin?)`, and `buildMapsLinks(target, mode?, origin?)` (`walk`→`walking`/`w`, `bike`→`bicycling`/`c`, `drive`→`driving`/`d`, `transit`→`transit`/`r`), safely URI-encoding labels & Unicode text.
  - `utils/date.ts`: `getLocalTodayIso(now = new Date())`, `resolveTodayOrFirstDay(days, todayIso)` (returns matching day or Day 1).
- Hooks:
  - `hooks/useMediaQuery.ts`: Tracks `(max-width: 767px)` cleanly with matchMedia listener cleanup.
  - `hooks/useGeolocation.ts`: Manual trigger `requestLocation()` wrapping `navigator.geolocation.getCurrentPosition` (never fires on mount), exposing `{ coords, status: 'idle' | 'loading' | 'ready' | 'error', errorMessage }`.
- Components (`< 768px` inside `TripWorkspace`, stored flat under `frontend/src/components/` matching existing components):
  - `components/MobileNav.tsx`: Fixed 4-tab bottom navigation (`Today`, `Map`, `Shortlists`, `Bookings`) with `>= 44px` touch targets and `pb-[env(safe-area-inset-bottom)]`.
  - `components/MobileTodayView.tsx`: Compact day selector strip defaulting to today's trip date, hotel card (copy + Open in Maps), transport cards, ordered stop timeline with leg connectors & navigation links.
  - `components/mobile/MobileMapView.tsx`: Full-screen `TripMap` + floating `Near Me` GPS button + category filter pills (`Food`, `Coffee`, `Drinks`, `Things to Do`) + live blue-dot user location marker + graceful error banner.
  - `components/mobile/MobileBookingsView.tsx`: Scannable cards for all Accommodations and Transports with prominent `CopyButton` booking codes and `Open in Maps` buttons.
  - Reuses existing `ShortlistPanel` with an added optional `userCoords` prop enabling live distance badges (`420 m`, `1.4 km`) and `Sort by Distance` toggle.
- PWA assets (`frontend/public/` + `frontend/index.html`):
  - `manifest.webmanifest` (`name: "Trip Planner"`, `short_name: "Trips"`, `start_url: "/"`, `display: "standalone"`, `theme_color`, `background_color`, icons `192x192` and `512x512`).
  - `icons/icon-192.png`, `icons/icon-512.png`, `icons/apple-touch-icon.png` (generated crisp minimal map-pin app icons).
  - `<link rel="manifest" href="/manifest.webmanifest">`, `<meta name="theme-color">`, `<meta name="apple-mobile-web-app-capable" content="yes">`.

### Error Handling & Edge Cases
- Permission denied / timeout / missing `navigator.geolocation` surfaces a non-blocking banner (`Location unavailable — enable location access to sort by distance`) without breaking map or list views.
- Draft trips (0 days) show a friendly empty state in `Today` with buttons switching to `Shortlists` or `Bookings`.
- Long confirmation numbers wrap cleanly (`break-all`) without horizontal scroll at `360px` width.

## Alternatives Considered & Trade-offs

| Option | Pros | Cons | Decision |
| --- | --- | --- | --- |
| Build separate mobile app route | Full separation | Doubles state/fetching logic | Rejected |
| Responsive shell inside `TripWorkspace` | Reuses live trip state, API client, and `TripMap` | Needs clean viewport hook & conditional layout | **Chosen** |
| Full offline service worker now | Works on airplanes/subways | Cache invalidation complexity before core app stabilizes | Deferred to v2 |

## TDD Test Plan (Write First)

### Unit Tests
- Frontend: `utils/mapsLinks.test.ts` (Google/Apple URLs, Unicode names, all 4 modes), `utils/date.test.ts` (`resolveTodayOrFirstDay` inside range, before range, after range, empty days), `hooks/useGeolocation.test.ts` (does not auto-prompt on mount, success, permission denied, unsupported browser), `hooks/useMediaQuery.test.ts`.

### Component Tests
- Frontend (RTL + mocked MapLibre & mocked geolocation): `MobileNav.test.tsx`, `MobileTodayView.test.tsx` (defaults to matching date, copy & Maps links, draft empty state), `MobileMapView.test.tsx` (`Near Me` button triggers GPS, category pills filter pins, denied GPS banner), `MobileBookingsView.test.tsx` (copy confirmation codes), `ShortlistPanel.test.tsx` (distance badge + sort by distance when `userCoords` present).

### Integration Tests
- Backend: Verify static serving of `/manifest.webmanifest` returns HTTP `200` and valid JSON manifest fields (`name`, `display`, `icons`).
- Frontend: `MobileCompanion.integration.test.tsx` switching between `Today` → `Map` (`Near Me`) → `Shortlists` (distance sort) → `Bookings` at mocked `< 768px` viewport.

## Ticket Breakdown

| Ticket | GitHub Issue | Area | Priority | Est. LOC | Summary |
| --- | --- | --- | --- | --- | --- |
| T20 | [#20](https://github.com/Vlad2000Andrei/trip-planner/issues/20) | Frontend / Mobile | P1 | ~480 | Maps deep-link utils, responsive `MobileNav` & Mobile `Today` view |
| T34 | [#34](https://github.com/Vlad2000Andrei/trip-planner/issues/34) | Frontend / Mobile | P1 | ~350 | Mobile `Bookings` quick-lookup view & mobile navigation integration tests |
| T21 | [#21](https://github.com/Vlad2000Andrei/trip-planner/issues/21) | Frontend / Mobile | P1 | ~540 | Browser GPS `Near Me` map radar & live distance sorting on Shortlists |
| T22 | [#22](https://github.com/Vlad2000Andrei/trip-planner/issues/22) | Frontend / Mobile | P2 | ~260 | PWA Web App Manifest, app icons & mobile viewport polish |
