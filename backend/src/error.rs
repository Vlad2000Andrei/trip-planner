use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use thiserror::Error;
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct ErrorResponse {
    pub error: ErrorBody,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct ErrorBody {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<serde_json::Value>,
}

#[derive(Debug, Error)]
pub enum AppError {
    #[error("{0}")]
    Validation(String),
    #[error("{0}")]
    NotFound(String),
    #[error("{message}")]
    Conflict {
        code: String,
        message: String,
        details: Option<serde_json::Value>,
    },
    #[error("{0}")]
    BadGateway(String),
    #[error("{0}")]
    ServiceUnavailable(String),
    #[error("internal error: {0}")]
    Internal(String),
}

impl AppError {
    pub fn validation(message: impl Into<String>) -> Self {
        Self::Validation(message.into())
    }
    pub fn not_found(message: impl Into<String>) -> Self {
        Self::NotFound(message.into())
    }
    pub fn conflict(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::Conflict {
            code: code.into(),
            message: message.into(),
            details: None,
        }
    }
    pub fn conflict_with_details(
        code: impl Into<String>,
        message: impl Into<String>,
        details: serde_json::Value,
    ) -> Self {
        Self::Conflict {
            code: code.into(),
            message: message.into(),
            details: Some(details),
        }
    }
    pub fn bad_gateway(message: impl Into<String>) -> Self {
        Self::BadGateway(message.into())
    }
    pub fn service_unavailable(message: impl Into<String>) -> Self {
        Self::ServiceUnavailable(message.into())
    }
    pub fn internal(message: impl Into<String>) -> Self {
        Self::Internal(message.into())
    }
}

impl From<sqlx::Error> for AppError {
    fn from(err: sqlx::Error) -> Self {
        Self::Internal(err.to_string())
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, code, message, details) = match self {
            Self::Validation(msg) => (
                StatusCode::BAD_REQUEST,
                "VALIDATION_ERROR".to_owned(),
                msg,
                None,
            ),
            Self::NotFound(msg) => (StatusCode::NOT_FOUND, "NOT_FOUND".to_owned(), msg, None),
            Self::Conflict {
                code,
                message,
                details,
            } => (StatusCode::CONFLICT, code, message, details),
            Self::BadGateway(msg) => {
                tracing::warn!(error = %msg, "upstream bad gateway");
                (StatusCode::BAD_GATEWAY, "BAD_GATEWAY".to_owned(), msg, None)
            }
            Self::ServiceUnavailable(msg) => {
                tracing::warn!(error = %msg, "service unavailable");
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    "SERVICE_UNAVAILABLE".to_owned(),
                    msg,
                    None,
                )
            }
            Self::Internal(detail) => {
                tracing::error!(error = %detail, "internal server error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "INTERNAL_ERROR".to_owned(),
                    "Internal server error".to_owned(),
                    None,
                )
            }
        };
        (
            status,
            Json(ErrorResponse {
                error: ErrorBody {
                    code,
                    message,
                    details,
                },
            }),
        )
            .into_response()
    }
}

#[cfg(test)]
mod tests {
    use axum::http::header;
    use http_body_util::BodyExt;
    use serde_json::json;

    use super::*;

    async fn decode(err: AppError) -> (StatusCode, Option<String>, serde_json::Value) {
        let resp = err.into_response();
        let status = resp.status();
        let ct = resp
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(ToOwned::to_owned);
        let bytes = resp.into_body().collect().await.unwrap().to_bytes();
        (status, ct, serde_json::from_slice(&bytes).unwrap())
    }

    #[tokio::test]
    async fn error_variants_map_to_expected_status_and_envelope() {
        let cases = [
            (
                AppError::validation("bad input"),
                StatusCode::BAD_REQUEST,
                json!({ "error": { "code": "VALIDATION_ERROR", "message": "bad input" } }),
            ),
            (
                AppError::not_found("missing"),
                StatusCode::NOT_FOUND,
                json!({ "error": { "code": "NOT_FOUND", "message": "missing" } }),
            ),
            (
                AppError::conflict("PLACE_ALREADY_SCHEDULED", "duplicate"),
                StatusCode::CONFLICT,
                json!({ "error": { "code": "PLACE_ALREADY_SCHEDULED", "message": "duplicate" } }),
            ),
            (
                AppError::conflict_with_details(
                    "DAY_HAS_STOPS",
                    "cannot shrink",
                    json!({ "affected_days": ["2026-06-05"] }),
                ),
                StatusCode::CONFLICT,
                json!({ "error": { "code": "DAY_HAS_STOPS", "message": "cannot shrink", "details": { "affected_days": ["2026-06-05"] } } }),
            ),
            (
                AppError::bad_gateway("upstream down"),
                StatusCode::BAD_GATEWAY,
                json!({ "error": { "code": "BAD_GATEWAY", "message": "upstream down" } }),
            ),
            (
                AppError::service_unavailable("db down"),
                StatusCode::SERVICE_UNAVAILABLE,
                json!({ "error": { "code": "SERVICE_UNAVAILABLE", "message": "db down" } }),
            ),
            (
                AppError::internal("SELECT secret FROM trips failed"),
                StatusCode::INTERNAL_SERVER_ERROR,
                json!({ "error": { "code": "INTERNAL_ERROR", "message": "Internal server error" } }),
            ),
        ];
        for (err, expected_status, expected_body) in cases {
            let (status, ct, body) = decode(err).await;
            assert_eq!(status, expected_status);
            assert!(
                ct.as_deref().unwrap_or("").starts_with("application/json"),
                "ct={ct:?}"
            );
            assert_eq!(body, expected_body);
        }
    }

    #[tokio::test]
    async fn sqlx_error_never_leaks_sql_internals() {
        let (status, _, body) =
            decode(sqlx::Error::ColumnNotFound("secret_col_xyz".to_owned()).into()).await;
        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert!(!body.to_string().contains("secret_col_xyz"));
        assert_eq!(
            body,
            json!({ "error": { "code": "INTERNAL_ERROR", "message": "Internal server error" } })
        );
    }
}
