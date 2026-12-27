-- Initial Trip Planner SQLite schema (FR-00 / RFC-0001 / docs/04-data-model-and-api.md).
-- Immutable once applied: sqlx verifies SHA-384 checksums in _sqlx_migrations.

CREATE TABLE trips (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    start_date TEXT,
    end_date TEXT,
    center_lat REAL,
    center_lng REAL,
    default_zoom REAL NOT NULL DEFAULT 12.0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date)
);

CREATE TABLE places (
    id TEXT PRIMARY KEY,
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('food', 'coffee', 'drinks', 'activity', 'other')),
    priority TEXT NOT NULL DEFAULT 'idea' CHECK (priority IN ('must_do', 'idea', 'backup')),
    status TEXT NOT NULL DEFAULT 'shortlist' CHECK (status IN ('shortlist', 'visited', 'skipped')),
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    address TEXT,
    neighborhood TEXT,
    url TEXT,
    estimated_duration_min INTEGER,
    tags TEXT NOT NULL DEFAULT '[]',
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_places_trip_category ON places(trip_id, category);

CREATE TABLE accommodations (
    id TEXT PRIMARY KEY,
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    address TEXT,
    lat REAL,
    lng REAL,
    check_in_date TEXT NOT NULL,
    check_in_time TEXT,
    check_out_date TEXT NOT NULL,
    check_out_time TEXT,
    booking_ref TEXT,
    url TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (check_out_date >= check_in_date)
);

CREATE INDEX idx_accommodations_trip_dates
    ON accommodations(trip_id, check_in_date, check_out_date);

CREATE TABLE transports (
    id TEXT PRIMARY KEY,
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('flight', 'train', 'bus', 'ferry', 'car', 'taxi', 'other')),
    title TEXT NOT NULL,
    carrier TEXT,
    reference_number TEXT,
    booking_ref TEXT,
    departure_location TEXT,
    departure_lat REAL,
    departure_lng REAL,
    arrival_location TEXT,
    arrival_lat REAL,
    arrival_lng REAL,
    departure_date TEXT NOT NULL,
    departure_time TEXT,
    arrival_date TEXT,
    arrival_time TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (arrival_date IS NULL OR arrival_date >= departure_date)
);

CREATE INDEX idx_transports_trip_dep_date ON transports(trip_id, departure_date);

CREATE TABLE days (
    id TEXT PRIMARY KEY,
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    title TEXT,
    default_travel_mode TEXT NOT NULL DEFAULT 'walk'
        CHECK (default_travel_mode IN ('walk', 'bike', 'drive', 'transit')),
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (trip_id, date)
);

CREATE TABLE day_stops (
    id TEXT PRIMARY KEY,
    day_id TEXT NOT NULL REFERENCES days(id) ON DELETE CASCADE,
    place_id TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    start_time TEXT,
    duration_min INTEGER,
    travel_mode_to_next TEXT
        CHECK (travel_mode_to_next IS NULL OR travel_mode_to_next IN ('walk', 'bike', 'drive', 'transit')),
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX idx_day_stops_day_position ON day_stops(day_id, position);
CREATE INDEX idx_day_stops_place ON day_stops(place_id);

CREATE TABLE route_cache (
    cache_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    distance_meters INTEGER NOT NULL,
    duration_seconds INTEGER NOT NULL,
    geometry_geojson TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE geocode_cache (
    cache_key TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    results_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
