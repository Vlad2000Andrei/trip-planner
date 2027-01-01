use axum::extract::{FromRequest, FromRequestParts, Query, Request};
use axum::http::request::Parts;
use axum::Json;
use serde::de::DeserializeOwned;
use uuid::Uuid;

use crate::error::AppError;

pub mod accommodations;
pub mod days;
pub mod geo;
pub mod health;
pub mod places;
pub mod transports;
pub mod trips;

/// JSON extractor that converts Axum rejections into `AppError::Validation` (`400`).
pub struct ApiJson<T>(pub T);

impl<S, T> FromRequest<S> for ApiJson<T>
where
    T: DeserializeOwned,
    S: Send + Sync,
{
    type Rejection = AppError;

    async fn from_request(req: Request, state: &S) -> Result<Self, Self::Rejection> {
        Json::<T>::from_request(req, state)
            .await
            .map(|Json(val)| Self(val))
            .map_err(|err| AppError::validation(err.body_text()))
    }
}

/// Query extractor that converts Axum rejections into `AppError::Validation` (`400`).
pub struct ApiQuery<T>(pub T);

impl<S, T> FromRequestParts<S> for ApiQuery<T>
where
    T: DeserializeOwned + Send,
    S: Send + Sync,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        Query::<T>::from_request_parts(parts, state)
            .await
            .map(|Query(val)| Self(val))
            .map_err(|err| AppError::validation(err.body_text()))
    }
}

/// Parses and normalizes a path UUID string, returning `400 VALIDATION_ERROR` on invalid input.
pub fn parse_uuid(raw: &str) -> Result<String, AppError> {
    Uuid::parse_str(raw)
        .map(|u| u.hyphenated().to_string())
        .map_err(|_| AppError::validation(format!("invalid UUID {raw:?}")))
}
