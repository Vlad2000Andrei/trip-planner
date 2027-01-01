# 04 — Data Model & REST API Contract

> This document defines the planned schema and API contract for Milestone 1 onward. Once implementation begins, keep this document synchronized with `backend/migrations/` and the backend's `utoipa` OpenAPI output.

---

## Database Engine & Migration Policy

- **Engine:** SQLite via `sqlx` (bundled `libsqlite3-sys` to avoid OS library drift inside Docker).
- **Required Connection Pragmas:**
  - `PRAGMA foreign_keys = ON;`
  - `PRAGMA journal_mode = WAL;`
  - `PRAGMA busy_timeout = 5000;`
- **Migrations (`sqlx::migrate!`, Flyway-style):**
  - Sequential numbered SQL files under `backend/migrations/` (starting with `0001_initial_schema.sql`).
  - Embedded into the compiled Rust binary and executed automatically on startup **before** the HTTP server begins listening.
  - Checksums (SHA-384) and applied versions are recorded in `_sqlx_migrations`.
  - **Strict immutability rule:** Never edit, reorder, or delete a migration after it has been applied. Always create a new numbered migration file for schema changes.

---

## Entity-Relationship Diagram

```mermaid
erDiagram
    trips ||--o{ places : contains
    trips ||--o{ accommodations : has
    trips ||--o{ transports : has
    trips ||--o{ days : spans
    days ||--o{ day_stops : orders
    places ||--o{ day_stops : "scheduled as"

    trips {
        text id PK
        text title
        text start_date
        text end_date
        real center_lat
        real center_lng
    }
    places {
        text id PK
        text trip_id FK
        text name
        text category "food|coffee|drinks|activity|other"
        text priority "must_do|idea|backup"
        text status "shortlist|visited|skipped"
        real lat
        real lng
        text neighborhood
        int estimated_duration_min
    }
    accommodations {
        text id PK
        text trip_id FK
        text name
        real lat
        real lng
        text check_in_date
        text check_out_date
        text booking_ref
    }
    transports {
        text id PK
        text trip_id FK
        text mode "flight|train|bus|ferry|car|taxi|other"
        text departure_date
        text arrival_date
        real departure_lat
        real departure_lng
        real arrival_lat
        real arrival_lng
        text booking_ref
    }
    days {
        text id PK
        text trip_id FK
        text date
        text title
        text default_travel_mode "walk|bike|drive|transit"
    }
    day_stops {
        text id PK
        text day_id FK
        text place_id FK
        int position
        text start_time
        int duration_min
        text travel_mode_to_next
    }
```

Two standalone cache tables (`route_cache` and `geocode_cache`) store cached external API responses independently of trip foreign keys.

---

## Table Specifications

All primary keys use `TEXT` UUID strings (generated server-side). Timestamps (`created_at`, `updated_at`) are stored as ISO-8601 UTC `TEXT`. Calendar dates use `YYYY-MM-DD` `TEXT`, and wall-clock times use `HH:MM` `TEXT`.

### 1. `trips`
| Column | Type & Constraints | Notes |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | UUID |
| `title` | `TEXT NOT NULL` | Display name |
| `description` | `TEXT` | Optional trip summary/notes |
| `start_date` | `TEXT` | `YYYY-MM-DD` (nullable for draft trips) |
| `end_date` | `TEXT` | `YYYY-MM-DD` (nullable for draft trips; `>= start_date`) |
| `center_lat` | `REAL` | Default map center & search bias latitude |
| `center_lng` | `REAL` | Default map center & search bias longitude |
| `default_zoom` | `REAL NOT NULL DEFAULT 12.0` | Initial MapLibre zoom level |
| `created_at` | `TEXT NOT NULL` | ISO-8601 UTC |
| `updated_at` | `TEXT NOT NULL` | ISO-8601 UTC |

