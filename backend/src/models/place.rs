use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::error::AppError;
use crate::models::{deserialize_nullable_option, normalize_optional_text, validate_coord_pair};

pub const MAX_PLACE_NAME_CHARS: usize = 200;

macro_rules! db_enum {
    ($vis:vis enum $name:ident $(default $def:ident)? { $($var:ident => $str:literal),+ $(,)? }, $col:literal) => {
        #[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
        #[serde(rename_all = "snake_case")]
        $vis enum $name { $($var),+ }
        $(impl Default for $name { fn default() -> Self { Self::$def } })?
        impl $name {
            pub fn as_str(self) -> &'static str {
                match self { $(Self::$var => $str),+ }
            }
            pub fn from_db_str(raw: &str) -> Result<Self, AppError> {
                match raw {
                    $($str => Ok(Self::$var),)+
                    _ => Err(AppError::internal(format!(concat!("corrupt ", $col, " {:?}"), raw))),
                }
            }
        }
    };
}

db_enum!(pub enum PlaceCategory { Food => "food", Coffee => "coffee", Drinks => "drinks", Activity => "activity", Other => "other" }, "places.category");
db_enum!(pub enum PlacePriority default Idea { MustDo => "must_do", Idea => "idea", Backup => "backup" }, "places.priority");
db_enum!(pub enum PlaceStatus default Shortlist { Shortlist => "shortlist", Visited => "visited", Skipped => "skipped" }, "places.status");

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
pub struct ScheduledDayRef {
    pub day_id: String,
    pub date: String,
    pub day_number: i64,
    pub stop_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct Place {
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
    pub scheduled_days: Vec<ScheduledDayRef>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct CreatePlaceRequest {
    pub name: String,
    pub category: PlaceCategory,
    pub priority: Option<PlacePriority>,
    pub status: Option<PlaceStatus>,
    pub lat: f64,
    pub lng: f64,
    pub address: Option<String>,
    pub neighborhood: Option<String>,
    pub url: Option<String>,
    pub estimated_duration_min: Option<i64>,
    #[serde(default)]
    pub tags: Vec<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct UpdatePlaceRequest {
    pub name: Option<String>,
    pub category: Option<PlaceCategory>,
    pub priority: Option<PlacePriority>,
    pub status: Option<PlaceStatus>,
    pub lat: Option<f64>,
    pub lng: Option<f64>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub address: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub neighborhood: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub url: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<i64>)]
    pub estimated_duration_min: Option<Option<i64>>,
    pub tags: Option<Vec<String>>,
    #[serde(default, deserialize_with = "deserialize_nullable_option")]
    #[schema(value_type = Option<String>)]
    pub notes: Option<Option<String>>,
}

#[derive(Debug, Clone, Default, Deserialize, PartialEq, Eq, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct PlaceFilter {
    pub category: Option<PlaceCategory>,
    pub priority: Option<PlacePriority>,
    pub status: Option<PlaceStatus>,
    pub unscheduled: Option<bool>,
    pub q: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ValidatedPlaceFields {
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
}

pub fn validate_place_name(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > MAX_PLACE_NAME_CHARS {
        return Err(AppError::validation(format!(
            "name must be 1..={MAX_PLACE_NAME_CHARS} characters"
        )));
    }
    Ok(trimmed.to_owned())
}

pub fn validate_place_coords(lat: f64, lng: f64) -> Result<(f64, f64), AppError> {
    validate_coord_pair(Some(lat), Some(lng), "lat", "lng")?
        .ok_or_else(|| AppError::validation("lat and lng are required"))
}

pub fn validate_place_url(raw: Option<String>) -> Result<Option<String>, AppError> {
    let Some(raw_url) = raw else { return Ok(None) };
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return Err(AppError::validation("url cannot be empty"));
    }
    let parsed = url::Url::parse(trimmed).map_err(|_| AppError::validation("invalid url"))?;
    let ok = matches!(parsed.scheme(), "http" | "https")
        && parsed.host_str().is_some_and(|h| !h.is_empty())
        && parsed.username().is_empty()
        && parsed.password().is_none();
    if !ok {
        return Err(AppError::validation(
            "url must be a valid http:// or https:// URL without credentials",
        ));
    }
    Ok(Some(trimmed.to_owned()))
}

