use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use utoipa::ToSchema;

use crate::error::AppError;
use crate::models::day::validate_time_hhmm_field;
use crate::models::trip::{parse_strict_date, validate_title};
use crate::models::{
    db_enum, deserialize_nullable_option, validate_bounded_optional_text, validate_coord_pair,
};

pub const MAX_CARRIER_CHARS: usize = 200;
pub const MAX_REF_CHARS: usize = 100;
pub const MAX_LOCATION_CHARS: usize = 500;
pub const MAX_NOTES_CHARS: usize = 2000;

db_enum!(
    pub enum TransportMode {
        Flight => "flight", Train => "train", Bus => "bus", Ferry => "ferry",
        Car => "car", Taxi => "taxi", Other => "other",
    },
    "transports.mode"
);

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum TransportDayRole {
    Departure,
    Arrival,
    SameDay,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, FromRow, ToSchema)]
pub struct Transport {
    pub id: String,
    pub trip_id: String,
    pub mode: TransportMode,
    pub title: String,
    pub carrier: Option<String>,
    pub reference_number: Option<String>,
    pub booking_ref: Option<String>,
    pub departure_location: Option<String>,
    pub departure_lat: Option<f64>,
    pub departure_lng: Option<f64>,
    pub arrival_location: Option<String>,
    pub arrival_lat: Option<f64>,
    pub arrival_lng: Option<f64>,
    pub departure_date: String,
    pub departure_time: Option<String>,
    pub arrival_date: Option<String>,
    pub arrival_time: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct DayTransport {
    #[serde(flatten)]
    pub transport: Transport,
    pub day_role: TransportDayRole,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct CreateTransportRequest {
    pub mode: TransportMode,
    pub title: String,
    pub carrier: Option<String>,
    pub reference_number: Option<String>,
    pub booking_ref: Option<String>,
    pub departure_location: Option<String>,
    pub departure_lat: Option<f64>,
    pub departure_lng: Option<f64>,
    pub arrival_location: Option<String>,
    pub arrival_lat: Option<f64>,
    pub arrival_lng: Option<f64>,
    pub departure_date: String,
    pub departure_time: Option<String>,
    pub arrival_date: Option<String>,
    pub arrival_time: Option<String>,
    pub notes: Option<String>,
}

macro_rules! patch_transport_request {
    ($($f:ident : $t:ty),* $(,)?) => {
        #[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, ToSchema)]
        pub struct UpdateTransportRequest {
            pub mode: Option<TransportMode>,
            pub title: Option<String>,
            pub departure_date: Option<String>,
            $(
                #[serde(default, deserialize_with = "deserialize_nullable_option")]
                #[schema(value_type = Option<$t>)]
                pub $f: Option<Option<$t>>,
            )*
        }
    };
}

patch_transport_request!(
    carrier: String,
    reference_number: String,
    booking_ref: String,
    departure_location: String,
    departure_lat: f64,
    departure_lng: f64,
    arrival_location: String,
    arrival_lat: f64,
    arrival_lng: f64,
    departure_time: String,
    arrival_date: String,
    arrival_time: String,
    notes: String,
);

impl CreateTransportRequest {
    pub fn validate(self) -> Result<Self, AppError> {
        let dep = parse_strict_date(&self.departure_date)?;
        let arr = self
            .arrival_date
            .map(|d| parse_strict_date(&d))
            .transpose()?;
        if arr.is_some_and(|a| a < dep) {
            return Err(AppError::validation(
                "arrival_date must be >= departure_date",
            ));
        }
        let hhmm = validate_time_hhmm_field;
        let dt = self
            .departure_time
            .map(|t| hhmm(&t, "departure_time"))
            .transpose()?;
        let at = self
            .arrival_time
            .map(|t| hhmm(&t, "arrival_time"))
            .transpose()?;
        if arr == Some(dep) && matches!((&dt, &at), (Some(d), Some(a)) if a < d) {
            return Err(AppError::validation(
                "arrival_time must be >= departure_time on the same date",
            ));
        }
        let cp = validate_coord_pair;
        let dc = cp(
            self.departure_lat,
            self.departure_lng,
            "departure_lat",
            "departure_lng",
        )?;
        let ac = cp(
            self.arrival_lat,
            self.arrival_lng,
            "arrival_lat",
            "arrival_lng",
        )?;
        let b = validate_bounded_optional_text;
        Ok(Self {
            mode: self.mode,
            title: validate_title(&self.title)?,
            carrier: b(self.carrier, "carrier", MAX_CARRIER_CHARS)?,
            reference_number: b(self.reference_number, "reference_number", MAX_REF_CHARS)?,
            booking_ref: b(self.booking_ref, "booking_ref", MAX_REF_CHARS)?,
            departure_location: b(
                self.departure_location,
                "departure_location",
                MAX_LOCATION_CHARS,
            )?,
            departure_lat: dc.map(|x| x.0),
            departure_lng: dc.map(|x| x.1),
            arrival_location: b(
                self.arrival_location,
                "arrival_location",
                MAX_LOCATION_CHARS,
            )?,
            arrival_lat: ac.map(|x| x.0),
            arrival_lng: ac.map(|x| x.1),
            departure_date: dep.format("%Y-%m-%d").to_string(),
            departure_time: dt,
            arrival_date: arr.map(|a| a.format("%Y-%m-%d").to_string()),
            arrival_time: at,
            notes: b(self.notes, "notes", MAX_NOTES_CHARS)?,
        })
    }
}

impl UpdateTransportRequest {
    pub fn merge_and_validate(self, cur: &Transport) -> Result<CreateTransportRequest, AppError> {
        let s = |o: Option<Option<String>>, c: &Option<String>| o.unwrap_or_else(|| c.clone());
        CreateTransportRequest {
            mode: self.mode.unwrap_or(cur.mode),
            title: self.title.unwrap_or_else(|| cur.title.clone()),
            carrier: s(self.carrier, &cur.carrier),
            reference_number: s(self.reference_number, &cur.reference_number),
            booking_ref: s(self.booking_ref, &cur.booking_ref),
            departure_location: s(self.departure_location, &cur.departure_location),
            departure_lat: self.departure_lat.unwrap_or(cur.departure_lat),
            departure_lng: self.departure_lng.unwrap_or(cur.departure_lng),
            arrival_location: s(self.arrival_location, &cur.arrival_location),
            arrival_lat: self.arrival_lat.unwrap_or(cur.arrival_lat),
            arrival_lng: self.arrival_lng.unwrap_or(cur.arrival_lng),
            departure_date: self
                .departure_date
                .unwrap_or_else(|| cur.departure_date.clone()),
            departure_time: s(self.departure_time, &cur.departure_time),
            arrival_date: s(self.arrival_date, &cur.arrival_date),
            arrival_time: s(self.arrival_time, &cur.arrival_time),
            notes: s(self.notes, &cur.notes),
        }
        .validate()
    }
}

/// Dynamically matches trip transports to a day (`YYYY-MM-DD`), tagging `departure`, `arrival`, or `same_day`.
pub fn link_transports_to_day(day_date: &str, transports: &[Transport]) -> Vec<DayTransport> {
    transports
        .iter()
        .filter_map(|t| {
            let role = match (
                t.departure_date == day_date,
                t.arrival_date.as_deref() == Some(day_date),
            ) {
                (true, true) => TransportDayRole::SameDay,
                (true, false) => TransportDayRole::Departure,
                (false, true) => TransportDayRole::Arrival,
                (false, false) => return None,
            };
            Some(DayTransport {
                transport: t.clone(),
                day_role: role,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn leg(id: &str, dep: &str, arr: Option<&str>) -> Transport {
        let a = arr.map_or("null".into(), |d| format!("\"{d}\""));
        let s = format!(
            r#"{{"id":"{id}","trip_id":"t1","mode":"train","title":"{id}","departure_lat":35.68,"departure_lng":139.76,"arrival_lat":34.98,"arrival_lng":135.75,"departure_date":"{dep}","departure_time":"09:00","arrival_date":{a},"arrival_time":"11:15","created_at":"t","updated_at":"t"}}"#
        );
        serde_json::from_str(&s).unwrap()
    }

    fn val_err<T>(r: Result<T, AppError>, msg: &str) {
        assert!(matches!(r, Err(AppError::Validation(_))), "{msg}");
    }

    #[test]
    fn unit_transport_mode_enum_and_day_linking_matrix() {
        for (m, s) in [
            (TransportMode::Flight, "flight"),
            (TransportMode::Train, "train"),
            (TransportMode::Bus, "bus"),
            (TransportMode::Ferry, "ferry"),
            (TransportMode::Car, "car"),
            (TransportMode::Taxi, "taxi"),
            (TransportMode::Other, "other"),
        ] {
            let q = format!("\"{s}\"");
            assert_eq!(
                (serde_json::to_string(&m).unwrap(), m.as_str()),
                (q.clone(), s)
            );
            assert_eq!(serde_json::from_str::<TransportMode>(&q).unwrap(), m);
            assert_eq!(TransportMode::from_db_str(s).unwrap(), m);
        }
        assert!(serde_json::from_str::<TransportMode>(r#""rocket""#).is_err());
        assert!(TransportMode::from_db_str("rocket").is_err());

        let list = [
            leg("same", "2026-10-12", Some("2026-10-12")),
            leg("open", "2026-10-12", None),
            leg("night", "2026-10-12", Some("2026-10-13")),
            leg("multi", "2026-10-13", Some("2026-10-15")),
        ];
        type R = TransportDayRole;
        for (date, exp) in [
            ("2026-10-11", &[][..]),
            (
                "2026-10-12",
                &[
                    ("same", R::SameDay),
                    ("open", R::Departure),
                    ("night", R::Departure),
                ],
            ),
            (
                "2026-10-13",
                &[("night", R::Arrival), ("multi", R::Departure)],
            ),
            ("2026-10-14", &[]),
            ("2026-10-15", &[("multi", R::Arrival)]),
        ] as [(&str, &[(&str, R)]); 5]
        {
            let got = link_transports_to_day(date, &list);
            let pairs: Vec<_> = got.iter().map(|t| (&*t.transport.id, t.day_role)).collect();
            assert_eq!(pairs, exp, "{date}");
        }
    }

    #[test]
    fn unit_transport_validation_and_tristate_patch() {
        let j = r#"{"mode":"train","title":"  Shinkansen  ","carrier":"  JR Central  ","reference_number":"  Nozomi 23  ","booking_ref":"  PNR-9  ","departure_location":"  Tokyo Station  ","departure_lat":35.681,"departure_lng":139.767,"arrival_location":"  Kyoto Station  ","arrival_lat":34.985,"arrival_lng":135.758,"departure_date":" 2026-10-12 ","departure_time":" 09:00 ","arrival_date":" 2026-10-12 ","arrival_time":" 11:15 ","notes":"  Car 7  "}"#;
        let base: CreateTransportRequest = serde_json::from_str(j).unwrap();
        let ok = base.clone().validate().unwrap();
        assert_eq!(
            (&*ok.title, &*ok.departure_date),
            ("Shinkansen", "2026-10-12")
        );
        assert_eq!(ok.arrival_date.as_deref(), Some("2026-10-12"));
        assert_eq!(
            (ok.carrier.as_deref(), ok.booking_ref.as_deref()),
            (Some("JR Central"), Some("PNR-9"))
        );

        let mut open = base.clone();
        open.arrival_date = None;
        (open.departure_time, open.arrival_time) = (Some("23:30".into()), Some("06:15".into()));
        (open.departure_lat, open.departure_lng) = (None, None);
        assert!(open.validate().is_ok());

        for (k, v) in [
            ("title", json!("   ")),
            ("title", json!("x".repeat(201))),
            ("departure_date", json!("2026-10-1")),
            ("arrival_date", json!("2026-02-30")),
            ("arrival_date", json!("")),
            ("arrival_date", json!("2026-10-11")),
            ("departure_time", json!("24:00")),
            ("arrival_time", json!("")),
            ("arrival_time", json!("08:59")),
            ("departure_lat", json!(null)),
            ("departure_lng", json!(null)),
            ("departure_lat", json!(91.0)),
            ("arrival_lat", json!(null)),
            ("arrival_lng", json!(-181.0)),
            ("carrier", json!("x".repeat(201))),
            ("reference_number", json!("x".repeat(101))),
            ("booking_ref", json!("x".repeat(101))),
            ("departure_location", json!("x".repeat(501))),
            ("arrival_location", json!("x".repeat(501))),
            ("notes", json!("x".repeat(2001))),
        ] as [(&str, Value); 20]
        {
            let mut m = serde_json::to_value(&base).unwrap();
            m[k] = v;
            val_err(
                serde_json::from_value::<CreateTransportRequest>(m)
                    .unwrap()
                    .validate(),
                k,
            );
        }

        let cur = leg("t1", "2026-10-12", Some("2026-10-12"));
        let clr = r#"{"carrier":null,"reference_number":null,"booking_ref":null,"departure_location":null,"departure_lat":null,"departure_lng":null,"arrival_location":null,"arrival_lat":null,"arrival_lng":null,"departure_time":null,"arrival_date":null,"arrival_time":null,"notes":null}"#;
        let out = serde_json::from_str::<UpdateTransportRequest>(clr)
            .unwrap()
            .merge_and_validate(&cur)
            .unwrap();
        assert!(out.departure_lat.is_none() && out.arrival_lat.is_none());
        assert!(out.arrival_date.is_none() && out.booking_ref.is_none());
        for bad in [
            r#"{"arrival_date":"2026-10-11"}"#,
            r#"{"departure_date":"2026-10-13"}"#,
            r#"{"arrival_time":"08:59"}"#,
            r#"{"departure_time":"11:16"}"#,
            r#"{"departure_lat":null}"#,
            r#"{"arrival_lng":null}"#,
        ] {
            val_err(
                serde_json::from_str::<UpdateTransportRequest>(bad)
                    .unwrap()
                    .merge_and_validate(&cur),
                bad,
            );
        }
    }
}