### 2. `places` (Shortlists & Points of Interest)
| Column | Type & Constraints | Notes |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | UUID |
| `trip_id` | `TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE` | Owning trip |
| `name` | `TEXT NOT NULL` | Place name |
| `category` | `TEXT NOT NULL CHECK (category IN ('food','coffee','drinks','activity','other'))` | Shortlist bucket |
| `priority` | `TEXT NOT NULL DEFAULT 'idea' CHECK (priority IN ('must_do','idea','backup'))` | Importance |
| `status` | `TEXT NOT NULL DEFAULT 'shortlist' CHECK (status IN ('shortlist','visited','skipped'))` | Visit state |
| `lat` | `REAL NOT NULL` | Latitude |
| `lng` | `REAL NOT NULL` | Longitude |
| `address` | `TEXT` | Full street address |
| `neighborhood` | `TEXT` | District/area label for quick filtering |
| `url` | `TEXT` | Website, reservation link, or map link |
| `estimated_duration_min` | `INTEGER` | Typical visit duration in minutes |
| `tags` | `TEXT NOT NULL DEFAULT '[]'` | JSON array of short labels (e.g., `["rainy-day","book-ahead"]`) |
| `notes` | `TEXT` | Freeform notes (must-order dishes, tips) |
| `created_at` | `TEXT NOT NULL` | ISO-8601 UTC |
| `updated_at` | `TEXT NOT NULL` | ISO-8601 UTC |

*Planned index:* `idx_places_trip_category ON places(trip_id, category)`.

### 3. `accommodations`
| Column | Type & Constraints | Notes |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | UUID |
| `trip_id` | `TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE` | Owning trip |
| `name` | `TEXT NOT NULL` | Hotel/Airbnb name |
| `address` | `TEXT` | Street address |
| `lat` | `REAL` | Latitude (nullable until pinned/geocoded) |
| `lng` | `REAL` | Longitude |
| `check_in_date` | `TEXT NOT NULL` | `YYYY-MM-DD` |
| `check_in_time` | `TEXT` | `HH:MM` (e.g., `15:00`) |
| `check_out_date` | `TEXT NOT NULL` | `YYYY-MM-DD` (`>= check_in_date`) |
| `check_out_time` | `TEXT` | `HH:MM` (e.g., `11:00`) |
| `booking_ref` | `TEXT` | Confirmation number |
| `url` | `TEXT` | Listing/booking link |
| `notes` | `TEXT` | Keybox codes, luggage storage notes |
| `created_at` | `TEXT NOT NULL` | ISO-8601 UTC |
| `updated_at` | `TEXT NOT NULL` | ISO-8601 UTC |

*Planned index:* `idx_accommodations_trip_dates ON accommodations(trip_id, check_in_date, check_out_date)`.

### 4. `transports`
| Column | Type & Constraints | Notes |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | UUID |
| `trip_id` | `TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE` | Owning trip |
| `mode` | `TEXT NOT NULL CHECK (mode IN ('flight','train','bus','ferry','car','taxi','other'))` | Transport type |
| `title` | `TEXT NOT NULL` | Human label (e.g., `Tokyo → Kyoto Shinkansen`) |
| `carrier` | `TEXT` | Airline / rail operator |
| `reference_number` | `TEXT` | Flight / train number (e.g., `NH201`, `Nozomi 23`) |
| `booking_ref` | `TEXT` | PNR / confirmation code |
| `departure_location` | `TEXT` | Station / airport / terminal name |
| `departure_lat` | `REAL` | Origin hub latitude |
| `departure_lng` | `REAL` | Origin hub longitude |
| `arrival_location` | `TEXT` | Arrival station / airport / terminal |
| `arrival_lat` | `REAL` | Destination hub latitude |
| `arrival_lng` | `REAL` | Destination hub longitude |
| `departure_date` | `TEXT NOT NULL` | `YYYY-MM-DD` |
| `departure_time` | `TEXT` | `HH:MM` |
| `arrival_date` | `TEXT` | `YYYY-MM-DD` (nullable; `>= departure_date`) |
| `arrival_time` | `TEXT` | `HH:MM` |
| `notes` | `TEXT` | Platform, baggage, seat info |
| `created_at` | `TEXT NOT NULL` | ISO-8601 UTC |
| `updated_at` | `TEXT NOT NULL` | ISO-8601 UTC |

