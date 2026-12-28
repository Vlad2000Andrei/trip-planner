use std::collections::{HashMap, HashSet};

use chrono::NaiveDate;
use serde::{Deserialize, Deserializer, Serialize};
use utoipa::ToSchema;

use crate::error::AppError;

pub const MAX_TITLE_CHARS: usize = 200;
pub const MAX_TRIP_DAYS: i64 = 365;
pub const DEFAULT_ZOOM: f64 = 12.0;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum TripStatus {
    Upcoming,
    Draft,
    Past,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct TripSummary {
    pub id: String,
    pub title: String,
    pub description: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub center_lat: Option<f64>,
    pub center_lng: Option<f64>,
    pub default_zoom: f64,
    pub status: TripStatus,
    pub day_count: i64,
    pub place_count: i64,
    pub accommodation_count: i64,
    pub transport_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct CreateTripRequest {
    pub title: String,
    pub description: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub center_lat: Option<f64>,
    pub center_lng: Option<f64>,
    pub default_zoom: Option<f64>,
}

fn deserialize_nullable_option<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Ok(Some(Option::<T>::deserialize(deserializer)?))
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct UpdateTripRequest {
    pub title: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub description: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub start_date: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub end_date: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<f64>)]
    pub center_lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<f64>)]
    pub center_lng: Option<Option<f64>>,
    pub default_zoom: Option<f64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ValidatedTripFields {
    pub title: String,
    pub description: Option<String>,
    pub date_range: Option<(NaiveDate, NaiveDate)>,
    pub center: Option<(f64, f64)>,
    pub default_zoom: f64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExistingDay {
    pub id: String,
    pub date: NaiveDate,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
pub struct ConflictingDay {
    pub day_id: String,
    pub date: String,
    pub stop_count: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct DaySyncPlan {
    pub to_create: Vec<NaiveDate>,
    pub to_delete_empty: Vec<ExistingDay>,
    pub conflicting_days: Vec<ConflictingDay>,
}

pub fn parse_strict_date(raw: &str) -> Result<NaiveDate, AppError> {
    let s = raw.trim();
    let b = s.as_bytes();
    let ok = b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && s.bytes().filter(|c| *c != b'-').all(|c| c.is_ascii_digit());
    if !ok {
        return Err(AppError::validation(format!("invalid date {raw:?}")));
    }
    NaiveDate::parse_from_str(s, "%Y-%m-%d")
        .map_err(|_| AppError::validation(format!("invalid date {raw:?}")))
}

pub fn validate_title(raw: &str) -> Result<String, AppError> {
    let t = raw.trim();
    if t.is_empty() || t.chars().count() > MAX_TITLE_CHARS {
        return Err(AppError::validation("title must be 1..=200 characters"));
    }
    Ok(t.to_owned())
}

pub fn normalize_description(raw: Option<String>) -> Option<String> {
    raw.and_then(|s| (!s.trim().is_empty()).then(|| s.trim().to_owned()))
}

pub fn validate_date_range(
    start: Option<&str>,
    end: Option<&str>,
) -> Result<Option<(NaiveDate, NaiveDate)>, AppError> {
    match (start, end) {
        (None, None) => Ok(None),
        (Some(s), Some(e)) => {
            let (sd, ed) = (parse_strict_date(s)?, parse_strict_date(e)?);
            if ed < sd {
                return Err(AppError::validation("end_date must be >= start_date"));
            }
            if (ed - sd).num_days() + 1 > MAX_TRIP_DAYS {
                return Err(AppError::validation("trip span cannot exceed 365 days"));
            }
            Ok(Some((sd, ed)))
        }
        _ => Err(AppError::validation(
            "start_date and end_date must be paired",
        )),
    }
}

pub fn validate_coordinates(
    lat: Option<f64>,
    lng: Option<f64>,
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
        (Some(_), Some(_)) => Err(AppError::validation("invalid center_lat/center_lng range")),
        _ => Err(AppError::validation(
            "center_lat and center_lng must be paired",
        )),
    }
}

pub fn validate_zoom(zoom: Option<f64>) -> Result<f64, AppError> {
    let v = zoom.unwrap_or(DEFAULT_ZOOM);
    if !v.is_finite() || !(1.0..=20.0).contains(&v) {
        return Err(AppError::validation("default_zoom must be in [1, 20]"));
    }
    Ok(v)
}

pub fn validate_trip_fields(
    title: &str,
    description: Option<String>,
    start_date: Option<&str>,
    end_date: Option<&str>,
    center_lat: Option<f64>,
    center_lng: Option<f64>,
    default_zoom: Option<f64>,
) -> Result<ValidatedTripFields, AppError> {
    Ok(ValidatedTripFields {
        title: validate_title(title)?,
        description: normalize_description(description),
        date_range: validate_date_range(start_date, end_date)?,
        center: validate_coordinates(center_lat, center_lng)?,
        default_zoom: validate_zoom(default_zoom)?,
    })
}

pub fn derive_trip_status(
    s: Option<NaiveDate>,
    e: Option<NaiveDate>,
    today: NaiveDate,
) -> TripStatus {
    match (s, e) {
        (Some(_), Some(end)) if end >= today => TripStatus::Upcoming,
        (Some(_), Some(_)) => TripStatus::Past,
        _ => TripStatus::Draft,
    }
}

/// Computes days to create, delete cleanly, or flag as conflicts when dates change.
pub fn plan_day_sync(
    existing_days: &[ExistingDay],
    existing_stop_counts: &HashMap<String, i64>,
    new_range: Option<(NaiveDate, NaiveDate)>,
) -> DaySyncPlan {
    let mut sorted = existing_days.to_vec();
    sorted.sort_by_key(|d| d.date);

    let mut plan = DaySyncPlan::default();
    if let Some((start, end)) = new_range.filter(|(s, e)| e >= s) {
        let have: HashSet<NaiveDate> = sorted.iter().map(|d| d.date).collect();
        let mut cur = start;
        while cur <= end {
            if !have.contains(&cur) {
                plan.to_create.push(cur);
            }
            let Some(next) = cur.succ_opt() else { break };
            cur = next;
        }
    }

    for day in sorted {
        if new_range.is_some_and(|(s, e)| e >= s && day.date >= s && day.date <= e) {
            continue;
        }
        let stop_count = existing_stop_counts.get(&day.id).copied().unwrap_or(0);
        if stop_count > 0 {
            let date = day.date.format("%Y-%m-%d").to_string();
            plan.conflicting_days.push(ConflictingDay {
                day_id: day.id,
                date,
                stop_count,
            });
        } else {
            plan.to_delete_empty.push(day);
        }
    }
    plan
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(s: &str) -> NaiveDate {
        NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
    }
    fn day(id: &str, date: &str) -> ExistingDay {
        ExistingDay {
            id: id.into(),
            date: d(date),
        }
    }

    #[test]
    fn status_and_field_validation_enforce_all_rules() {
        let t = d("2026-06-10");
        assert_eq!(derive_trip_status(None, None, t), TripStatus::Draft);
        assert_eq!(
            derive_trip_status(Some(d("2026-06-01")), None, t),
            TripStatus::Draft
        );
        assert_eq!(
            derive_trip_status(Some(d("2026-06-15")), Some(d("2026-06-20")), t),
            TripStatus::Upcoming
        );
        assert_eq!(
            derive_trip_status(Some(d("2026-06-05")), Some(d("2026-06-10")), t),
            TripStatus::Upcoming
        );
        assert_eq!(
            derive_trip_status(Some(d("2026-06-01")), Some(d("2026-06-09")), t),
            TripStatus::Past
        );

        assert_eq!(validate_title("  Tokyo  ").unwrap(), "Tokyo");
        assert_eq!(validate_title(&"a".repeat(200)).unwrap().len(), 200);
        for bad in ["", "  ", "\n\t", &"x".repeat(201)] {
            assert!(validate_title(bad).is_err());
        }

        assert_eq!(validate_date_range(None, None).unwrap(), None);
        assert!(validate_date_range(Some("2026-01-01"), Some("2026-12-31")).is_ok());
        assert!(validate_date_range(Some("2026-06-01"), None).is_err());
        assert!(validate_date_range(None, Some("2026-06-01")).is_err());
        assert!(validate_date_range(Some("2026-6-1"), Some("2026-06-05")).is_err());
        assert!(validate_date_range(Some("2026-02-30"), Some("2026-03-01")).is_err());
        assert!(validate_date_range(Some("2026-06-10"), Some("2026-06-05")).is_err());
        assert!(validate_date_range(Some("2026-01-01"), Some("2027-01-01")).is_err());

        assert_eq!(validate_coordinates(None, None).unwrap(), None);
        assert!(validate_coordinates(Some(-90.0), Some(180.0)).is_ok());
        assert!(validate_coordinates(Some(35.0), None).is_err());
        assert!(validate_coordinates(None, Some(139.0)).is_err());
        assert!(validate_coordinates(Some(-90.1), Some(0.0)).is_err());
        assert!(validate_coordinates(Some(90.1), Some(0.0)).is_err());
        assert!(validate_coordinates(Some(0.0), Some(-180.1)).is_err());
        assert!(validate_coordinates(Some(0.0), Some(180.1)).is_err());
        assert!(validate_coordinates(Some(f64::NAN), Some(0.0)).is_err());

        assert_eq!(validate_zoom(None).unwrap(), DEFAULT_ZOOM);
        assert!(validate_zoom(Some(1.0)).is_ok() && validate_zoom(Some(20.0)).is_ok());
        for z in [0.99, 20.01, f64::NAN, f64::NEG_INFINITY] {
            assert!(validate_zoom(Some(z)).is_err());
        }

        let om: UpdateTripRequest = serde_json::from_str(r#"{"title":"Kyoto"}"#).unwrap();
        assert_eq!(om.title.as_deref(), Some("Kyoto"));
        assert!(om.start_date.is_none() && om.center_lat.is_none());
        let cl_json = r#"{"description":null,"start_date":null,"center_lng":139.7}"#;
        let cl: UpdateTripRequest = serde_json::from_str(cl_json).unwrap();
        assert_eq!(cl.description, Some(None));
        assert_eq!(cl.start_date, Some(None));
        assert_eq!(cl.center_lat, None);
        assert_eq!(cl.center_lng, Some(Some(139.7)));
    }

    #[test]
    fn plan_day_sync_handles_create_retain_extend_shift_shrink_and_clear() {
        let empty = HashMap::new();
        let c = plan_day_sync(&[], &empty, Some((d("2026-06-01"), d("2026-06-03"))));
        assert_eq!(
            c.to_create,
            vec![d("2026-06-01"), d("2026-06-02"), d("2026-06-03")]
        );
        assert!(c.to_delete_empty.is_empty() && c.conflicting_days.is_empty());

        let cur = vec![
            day("d2", "2026-06-02"),
            day("d1", "2026-06-01"),
            day("d3", "2026-06-03"),
        ];
        let same = plan_day_sync(&cur, &empty, Some((d("2026-06-01"), d("2026-06-03"))));
        assert_eq!(same, DaySyncPlan::default());
        let ext = plan_day_sync(&cur, &empty, Some((d("2026-05-31"), d("2026-06-04"))));
        assert_eq!(ext.to_create, vec![d("2026-05-31"), d("2026-06-04")]);

        let sh = plan_day_sync(&cur, &empty, Some((d("2026-06-02"), d("2026-06-04"))));
        assert_eq!(sh.to_create, vec![d("2026-06-04")]);
        assert_eq!(sh.to_delete_empty, vec![day("d1", "2026-06-01")]);

        let stops = HashMap::from([("d1".to_owned(), 2), ("d3".to_owned(), 0)]);
        let sk = plan_day_sync(&cur, &stops, Some((d("2026-06-02"), d("2026-06-02"))));
        assert_eq!(sk.to_delete_empty, vec![day("d3", "2026-06-03")]);
        assert_eq!(sk.conflicting_days.len(), 1);
        assert_eq!(sk.conflicting_days[0].day_id, "d1");
        assert_eq!(sk.conflicting_days[0].stop_count, 2);

        let cl = plan_day_sync(&cur, &stops, None);
        assert_eq!(
            cl.to_delete_empty,
            vec![day("d2", "2026-06-02"), day("d3", "2026-06-03")]
        );
        assert_eq!(cl.conflicting_days.len(), 1);
    }
}
