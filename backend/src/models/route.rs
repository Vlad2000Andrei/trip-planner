use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::error::AppError;
use crate::models::day::{DayStop, TravelMode};

pub(crate) fn validate_wgs84(lat: f64, lng: f64) -> Result<(), AppError> {
    if lat.is_finite()
        && lng.is_finite()
        && (-90.0..=90.0).contains(&lat)
        && (-180.0..=180.0).contains(&lng)
    {
        Ok(())
    } else {
        Err(AppError::validation("coordinates must be valid WGS-84"))
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct RoutePoint {
    pub lat: f64,
    pub lng: f64,
}

impl RoutePoint {
    pub fn new(lat: f64, lng: f64) -> Result<Self, AppError> {
        let pt = Self { lat, lng };
        pt.validate()?;
        Ok(pt)
    }

    pub fn validate(&self) -> Result<(), AppError> {
        validate_wgs84(self.lat, self.lng)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct GeoJsonLineString {
    #[serde(rename = "type")]
    pub kind: String,
    #[schema(value_type = Vec<Vec<f64>>)]
    pub coordinates: Vec<[f64; 2]>,
}

impl GeoJsonLineString {
    pub fn new(coordinates: Vec<[f64; 2]>) -> Self {
        Self {
            kind: "LineString".to_owned(),
            coordinates,
        }
    }

    pub fn validate(&self) -> Result<(), AppError> {
        if self.kind != "LineString" || self.coordinates.len() < 2 {
            return Err(AppError::validation(
                "geometry must be a LineString with at least 2 points",
            ));
        }
        for &[lng, lat] in &self.coordinates {
            validate_wgs84(lat, lng)?;
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct RoutedLeg {
    pub provider: String,
    pub distance_m: i64,
    pub duration_s: i64,
    pub geometry: GeoJsonLineString,
    pub is_estimate: bool,
}

#[derive(Debug, Deserialize, Default, PartialEq, Eq, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct DayRouteQuery {
    #[serde(default)]
    pub include_hotel_anchors: bool,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RouteLegKind {
    HotelStart,
    #[default]
    Stop,
    HotelEnd,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct DayRouteLeg {
    #[serde(default)]
    pub kind: RouteLegKind,
    pub from_stop_id: String,
    pub to_stop_id: String,
    pub mode: TravelMode,
    pub provider: String,
    pub is_estimate: bool,
    pub distance_meters: i64,
    pub duration_seconds: i64,
    pub geometry_geojson: GeoJsonLineString,
    pub external_maps_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct DayRouteResponse {
    pub day_id: String,
    pub date: String,
    pub default_travel_mode: TravelMode,
    pub total_distance_meters: i64,
    pub total_duration_seconds: i64,
    pub legs: Vec<DayRouteLeg>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OptimizeOrderResult {
    pub ordered_indices: Vec<usize>,
    pub distance_m: i64,
    pub duration_s: i64,
}

#[derive(Debug, Deserialize, Default, PartialEq, Eq, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct OptimizeDayQuery {
    #[serde(default)]
    pub apply: bool,
    #[serde(default)]
    pub include_hotel_anchors: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct OptimizeDayResponse {
    pub day_id: String,
    pub applied: bool,
    pub unchanged: bool,
    pub current_stop_ids: Vec<String>,
    pub optimized_stop_ids: Vec<String>,
    pub current_distance_meters: i64,
    pub current_duration_seconds: i64,
    pub optimized_distance_meters: i64,
    pub optimized_duration_seconds: i64,
    pub saved_distance_meters: i64,
    pub saved_duration_seconds: i64,
    pub stops: Vec<DayStop>,
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use utoipa::PartialSchema;

    use super::*;

    #[test]
    fn unit_route_point_and_linestring_validation() {
        assert!(RoutePoint::new(35.65949, 139.70051).is_ok());
        assert!(RoutePoint::new(-90.0, 180.0).is_ok());
        for (lat, lng) in [
            (90.1, 0.0),
            (-90.1, 0.0),
            (0.0, 180.1),
            (0.0, -180.1),
            (f64::NAN, 139.7),
            (35.6, f64::INFINITY),
        ] {
            assert!(matches!(
                RoutePoint::new(lat, lng),
                Err(AppError::Validation(_))
            ));
        }

        let line = GeoJsonLineString::new(vec![[139.70, 35.65], [139.76, 35.68]]);
        assert!(line.validate().is_ok());
        let mk = |k: &str, coordinates| GeoJsonLineString {
            kind: k.to_owned(),
            coordinates,
        };
        for bad in [
            mk("Point", vec![[0.0, 0.0], [1.0, 1.0]]),
            mk("LineString", vec![[0.0, 0.0]]),
            mk("LineString", vec![]),
            mk("LineString", vec![[0.0, 0.0], [181.0, 0.0]]),
            mk("LineString", vec![[0.0, 0.0], [0.0, f64::NAN]]),
        ] {
            assert!(bad.validate().is_err(), "expected err for {bad:?}");
        }
    }

    #[test]
    fn unit_routed_leg_serde_and_openapi_schema() {
        let leg = RoutedLeg {
            provider: "valhalla".to_owned(),
            distance_m: 1250,
            duration_s: 900,
            geometry: GeoJsonLineString::new(vec![[139.70, 35.65], [139.76, 35.68]]),
            is_estimate: false,
        };
        let val = serde_json::to_value(&leg).unwrap();
        assert_eq!(val["geometry"]["type"], json!("LineString"));
        assert_eq!(
            val["geometry"]["coordinates"],
            json!([[139.70, 35.65], [139.76, 35.68]])
        );
        let decoded: RoutedLeg = serde_json::from_value(val).unwrap();
        assert_eq!(decoded, leg);

        let _ = RoutePoint::schema();
        let _ = GeoJsonLineString::schema();
        let _ = RoutedLeg::schema();
    }

    #[test]
    fn unit_day_route_dto_serde_and_openapi_schema() {
        use crate::models::day::TravelMode;
        let q_def: DayRouteQuery = serde_json::from_str("{}").unwrap();
        assert!(!q_def.include_hotel_anchors);
        let q_true: DayRouteQuery =
            serde_json::from_str(r#"{"include_hotel_anchors":true}"#).unwrap();
        assert!(q_true.include_hotel_anchors);

        let leg = DayRouteLeg {
            kind: RouteLegKind::Stop,
            from_stop_id: "s1".to_owned(),
            to_stop_id: "s2".to_owned(),
            mode: TravelMode::Transit,
            provider: "estimate".to_owned(),
            is_estimate: true,
            distance_meters: 1500,
            duration_seconds: 570,
            geometry_geojson: GeoJsonLineString::new(vec![[139.70, 35.65], [139.76, 35.68]]),
            external_maps_url: "https://www.google.com/maps/dir/?api=1&origin=35.650000%2C139.700000&destination=35.680000%2C139.760000&travelmode=transit".to_owned(),
        };
        let resp = DayRouteResponse {
            day_id: "d1".to_owned(),
            date: "2026-10-12".to_owned(),
            default_travel_mode: TravelMode::Walk,
            total_distance_meters: 1500,
            total_duration_seconds: 570,
            legs: vec![leg],
        };
        let json = serde_json::to_value(&resp).unwrap();
        assert_eq!(json["legs"][0]["kind"], json!("stop"));
        assert_eq!(json["legs"][0]["mode"], json!("transit"));
        assert_eq!(json["legs"][0]["is_estimate"], json!(true));
        let roundtrip: DayRouteResponse = serde_json::from_value(json).unwrap();
        assert_eq!(roundtrip, resp);

        let mut legacy = serde_json::to_value(&resp.legs[0]).unwrap();
        legacy.as_object_mut().unwrap().remove("kind");
        assert_eq!(
            serde_json::from_value::<DayRouteLeg>(legacy).unwrap().kind,
            RouteLegKind::Stop
        );
        for (k, s) in [
            (RouteLegKind::HotelStart, "\"hotel_start\""),
            (RouteLegKind::Stop, "\"stop\""),
            (RouteLegKind::HotelEnd, "\"hotel_end\""),
        ] {
            assert_eq!(serde_json::to_string(&k).unwrap(), s);
            assert_eq!(serde_json::from_str::<RouteLegKind>(s).unwrap(), k);
        }

        let _ = RouteLegKind::schema();
        let _ = DayRouteLeg::schema();
        let _ = DayRouteResponse::schema();
    }

    #[test]
    fn unit_optimize_day_dto_serde_and_openapi_schema() {
        let q_def: OptimizeDayQuery = serde_json::from_str("{}").unwrap();
        assert!(!q_def.apply && !q_def.include_hotel_anchors);
        let q_set: OptimizeDayQuery =
            serde_json::from_str(r#"{"apply":true,"include_hotel_anchors":true}"#).unwrap();
        assert!(q_set.apply && q_set.include_hotel_anchors);

        let resp: OptimizeDayResponse = serde_json::from_value(json!({
            "day_id": "d1", "applied": true, "unchanged": false,
            "current_stop_ids": ["s1", "s2"], "optimized_stop_ids": ["s2", "s1"],
            "current_distance_meters": 2400, "current_duration_seconds": 1800,
            "optimized_distance_meters": 1500, "optimized_duration_seconds": 1100,
            "saved_distance_meters": 900, "saved_duration_seconds": 700,
            "stops": [{
                "id": "s1", "day_id": "d1", "place_id": "p1", "position": 0,
                "start_time": null, "duration_min": null, "travel_mode_to_next": null, "notes": null,
                "place": {
                    "id": "p1", "trip_id": "t1", "name": "Spot", "category": "activity",
                    "priority": "must_do", "status": "shortlist", "lat": 35.65, "lng": 139.70,
                    "address": null, "neighborhood": null, "url": null, "estimated_duration_min": null,
                    "tags": [], "notes": null, "created_at": "t", "updated_at": "t"
                },
                "created_at": "t", "updated_at": "t"
            }]
        }))
        .unwrap();
        let val = serde_json::to_value(&resp).unwrap();
        assert!(val["applied"] == json!(true) && val["saved_distance_meters"] == json!(900));
        let _ = OptimizeDayResponse::schema();
    }
}
