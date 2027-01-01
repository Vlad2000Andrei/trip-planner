use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use utoipa::ToSchema;

use crate::error::AppError;
use crate::models::trip::parse_strict_date;
use crate::models::{
    deserialize_nullable_option, validate_bounded_optional_text, validate_coord_pair,
    validate_http_url, validate_required_text, validate_time_hhmm_field,
};

pub const MAX_ACCOMMODATION_NAME_CHARS: usize = 200;
pub const MAX_ADDRESS_CHARS: usize = 500;
pub const MAX_BOOKING_REF_CHARS: usize = 100;
pub const MAX_URL_CHARS: usize = 2048;
pub const MAX_NOTES_CHARS: usize = 2000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, FromRow, ToSchema)]
pub struct Accommodation {
    pub id: String,
    pub trip_id: String,
    pub name: String,
    pub address: Option<String>,
    pub lat: Option<f64>,
    pub lng: Option<f64>,
    pub check_in_date: String,
    pub check_in_time: Option<String>,
    pub check_out_date: String,
    pub check_out_time: Option<String>,
    pub booking_ref: Option<String>,
    pub url: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct DayStayingAccommodation {
    #[serde(flatten)]
    pub accommodation: Accommodation,
    pub is_check_in: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct CreateAccommodationRequest {
    pub name: String,
    pub address: Option<String>,
    pub lat: Option<f64>,
    pub lng: Option<f64>,
    pub check_in_date: String,
    pub check_in_time: Option<String>,
    pub check_out_date: String,
    pub check_out_time: Option<String>,
    pub booking_ref: Option<String>,
    pub url: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct UpdateAccommodationRequest {
    pub name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub address: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<f64>)]
    pub lat: Option<Option<f64>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<f64>)]
    pub lng: Option<Option<f64>>,
    pub check_in_date: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub check_in_time: Option<Option<String>>,
    pub check_out_date: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub check_out_time: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub booking_ref: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub url: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub notes: Option<Option<String>>,
}

impl CreateAccommodationRequest {
    pub fn validate(self) -> Result<Self, AppError> {
        let ci = parse_strict_date(&self.check_in_date)?;
        let co = parse_strict_date(&self.check_out_date)?;
        if co < ci {
            return Err(AppError::validation(
                "check_out_date must be >= check_in_date",
            ));
        }
        let coords = validate_coord_pair(self.lat, self.lng, "lat", "lng")?;
        let url = validate_http_url(self.url, "url")?;
        if url
            .as_ref()
            .is_some_and(|u| u.chars().count() > MAX_URL_CHARS)
        {
            return Err(AppError::validation(format!(
                "url must be <= {MAX_URL_CHARS} characters"
            )));
        }
        Ok(Self {
            name: validate_required_text(&self.name, "name", MAX_ACCOMMODATION_NAME_CHARS)?,
            address: validate_bounded_optional_text(self.address, "address", MAX_ADDRESS_CHARS)?,
            lat: coords.map(|(la, _)| la),
            lng: coords.map(|(_, ln)| ln),
            check_in_date: ci.format("%Y-%m-%d").to_string(),
            check_in_time: self
                .check_in_time
                .map(|t| validate_time_hhmm_field(&t, "check_in_time"))
                .transpose()?,
            check_out_date: co.format("%Y-%m-%d").to_string(),
            check_out_time: self
                .check_out_time
                .map(|t| validate_time_hhmm_field(&t, "check_out_time"))
                .transpose()?,
            booking_ref: validate_bounded_optional_text(
                self.booking_ref,
                "booking_ref",
                MAX_BOOKING_REF_CHARS,
            )?,
            url,
            notes: validate_bounded_optional_text(self.notes, "notes", MAX_NOTES_CHARS)?,
        })
    }
}

impl UpdateAccommodationRequest {
    pub fn merge_and_validate(
        self,
        cur: &Accommodation,
    ) -> Result<CreateAccommodationRequest, AppError> {
        CreateAccommodationRequest {
            name: self.name.unwrap_or_else(|| cur.name.clone()),
            address: self.address.unwrap_or_else(|| cur.address.clone()),
            lat: self.lat.unwrap_or(cur.lat),
            lng: self.lng.unwrap_or(cur.lng),
            check_in_date: self
                .check_in_date
                .unwrap_or_else(|| cur.check_in_date.clone()),
            check_in_time: self
                .check_in_time
                .unwrap_or_else(|| cur.check_in_time.clone()),
            check_out_date: self
                .check_out_date
                .unwrap_or_else(|| cur.check_out_date.clone()),
            check_out_time: self
                .check_out_time
                .unwrap_or_else(|| cur.check_out_time.clone()),
            booking_ref: self.booking_ref.unwrap_or_else(|| cur.booking_ref.clone()),
            url: self.url.unwrap_or_else(|| cur.url.clone()),
            notes: self.notes.unwrap_or_else(|| cur.notes.clone()),
        }
        .validate()
    }
}