*Planned index:* `idx_transports_trip_dep_date ON transports(trip_id, departure_date)`.

### 5. `days`
| Column | Type & Constraints | Notes |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | UUID |
| `trip_id` | `TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE` | Owning trip |
| `date` | `TEXT NOT NULL` | `YYYY-MM-DD`, unique within `trip_id` |
| `title` | `TEXT` | Optional theme (e.g., `Higashiyama & Gion`) |
| `default_travel_mode` | `TEXT NOT NULL DEFAULT 'walk' CHECK (default_travel_mode IN ('walk','bike','drive','transit'))` | Default leg mode |
| `notes` | `TEXT` | Daily reminders or weather backup plan |
| `created_at` | `TEXT NOT NULL` | ISO-8601 UTC |
| `updated_at` | `TEXT NOT NULL` | ISO-8601 UTC |

*Planned constraint/index:* `UNIQUE(trip_id, date)`.

### 6. `day_stops`
| Column | Type & Constraints | Notes |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | UUID |
| `day_id` | `TEXT NOT NULL REFERENCES days(id) ON DELETE CASCADE` | Owning day |
| `place_id` | `TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE` | Linked shortlist place |
| `position` | `INTEGER NOT NULL` | 0-based order inside the day |
| `start_time` | `TEXT` | Optional fixed `HH:MM` |
| `duration_min` | `INTEGER` | Optional override of `places.estimated_duration_min` |
| `travel_mode_to_next` | `TEXT CHECK (travel_mode_to_next IN ('walk','bike','drive','transit'))` | Optional override of `days.default_travel_mode` |
| `notes` | `TEXT` | Day-specific note (e.g., `Table for 2 under Vlad`) |
| `created_at` | `TEXT NOT NULL` | ISO-8601 UTC |
| `updated_at` | `TEXT NOT NULL` | ISO-8601 UTC |

*Planned indexes:* `idx_day_stops_day_position ON day_stops(day_id, position)` and `idx_day_stops_place ON day_stops(place_id)`.

### 7. `route_cache`
| Column | Type & Constraints | Notes |
| --- | --- | --- |
| `cache_key` | `TEXT PRIMARY KEY` | Rounded `v1\|{from_lat},{from_lng}->{to_lat},{to_lng}\|{mode}` (5 decimals ≈ 1 m) |
| `provider` | `TEXT NOT NULL` | `valhalla`, `osrm`, or `estimate` |
| `distance_meters` | `INTEGER NOT NULL` | Leg distance |
| `duration_seconds` | `INTEGER NOT NULL` | Leg travel duration |
| `geometry_geojson` | `TEXT NOT NULL` | Serialized GeoJSON `LineString` |
| `created_at` | `TEXT NOT NULL` | ISO-8601 UTC (used for TTL cleanup) |

### 8. `geocode_cache`
| Column | Type & Constraints | Notes |
| --- | --- | --- |
| `cache_key` | `TEXT PRIMARY KEY` | Normalized query + rounded bias coordinates |
| `provider` | `TEXT NOT NULL` | `photon` |
| `results_json` | `TEXT NOT NULL` | Serialized array of normalized geocode results |
| `created_at` | `TEXT NOT NULL` | ISO-8601 UTC (used for TTL cleanup) |

---

## Domain Linking Rules

1. **Trip Date ↔ Days Sync:**  
   When a trip is created or its `start_date`/`end_date` is updated, the backend creates missing `days` rows for every date in `[start_date, end_date]` inclusive. Existing rows whose dates stay within the new range keep their IDs, notes, and `day_stops`. If shrinking the date range would drop days that already contain `day_stops`, the API should either require explicit confirmation or return a clear `409 Conflict` listing affected dates (to be enforced in Milestone 2/3).
2. **Place ↔ Day Stop (No Duplication):**  
   A place exists once in `places`. API responses for places include computed `scheduled_day_ids` / `scheduled_dates` derived from `day_stops` so shortlist items show `Unscheduled` or `Day N` badges accurately. Deleting a `day_stops` row never deletes the underlying `places` record.
