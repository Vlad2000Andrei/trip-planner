use crate::error::AppError;

pub mod geo;
pub mod trip;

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
