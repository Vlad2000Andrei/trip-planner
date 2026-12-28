use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::error::AppError;

pub const DEFAULT_GEO_LIMIT: i32 = 8;
pub const MIN_GEO_LIMIT: i32 = 1;
pub const MAX_GEO_LIMIT: i32 = 20;
pub const MIN_QUERY_CHARS: usize = 2;
pub const MAX_QUERY_CHARS: usize = 200;

#[derive(Debug, Clone, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct GeoSearchQuery {
    pub q: String,
    pub lat: Option<f64>,
    pub lng: Option<f64>,
    pub limit: Option<i32>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GeoSearchRequest {
    pub q: String,
    pub bias: Option<(f64, f64)>,
    pub limit: u8,
}

impl GeoSearchRequest {
    pub fn from_query(query: GeoSearchQuery) -> Result<Self, AppError> {
        let trimmed = query.q.trim();
        let len = trimmed.chars().count();
        if !(MIN_QUERY_CHARS..=MAX_QUERY_CHARS).contains(&len) {
            return Err(AppError::validation(format!(
                "q must be {MIN_QUERY_CHARS}..={MAX_QUERY_CHARS} characters"
            )));
        }
        let bias = crate::models::validate_coord_pair(query.lat, query.lng, "lat", "lng")?;
        let limit = query
            .limit
            .unwrap_or(DEFAULT_GEO_LIMIT)
            .clamp(MIN_GEO_LIMIT, MAX_GEO_LIMIT) as u8;
        Ok(Self {
            q: trimmed.to_owned(),
            bias,
            limit,
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct GeoResult {
    pub name: String,
    pub address: Option<String>,
    pub neighborhood: Option<String>,
    pub lat: f64,
    pub lng: f64,
    pub osm_type: Option<String>,
    pub osm_id: Option<i64>,
    pub category_hint: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk(q: &str, lat: Option<f64>, lng: Option<f64>, limit: Option<i32>) -> GeoSearchQuery {
        GeoSearchQuery {
            q: q.to_owned(),
            lat,
            lng,
            limit,
        }
    }

    #[test]
    fn unit_validates_query_coords_and_clamps_limit() {
        let long = "x".repeat(MAX_QUERY_CHARS + 1);
        for bad in ["", "   ", "a", " a ", "\t\n", long.as_str()] {
            assert!(matches!(
                GeoSearchRequest::from_query(mk(bad, None, None, None)),
                Err(AppError::Validation(_))
            ));
        }
        let bad_coords = [
            (Some(35.68), None),
            (None, Some(139.76)),
            (Some(90.1), Some(0.0)),
            (Some(-90.1), Some(0.0)),
            (Some(0.0), Some(180.1)),
            (Some(0.0), Some(-180.1)),
            (Some(f64::NAN), Some(0.0)),
            (Some(0.0), Some(f64::INFINITY)),
        ];
        for (lat, lng) in bad_coords {
            assert!(matches!(
                GeoSearchRequest::from_query(mk("tokyo", lat, lng, None)),
                Err(AppError::Validation(_))
            ));
        }
        let ok = GeoSearchRequest::from_query(mk("  Tokyo Station  ", None, None, None)).unwrap();
        assert_eq!(
            (ok.q.as_str(), ok.bias, ok.limit),
            ("Tokyo Station", None, 8)
        );
        for (raw, exp) in [
            (None, 8),
            (Some(-10), 1),
            (Some(0), 1),
            (Some(5), 5),
            (Some(20), 20),
            (Some(99), 20),
        ] {
            let r =
                GeoSearchRequest::from_query(mk("cafe", Some(35.68), Some(139.76), raw)).unwrap();
            assert_eq!((r.limit, r.bias), (exp, Some((35.68, 139.76))));
        }
    }
}