pub fn validate_duration_min(raw: Option<i64>) -> Result<Option<i64>, AppError> {
    match raw {
        None => Ok(None),
        Some(m) if m > 0 => Ok(Some(m)),
        Some(_) => Err(AppError::validation(
            "estimated_duration_min must be greater than 0",
        )),
    }
}

/// Trims tags, drops empty strings, and deduplicates case-insensitively while preserving order.
pub fn normalize_tags(raw: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(raw.len());
    for tag in raw {
        let t = tag.trim();
        if !t.is_empty() && seen.insert(t.to_lowercase()) {
            out.push(t.to_owned());
        }
    }
    out
}

/// Escapes SQLite `LIKE` wildcards (`\`, `%`, `_`) for use with `ESCAPE '\'`.
pub fn escape_like_pattern(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

impl CreatePlaceRequest {
    pub fn validate(self) -> Result<ValidatedPlaceFields, AppError> {
        let (lat, lng) = validate_place_coords(self.lat, self.lng)?;
        Ok(ValidatedPlaceFields {
            name: validate_place_name(&self.name)?,
            category: self.category,
            priority: self.priority.unwrap_or_default(),
            status: self.status.unwrap_or_default(),
            lat,
            lng,
            address: normalize_optional_text(self.address),
            neighborhood: normalize_optional_text(self.neighborhood),
            url: validate_place_url(self.url)?,
            estimated_duration_min: validate_duration_min(self.estimated_duration_min)?,
            tags: normalize_tags(self.tags),
            notes: normalize_optional_text(self.notes),
        })
    }
}

impl UpdatePlaceRequest {
    pub fn merge_and_validate(self, cur: &Place) -> Result<ValidatedPlaceFields, AppError> {
        CreatePlaceRequest {
            name: self.name.unwrap_or_else(|| cur.name.clone()),
            category: self.category.unwrap_or(cur.category),
            priority: Some(self.priority.unwrap_or(cur.priority)),
            status: Some(self.status.unwrap_or(cur.status)),
            lat: self.lat.unwrap_or(cur.lat),
            lng: self.lng.unwrap_or(cur.lng),
            address: self.address.unwrap_or_else(|| cur.address.clone()),
            neighborhood: self
                .neighborhood
                .unwrap_or_else(|| cur.neighborhood.clone()),
            url: self.url.unwrap_or_else(|| cur.url.clone()),
            estimated_duration_min: self
                .estimated_duration_min
                .unwrap_or(cur.estimated_duration_min),
            tags: self.tags.unwrap_or_else(|| cur.tags.clone()),
            notes: self.notes.unwrap_or_else(|| cur.notes.clone()),
        }
        .validate()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn is_val<T: std::fmt::Debug>(r: Result<T, AppError>) -> bool {
        matches!(r, Err(AppError::Validation(_)))
    }

    #[test]
    fn unit_place_enums_serde_db_roundtrip_and_tristate_patch() {
        let cats = [
            (PlaceCategory::Food, "food"),
            (PlaceCategory::Coffee, "coffee"),
            (PlaceCategory::Drinks, "drinks"),
            (PlaceCategory::Activity, "activity"),
            (PlaceCategory::Other, "other"),
        ];
        for (v, s) in cats {
            let j = serde_json::to_string(&v).unwrap();
            assert_eq!((j.as_str(), v.as_str()), (format!("\"{s}\"").as_str(), s));
            assert_eq!(serde_json::from_str::<PlaceCategory>(&j).unwrap(), v);
            assert_eq!(PlaceCategory::from_db_str(s).unwrap(), v);
        }
        assert!(serde_json::from_str::<PlaceCategory>(r#""lodging""#).is_err());
        assert!(PlaceCategory::from_db_str("lodging").is_err());

        for (v, s) in [
            (PlacePriority::MustDo, "must_do"),
            (PlacePriority::Idea, "idea"),
            (PlacePriority::Backup, "backup"),
        ] {
            assert_eq!(serde_json::to_string(&v).unwrap(), format!("\"{s}\""));
            assert_eq!(PlacePriority::from_db_str(s).unwrap(), v);
        }
        assert_eq!(PlacePriority::default(), PlacePriority::Idea);
        assert!(PlacePriority::from_db_str("x").is_err());

        for (v, s) in [
            (PlaceStatus::Shortlist, "shortlist"),
            (PlaceStatus::Visited, "visited"),
            (PlaceStatus::Skipped, "skipped"),
        ] {
            assert_eq!(serde_json::to_string(&v).unwrap(), format!("\"{s}\""));
            assert_eq!(PlaceStatus::from_db_str(s).unwrap(), v);
        }
        assert_eq!(PlaceStatus::default(), PlaceStatus::Shortlist);
        assert!(PlaceStatus::from_db_str("x").is_err());

        let om: UpdatePlaceRequest = serde_json::from_str(r#"{"name":"Kissa"}"#).unwrap();
        assert_eq!(om.name.as_deref(), Some("Kissa"));
        assert!(om.url.is_none() && om.estimated_duration_min.is_none());

        let clr: UpdatePlaceRequest = serde_json::from_str(
            r#"{"address":null,"neighborhood":null,"url":null,"estimated_duration_min":null,"notes":null,"lat":35.0}"#,
        )
        .unwrap();
        assert!(clr.address == Some(None) && clr.neighborhood == Some(None));
        assert!(clr.url == Some(None) && clr.estimated_duration_min == Some(None));
        assert!(clr.notes == Some(None) && clr.lat == Some(35.0) && clr.lng.is_none());
    }

    #[test]
    fn unit_validates_name_coords_url_duration_tags_and_like_escape() {
        assert_eq!(validate_place_name("  Nishiki  ").unwrap(), "Nishiki");
        assert_eq!(validate_place_name(&"a".repeat(200)).unwrap().len(), 200);
        for bad in ["", "   ", "\n\t", &"x".repeat(201)] {
            assert!(is_val(validate_place_name(bad)));
        }

        assert_eq!(validate_place_coords(-90.0, 180.0).unwrap(), (-90.0, 180.0));
        let bad_coords = [
            (-90.1, 0.0),
            (90.1, 0.0),
            (0.0, -180.1),
            (0.0, 180.1),
            (f64::NAN, 0.0),
            (0.0, f64::INFINITY),
        ];
        for (la, ln) in bad_coords {
            assert!(is_val(validate_place_coords(la, ln)));
        }

        assert_eq!(validate_place_url(None).unwrap(), None);
        let u1 = validate_place_url(Some("  https://example.com/m?a=1  ".into())).unwrap();
        let u2 = validate_place_url(Some("http://localhost:8080/s".into())).unwrap();
        assert_eq!(
            (u1.as_deref(), u2.as_deref()),
            (
                Some("https://example.com/m?a=1"),
                Some("http://localhost:8080/s")
            )
        );
        let bad_urls = [
            "",
            "   ",
            "example.com",
            "/rel",
            "ftp://a.com",
            "javascript:alert(1)",
            "https://",
            "https://u:p@a.com",
            "http://u@a.com",
        ];
        for bad in bad_urls {
            assert!(is_val(validate_place_url(Some(bad.into()))), "url={bad:?}");
        }

        assert!(
            validate_duration_min(None).unwrap().is_none()
                && validate_duration_min(Some(1)).unwrap() == Some(1)
        );
        for bad in [0, -1, -120] {
            assert!(is_val(validate_duration_min(Some(bad))));
        }

        let raw = [
            "  Rainy-Day  ",
            "",
            "   ",
            "book-ahead",
            "rainy-day",
            "CASH-ONLY",
            "Book-Ahead",
        ];
        let tags = normalize_tags(raw.into_iter().map(str::to_owned).collect());
        assert_eq!(tags, vec!["Rainy-Day", "book-ahead", "CASH-ONLY"]);
        assert_eq!(escape_like_pattern(r"100%_cafe\bar"), r"100\%\_cafe\\bar");
    }
}