/// Dynamically matches trip accommodations to a day (`YYYY-MM-DD`) into staying and check-out lists.
pub fn link_accommodations_to_day(
    day_date: &str,
    accommodations: &[Accommodation],
) -> (Vec<DayStayingAccommodation>, Vec<Accommodation>) {
    let mut staying = Vec::new();
    let mut check_outs = Vec::new();
    for acc in accommodations {
        if acc.check_in_date.as_str() <= day_date && day_date < acc.check_out_date.as_str() {
            staying.push(DayStayingAccommodation {
                is_check_in: acc.check_in_date == day_date,
                accommodation: acc.clone(),
            });
        }
        if acc.check_out_date == day_date {
            check_outs.push(acc.clone());
        }
    }
    (staying, check_outs)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn stay(id: &str, ci: &str, co: &str) -> Accommodation {
        let j = format!(
            r#"{{"id":"{id}","trip_id":"t1","name":"{id}","lat":35.0,"lng":135.7,"check_in_date":"{ci}","check_in_time":"15:00","check_out_date":"{co}","check_out_time":"11:00","created_at":"t","updated_at":"t"}}"#
        );
        serde_json::from_str(&j).unwrap()
    }

    #[test]
    fn unit_link_accommodations_to_day_matrix() {
        type Case<'a> = (&'a str, &'a [(&'a str, bool)], &'a [&'a str]);
        let list = [
            stay("a", "2026-10-12", "2026-10-15"),
            stay("b", "2026-10-13", "2026-10-13"),
            stay("c", "2026-10-15", "2026-10-17"),
            stay("d", "2026-10-13", "2026-10-14"),
        ];
        let cases: &[Case<'_>] = &[
            ("2026-10-11", &[], &[]),
            ("2026-10-12", &[("a", true)], &[]),
            ("2026-10-13", &[("a", false), ("d", true)], &["b"]),
            ("2026-10-14", &[("a", false)], &["d"]),
            ("2026-10-15", &[("c", true)], &["a"]),
            ("2026-10-16", &[("c", false)], &[]),
            ("2026-10-17", &[], &["c"]),
        ];
        for (date, exp_stay, exp_out) in cases {
            let (s, o) = link_accommodations_to_day(date, &list);
            let gs: Vec<_> = s
                .iter()
                .map(|x| (&*x.accommodation.id, x.is_check_in))
                .collect();
            let go: Vec<_> = o.iter().map(|x| &*x.id).collect();
            assert_eq!((gs, go), (exp_stay.to_vec(), exp_out.to_vec()), "{date}");
        }
    }

    #[test]
    fn unit_accommodation_validation_and_tristate_patch() {
        let j = r#"{"name":"  Ace Hotel  ","address":"  Nakagyo  ","lat":35.008,"lng":135.76,"check_in_date":" 2026-10-12 ","check_in_time":" 15:00 ","check_out_date":" 2026-10-15 ","check_out_time":" 11:00 ","booking_ref":"  ACE-1  ","url":" https://ace.com ","notes":"  Late  "}"#;
        let base: CreateAccommodationRequest = serde_json::from_str(j).unwrap();
        let ok = base.clone().validate().unwrap();
        assert_eq!(
            (&*ok.name, &*ok.check_in_date, &*ok.check_out_date),
            ("Ace Hotel", "2026-10-12", "2026-10-15")
        );
        assert_eq!(
            (
                ok.check_in_time.as_deref(),
                ok.booking_ref.as_deref(),
                ok.lat,
                ok.lng
            ),
            (Some("15:00"), Some("ACE-1"), Some(35.008), Some(135.76))
        );

        let mut same = base.clone();
        (same.check_out_date, same.lat, same.lng) = ("2026-10-12".into(), None, None);
        assert!(same.validate().is_ok());

        for (k, v) in [
            ("name", json!("   ")),
            ("name", json!("x".repeat(MAX_ACCOMMODATION_NAME_CHARS + 1))),
            ("check_in_date", json!("2026-10-1")),
            ("check_out_date", json!("2026-02-30")),
            ("check_out_date", json!("2026-10-11")),
            ("check_in_time", json!("24:00")),
            ("check_out_time", json!("")),
            ("lat", json!(null)),
            ("lng", json!(null)),
            ("lat", json!(91.0)),
            ("lng", json!(-181.0)),
            ("url", json!("ftp://bad.com")),
            ("url", json!("")),
            (
                "url",
                json!(format!("https://a.com/{}", "x".repeat(MAX_URL_CHARS))),
            ),
            ("address", json!("x".repeat(MAX_ADDRESS_CHARS + 1))),
            ("booking_ref", json!("x".repeat(MAX_BOOKING_REF_CHARS + 1))),
            ("notes", json!("x".repeat(MAX_NOTES_CHARS + 1))),
        ] {
            let mut m = serde_json::to_value(&base).unwrap();
            m[k] = v;
            let r: CreateAccommodationRequest = serde_json::from_value(m).unwrap();
            assert!(matches!(r.validate(), Err(AppError::Validation(_))), "{k}");
        }

        let cur = stay("a1", "2026-10-12", "2026-10-15");
        let clr = r#"{"address":null,"lat":null,"lng":null,"check_in_time":null,"check_out_time":null,"booking_ref":null,"url":null,"notes":null}"#;
        let merged = serde_json::from_str::<UpdateAccommodationRequest>(clr)
            .unwrap()
            .merge_and_validate(&cur)
            .unwrap();
        assert!(merged.lat.is_none() && merged.lng.is_none() && merged.check_in_time.is_none());
        for bad in [
            r#"{"check_out_date":"2026-10-11"}"#,
            r#"{"check_in_date":"2026-10-16"}"#,
            r#"{"lat":null}"#,
            r#"{"lng":null}"#,
        ] {
            assert!(
                matches!(
                    serde_json::from_str::<UpdateAccommodationRequest>(bad)
                        .unwrap()
                        .merge_and_validate(&cur),
                    Err(AppError::Validation(_))
                ),
                "{bad}"
            );
        }
    }
}
