use serde::{Deserialize, Deserializer};

use crate::error::AppError;

pub mod geo;
pub mod place;
pub mod trip;

/// Deserializes a JSON PATCH field into `Some(Some(val))`, `Some(None)` for `null`, or `None` when omitted.
pub fn deserialize_nullable_option<'de, D, T>(
    deserializer: D,
) -> Result<Option<Option<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Ok(Some(Option::<T>::deserialize(deserializer)?))
}

/// Trims optional text and collapses blank strings to `None`.
pub fn normalize_optional_text(raw: Option<String>) -> Option<String> {
    raw.and_then(|s| {
        let trimmed = s.trim();
        (!trimmed.is_empty()).then(|| trimmed.to_owned())
    })
}

/// Validates an optional `(lat, lng)` pair, requiring both fields and finite WGS-84 bounds.
pub fn validate_coord_pair(
    lat: Option<f64>,
    lng: Option<f64>,
    lat_name: &str,
    lng_name: &str,
) -> Result<Option<(f64, f64)>, AppError> {
    match (lat, lng) {
        (None, None) => Ok(None),
        (Some(la), Some(ln))
            if la.is_finite()
                && ln.is_finite()
                && (-90.0..=90.0).contains(&la)
                && (-180.0..=180.0).contains(&ln) =>
        {
            Ok(Some((la, ln)))
        }
        (Some(_), Some(_)) => Err(AppError::validation(format!(
            "invalid {lat_name}/{lng_name} range"
        ))),
        _ => Err(AppError::validation(format!(
            "{lat_name} and {lng_name} must be paired"
        ))),
    }
}
