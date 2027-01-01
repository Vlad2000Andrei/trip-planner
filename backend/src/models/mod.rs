use serde::{Deserialize, Deserializer};

use crate::error::AppError;

pub mod accommodation;
pub mod day;
pub mod geo;
pub mod place;
pub mod route;
pub mod transport;
pub mod trip;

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
        impl sqlx::Type<sqlx::Sqlite> for $name {
            fn type_info() -> sqlx::sqlite::SqliteTypeInfo { <String as sqlx::Type<sqlx::Sqlite>>::type_info() }
        }
        impl<'r> sqlx::Decode<'r, sqlx::Sqlite> for $name {
            fn decode(v: sqlx::sqlite::SqliteValueRef<'r>) -> Result<Self, sqlx::error::BoxDynError> {
                Self::from_db_str(&<String as sqlx::Decode<sqlx::Sqlite>>::decode(v)?).map_err(Into::into)
            }
        }
    };
}

pub(crate) use db_enum;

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

/// Trims optional text, collapses blanks to `None`, and enforces a max Unicode char count.
pub fn validate_bounded_optional_text(
    raw: Option<String>,
    field: &str,
    max_chars: usize,
) -> Result<Option<String>, AppError> {
    let normalized = normalize_optional_text(raw);
    if let Some(ref text) = normalized {
        if text.chars().count() > max_chars {
            return Err(AppError::validation(format!(
                "{field} must be <= {max_chars} characters"
            )));
        }
    }
    Ok(normalized)
}

/// Validates an optional positive minute duration (`> 0`).
pub fn validate_positive_duration(raw: Option<i64>, field: &str) -> Result<Option<i64>, AppError> {
    match raw {
        None => Ok(None),
        Some(m) if m > 0 => Ok(Some(m)),
        Some(_) => Err(AppError::validation(format!(
            "{field} must be greater than 0"
        ))),
    }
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