3. **Accommodation Anchors:**  
   A day's staying accommodation(s) are matched dynamically by `check_in_date <= day.date AND day.date < check_out_date`. Check-out day (`day.date == check_out_date`) is surfaced separately as a check-out indicator in the day payload.
4. **Transport Day Linking:**  
   Transports are matched dynamically to days where `departure_date == day.date OR arrival_date == day.date`.

---

## Planned REST API Contract (`/api/v1`)

All endpoints return JSON. Validation and runtime errors use a consistent envelope:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Trip not found"
  }
}
```

OpenAPI 3.1 schema is generated automatically from Rust DTOs via `utoipa`:
- `GET /api/openapi.json` — Raw OpenAPI 3.1 spec (source for frontend TypeScript type generation)
- `GET /api/docs` — Interactive Swagger UI (optional in dev/prod)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/health` | Liveness + SQLite readiness check |
| `GET` | `/api/v1/trips` | List all trips with summary counts |
| `POST` | `/api/v1/trips` | Create trip (`201`, auto-generates `days` if dates set) |
| `GET` | `/api/v1/trips/:id` | Get trip details |
| `PATCH` | `/api/v1/trips/:id` | Update trip (re-syncs `days` when dates change; `?force=true` overrides `409 DAY_HAS_STOPS`) |
| `DELETE` | `/api/v1/trips/:id` | Delete trip (`204`) and cascade child records |
| `GET` | `/api/v1/trips/:id/places` | List shortlist places (filters: `category`, `priority`, `status`, `unscheduled`, `q`) |
| `POST` | `/api/v1/trips/:id/places` | Create shortlist place |
| `PATCH` | `/api/v1/places/:id` | Update place |
| `DELETE` | `/api/v1/places/:id` | Delete place (cascades linked `day_stops`) |
| `GET` | `/api/v1/trips/:id/accommodations` | List accommodations |
| `POST` | `/api/v1/trips/:id/accommodations` | Create accommodation |
| `PATCH` | `/api/v1/accommodations/:id` | Update accommodation |
| `DELETE` | `/api/v1/accommodations/:id` | Delete accommodation |
| `GET` | `/api/v1/trips/:id/transports` | List transports |
| `POST` | `/api/v1/trips/:id/transports` | Create transport |
| `PATCH` | `/api/v1/transports/:id` | Update transport |
| `DELETE` | `/api/v1/transports/:id` | Delete transport |
| `GET` | `/api/v1/trips/:id/days` | List days with ordered stops, linked accommodation anchors, and day transports |
| `PATCH` | `/api/v1/days/:id` | Update day title, notes, or `default_travel_mode` |
| `POST` | `/api/v1/days/:id/stops` | Schedule a `place_id` onto a day (appends or inserts at `position`) |
| `PATCH` | `/api/v1/stops/:id` | Update stop time, duration override, travel mode override, or notes |
| `DELETE` | `/api/v1/stops/:id` | Remove stop from day (place remains in shortlist) |
| `PUT` | `/api/v1/days/:id/stops/reorder` | Atomically persist new ordered list of `stop_ids` |
| `GET` | `/api/v1/days/:id/route` | Compute/return cached leg polylines, distances & durations (`?include_hotel_anchors=true`, labeling `kind`: `hotel_start`/`stop`/`hotel_end`) |
| `POST` | `/api/v1/days/:id/optimize` | Request optimal stop ordering via Valhalla `/optimized_route` (`?apply=false` preview or `?apply=true` atomic persist; `?include_hotel_anchors=true` for fixed hotel round-trip; short-circuits `< 4` unanchored / `< 3` anchored stops; falls back `transit` → `walk`; `409 STOPS_CHANGED` on concurrent edit; `502` on upstream failure) |
| `GET` | `/api/v1/geo/search` | Location-biased place autocomplete via Photon + cache (`?q=...&lat=...&lng=...&limit=8`) |
