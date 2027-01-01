use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::error::AppError;
use crate::models::accommodation::{Accommodation, DayStayingAccommodation};
use crate::models::place::{PlaceCategory, PlacePriority, PlaceStatus};
use crate::models::transport::DayTransport;
use crate::models::{
    db_enum, deserialize_nullable_option, validate_bounded_optional_text,
    validate_positive_duration,
};

pub const MAX_DAY_TITLE_CHARS: usize = 200;
pub const MAX_NOTES_CHARS: usize = 2000;

db_enum!(
    pub enum TravelMode default Walk {
        Walk => "walk",
        Bike => "bike",
        Drive => "drive",
        Transit => "transit",
    },
    "days.default_travel_mode"
);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct DayStopPlace {
    pub id: String,
    pub trip_id: String,
    pub name: String,
    pub category: PlaceCategory,
    pub priority: PlacePriority,
    pub status: PlaceStatus,
    pub lat: f64,
    pub lng: f64,
    pub address: Option<String>,
    pub neighborhood: Option<String>,
    pub url: Option<String>,
    pub estimated_duration_min: Option<i64>,
    pub tags: Vec<String>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct DayStop {
    pub id: String,
    pub day_id: String,
    pub place_id: String,
    pub position: i64,
    pub start_time: Option<String>,
    pub duration_min: Option<i64>,
    pub travel_mode_to_next: Option<TravelMode>,
    pub notes: Option<String>,
    pub place: DayStopPlace,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct DayWithStops {
    pub id: String,
    pub trip_id: String,
    pub date: String,
    pub day_number: i64,
    pub title: Option<String>,
    pub default_travel_mode: TravelMode,
    pub notes: Option<String>,
    pub stops: Vec<DayStop>,
    pub staying_accommodations: Vec<DayStayingAccommodation>,
    pub check_out_accommodations: Vec<Accommodation>,
    pub transports: Vec<DayTransport>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
pub struct UpdateDayRequest {
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub title: Option<Option<String>>,
    pub default_travel_mode: Option<TravelMode>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub notes: Option<Option<String>>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
pub struct AddDayStopRequest {
    pub place_id: String,
    pub position: Option<i64>,
    pub start_time: Option<String>,
    pub duration_min: Option<i64>,
    pub travel_mode_to_next: Option<TravelMode>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
pub struct UpdateDayStopRequest {
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub start_time: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<i64>)]
    pub duration_min: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<TravelMode>)]
    pub travel_mode_to_next: Option<Option<TravelMode>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub notes: Option<Option<String>>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
pub struct ReorderStopsRequest {
    pub stop_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedStopFields {
    pub start_time: Option<String>,
    pub duration_min: Option<i64>,
    pub travel_mode_to_next: Option<TravelMode>,
    pub notes: Option<String>,
}

/// Validates a strict 24-hour `HH:MM` wall-clock string (`00:00`–`23:59`) for a named field.
pub fn validate_time_hhmm_field(raw: &str, field: &str) -> Result<String, AppError> {
    let s = raw.trim();
    let b = s.as_bytes();
    let ok =
        b.len() == 5 && b[2] == b':' && [b[0], b[1], b[3], b[4]].iter().all(u8::is_ascii_digit);
    if ok
        && ((b[0] - b'0') * 10 + (b[1] - b'0')) <= 23
        && ((b[3] - b'0') * 10 + (b[4] - b'0')) <= 59
    {
        return Ok(s.to_owned());
    }
    Err(AppError::validation(format!(
        "invalid {field} {raw:?}; expected HH:MM (00:00-23:59)"
    )))
}

/// Validates a strict 24-hour `HH:MM` wall-clock string (`00:00`–`23:59`).
pub fn validate_time_hhmm(raw: &str) -> Result<String, AppError> {
    validate_time_hhmm_field(raw, "start_time")
}

/// Validates that `requested_ids` is an exact permutation of `existing_ids` (no missing, extra, or duplicate IDs).
pub fn validate_reorder_ids(existing: &[String], requested: &[String]) -> Result<(), AppError> {
    if existing.len() != requested.len() {
        return Err(AppError::validation(
            "stop_ids must match day stops exactly",
        ));
    }
    let set: HashSet<&str> = existing.iter().map(String::as_str).collect();
    let mut seen = HashSet::with_capacity(requested.len());
    for id in requested {
        if !set.contains(id.as_str()) || !seen.insert(id.as_str()) {
            return Err(AppError::validation(
                "stop_ids contains invalid or duplicate ID",
            ));
        }
    }
    Ok(())
}

fn validate_stop_fields(
    start_time: Option<String>,
    duration_min: Option<i64>,
    travel_mode_to_next: Option<TravelMode>,
    notes: Option<String>,
) -> Result<ValidatedStopFields, AppError> {
    Ok(ValidatedStopFields {
        start_time: start_time.map(|s| validate_time_hhmm(&s)).transpose()?,
        duration_min: validate_positive_duration(duration_min, "duration_min")?,
        travel_mode_to_next,
        notes: validate_bounded_optional_text(notes, "notes", MAX_NOTES_CHARS)?,
    })
}

impl AddDayStopRequest {
    pub fn validate(self) -> Result<(String, Option<i64>, ValidatedStopFields), AppError> {
        let place_id = self.place_id.trim();
        if place_id.is_empty() {
            return Err(AppError::validation("place_id is required"));
        }
        if self.position.is_some_and(|p| p < 0) {
            return Err(AppError::validation("position must be >= 0"));
        }
        let f = validate_stop_fields(
            self.start_time,
            self.duration_min,
            self.travel_mode_to_next,
            self.notes,
        )?;
        Ok((place_id.to_owned(), self.position, f))
    }
}

impl UpdateDayRequest {
    pub fn merge_and_validate(
        self,
        cur: &DayWithStops,
    ) -> Result<(Option<String>, TravelMode, Option<String>), AppError> {
        let t = validate_bounded_optional_text(
            self.title.unwrap_or_else(|| cur.title.clone()),
            "title",
            MAX_DAY_TITLE_CHARS,
        )?;
        let n = validate_bounded_optional_text(
            self.notes.unwrap_or_else(|| cur.notes.clone()),
            "notes",
            MAX_NOTES_CHARS,
        )?;
        Ok((
            t,
            self.default_travel_mode.unwrap_or(cur.default_travel_mode),
            n,
        ))
    }
}

impl UpdateDayStopRequest {
    pub fn merge_and_validate(self, cur: &DayStop) -> Result<ValidatedStopFields, AppError> {
        validate_stop_fields(
            self.start_time.unwrap_or_else(|| cur.start_time.clone()),
            self.duration_min.unwrap_or(cur.duration_min),
            self.travel_mode_to_next.unwrap_or(cur.travel_mode_to_next),
            self.notes.unwrap_or_else(|| cur.notes.clone()),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn is_val<T: std::fmt::Debug>(r: Result<T, AppError>) -> bool {
        matches!(r, Err(AppError::Validation(_)))
    }

    #[test]
    fn unit_travel_mode_and_tristate_patch_deserialization() {
        let modes = [
            (TravelMode::Walk, "walk"),
            (TravelMode::Bike, "bike"),
            (TravelMode::Drive, "drive"),
            (TravelMode::Transit, "transit"),
        ];
        for (m, s) in modes {
            let q = format!("\"{s}\"");
            assert_eq!(
                (serde_json::to_string(&m).unwrap(), m.as_str()),
                (q.clone(), s)
            );
            assert_eq!(serde_json::from_str::<TravelMode>(&q).unwrap(), m);
            assert_eq!(TravelMode::from_db_str(s).unwrap(), m);
        }
        assert_eq!(TravelMode::default(), TravelMode::Walk);
        assert!(serde_json::from_str::<TravelMode>(r#""bus""#).is_err());
        assert!(TravelMode::from_db_str("bus").is_err());

        let om: UpdateDayStopRequest = serde_json::from_str("{}").unwrap();
        assert!(om.start_time.is_none() && om.duration_min.is_none());
        assert!(om.travel_mode_to_next.is_none() && om.notes.is_none());

        let cl_s =
            r#"{"start_time":null,"duration_min":null,"travel_mode_to_next":null,"notes":null}"#;
        let clr: UpdateDayStopRequest = serde_json::from_str(cl_s).unwrap();
        assert!(clr.start_time == Some(None) && clr.duration_min == Some(None));
        assert!(clr.travel_mode_to_next == Some(None) && clr.notes == Some(None));

        let d_s = r#"{"title":null,"notes":null,"default_travel_mode":"bike"}"#;
        let d_clr: UpdateDayRequest = serde_json::from_str(d_s).unwrap();
        assert!(d_clr.title == Some(None) && d_clr.notes == Some(None));
        assert_eq!(d_clr.default_travel_mode, Some(TravelMode::Bike));
    }

    #[test]
    fn unit_validate_time_hhmm_and_reorder_ids_tables() {
        for (raw, exp) in [
            ("00:00", "00:00"),
            ("09:05", "09:05"),
            (" 14:30 ", "14:30"),
            ("23:59", "23:59"),
        ] {
            assert_eq!(validate_time_hhmm(raw).unwrap(), exp);
        }
        let bad_t = [
            "",
            " ",
            "9:05",
            "09:5",
            "24:00",
            "12:60",
            "12:00:00",
            "12-00",
            "-1:00",
            "ab:cd",
            "٠٩:٠٠",
        ];
        for bad in bad_t {
            assert!(is_val(validate_time_hhmm(bad)), "bad={bad:?}");
        }

        let s = |xs: &[&str]| xs.iter().map(|x| (*x).to_owned()).collect::<Vec<_>>();
        assert!(validate_reorder_ids(&s(&[]), &s(&[])).is_ok());
        assert!(validate_reorder_ids(&s(&["a"]), &s(&["a"])).is_ok());
        assert!(validate_reorder_ids(&s(&["a", "b", "c"]), &s(&["c", "a", "b"])).is_ok());
        let bad_r = [
            (vec!["a", "b"], vec!["a"]),
            (vec!["a", "b"], vec!["a", "b", "c"]),
            (vec!["a", "b"], vec!["a", "a"]),
            (vec!["a", "b"], vec!["a", "x"]),
            (vec![], vec!["a"]),
        ];
        for (ex, rq) in bad_r {
            assert!(is_val(validate_reorder_ids(&s(&ex), &s(&rq))));
        }
    }

    #[test]
    fn unit_request_validation_and_bounds() {
        let j_ok = r#"{"place_id":" p1 ","position":0,"start_time":" 08:45 ","duration_min":45,"travel_mode_to_next":"transit","notes":" Ok "}"#;
        let (pid, pos, f) = serde_json::from_str::<AddDayStopRequest>(j_ok)
            .unwrap()
            .validate()
            .unwrap();
        assert!(
            pid == "p1"
                && pos == Some(0)
                && f.start_time.as_deref() == Some("08:45")
                && f.notes.as_deref() == Some("Ok")
        );

        for j in [
            r#"{"place_id":"  "}"#,
            r#"{"place_id":"p1","position":-1}"#,
            r#"{"place_id":"p1","duration_min":0}"#,
            r#"{"place_id":"p1","start_time":""}"#,
        ] {
            assert!(is_val(
                serde_json::from_str::<AddDayStopRequest>(j)
                    .unwrap()
                    .validate()
            ));
        }
        let long = AddDayStopRequest {
            place_id: "p1".into(),
            notes: Some("x".repeat(MAX_NOTES_CHARS + 1)),
            ..Default::default()
        };
        assert!(is_val(long.validate()));
    }
}
