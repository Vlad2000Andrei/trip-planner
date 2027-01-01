use chrono::{SecondsFormat, Utc};

pub mod accommodation_service;
pub mod day_service;
pub mod geocoder;
pub mod place_service;
pub mod router;
pub mod transport_service;
pub mod trip_service;

/// Returns the current UTC timestamp formatted as ISO-8601 microseconds (`...Z`).
pub(crate) fn now_iso_utc() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Micros, true)
}
