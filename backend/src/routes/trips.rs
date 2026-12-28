use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use serde::Deserialize;
use utoipa::IntoParams;

use crate::app::AppState;
use crate::error::{AppError, ErrorResponse};
use crate::models::trip::{CreateTripRequest, TripSummary, UpdateTripRequest};
use crate::routes::{parse_uuid, ApiJson, ApiQuery};
use crate::services::trip_service;

#[derive(Debug, Deserialize, Default, PartialEq, Eq, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct UpdateTripQuery {
    #[serde(default)]
    pub force: bool,
}

#[utoipa::path(
    get,
    path = "/api/v1/trips",
    tag = "trips",
    responses(
        (status = 200, description = "List all trips with summary counts", body = [TripSummary]),
        (status = 500, description = "Internal server error", body = ErrorResponse)
    )
)]
pub async fn list_trips(State(state): State<AppState>) -> Result<Json<Vec<TripSummary>>, AppError> {
    Ok(Json(trip_service::list_trips(&state.pool).await?))
}

#[utoipa::path(
    post,
    path = "/api/v1/trips",
    tag = "trips",
    request_body = CreateTripRequest,
    responses(
        (status = 201, description = "Trip created", body = TripSummary),
        (status = 400, description = "Invalid trip payload", body = ErrorResponse)
    )
)]
pub async fn create_trip(
    State(state): State<AppState>,
    ApiJson(req): ApiJson<CreateTripRequest>,
) -> Result<(StatusCode, Json<TripSummary>), AppError> {
    let created = trip_service::create_trip(&state.pool, req).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[utoipa::path(
    get,
    path = "/api/v1/trips/{id}",
    tag = "trips",
    params(("id" = String, Path, description = "Trip UUID", format = "uuid")),
    responses(
        (status = 200, description = "Trip details with summary counts", body = TripSummary),
        (status = 400, description = "Invalid trip UUID", body = ErrorResponse),
        (status = 404, description = "Trip not found", body = ErrorResponse)
    )
)]
pub async fn get_trip(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<TripSummary>, AppError> {
    let id = parse_uuid(&id)?;
    Ok(Json(trip_service::get_trip(&state.pool, &id).await?))
}

#[utoipa::path(
    patch,
    path = "/api/v1/trips/{id}",
    tag = "trips",
    params(
        ("id" = String, Path, description = "Trip UUID", format = "uuid"),
        UpdateTripQuery
    ),
    request_body = UpdateTripRequest,
    responses(
        (status = 200, description = "Trip updated", body = TripSummary),
        (status = 400, description = "Invalid trip UUID, query parameter, or payload", body = ErrorResponse),
        (status = 404, description = "Trip not found", body = ErrorResponse),
        (status = 409, description = "Date change would drop days that still have stops", body = ErrorResponse)
    )
)]
pub async fn update_trip(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiQuery(query): ApiQuery<UpdateTripQuery>,
    ApiJson(req): ApiJson<UpdateTripRequest>,
) -> Result<Json<TripSummary>, AppError> {
    let id = parse_uuid(&id)?;
    Ok(Json(
        trip_service::update_trip(&state.pool, &id, req, query.force).await?,
    ))
}

#[utoipa::path(
    delete,
    path = "/api/v1/trips/{id}",
    tag = "trips",
    params(("id" = String, Path, description = "Trip UUID", format = "uuid")),
    responses(
        (status = 204, description = "Trip deleted"),
        (status = 400, description = "Invalid trip UUID", body = ErrorResponse),
        (status = 404, description = "Trip not found", body = ErrorResponse)
    )
)]
pub async fn delete_trip(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, AppError> {
    let id = parse_uuid(&id)?;
    trip_service::delete_trip(&state.pool, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use axum::body::Body;
    use axum::extract::Query;
    use axum::http::{header, Method, Request, StatusCode, Uri};
    use axum::response::IntoResponse;
    use http_body_util::BodyExt;
    use serde_json::{json, Value};
    use tower::ServiceExt;

    use super::*;
    use crate::app::test_support::TestApp;

    async fn send_raw(
        router: axum::Router,
        method: Method,
        uri: &str,
        content_type: Option<&str>,
        body: &str,
    ) -> (StatusCode, String, Value) {
        let mut builder = Request::builder().method(method).uri(uri);
        if let Some(ct) = content_type {
            builder = builder.header(header::CONTENT_TYPE, ct);
        }
        let resp = router
            .oneshot(builder.body(Body::from(body.to_owned())).unwrap())
            .await
            .unwrap();
        let status = resp.status();
        let ct = resp
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_owned();
        let bytes = resp.into_body().collect().await.unwrap().to_bytes();
        let json = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, ct, json)
    }

    #[test]
    fn unit_query_param_force_and_uuid_parsing_and_error_mapping() {
        let omitted: Query<UpdateTripQuery> =
            Query::try_from_uri(&"/trips/123".parse::<Uri>().unwrap()).unwrap();
        assert!(!omitted.0.force);

        let f_false: Query<UpdateTripQuery> =
            Query::try_from_uri(&"/trips/123?force=false".parse::<Uri>().unwrap()).unwrap();
        assert!(!f_false.0.force);

        let f_true: Query<UpdateTripQuery> =
            Query::try_from_uri(&"/trips/123?force=true".parse::<Uri>().unwrap()).unwrap();
        assert!(f_true.0.force);

        for bad in ["?force=yes", "?force=1", "?force="] {
            let uri: Uri = format!("/trips/123{bad}").parse().unwrap();
            assert!(
                Query::<UpdateTripQuery>::try_from_uri(&uri).is_err(),
                "expected error for {bad}"
            );
        }

        let upper = "550E8400-E29B-41D4-A716-446655440000";
        assert_eq!(
            parse_uuid(upper).unwrap(),
            "550e8400-e29b-41d4-a716-446655440000"
        );
        for bad in ["", "not-a-uuid", "12345", "550e8400-e29b-41d4-a716"] {
            assert!(matches!(parse_uuid(bad), Err(AppError::Validation(_))));
        }

        let conflict = AppError::conflict_with_details(
            "DAY_HAS_STOPS",
            "cannot shrink",
            json!({ "affected_days": [{ "day_id": "d1", "date": "2026-07-03", "stop_count": 1 }] }),
        )
        .into_response();
        assert_eq!(conflict.status(), StatusCode::CONFLICT);
        assert_eq!(
            AppError::validation("bad").into_response().status(),
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            AppError::not_found("missing").into_response().status(),
            StatusCode::NOT_FOUND
        );
    }

    async fn assert_bad(
        router: &axum::Router,
        method: Method,
        uri: &str,
        ct_hdr: Option<&str>,
        body: &str,
    ) {
        let (st, ct, json) = send_raw(router.clone(), method.clone(), uri, ct_hdr, body).await;
        assert_eq!(st, StatusCode::BAD_REQUEST, "{method} {uri} body={body}");
        assert!(ct.starts_with("application/json"), "ct={ct}");
        assert_eq!(json["error"]["code"], "VALIDATION_ERROR");
    }

    #[tokio::test]
    async fn component_malformed_uuid_json_and_query_return_400_error_envelope() {
        let app = TestApp::new().await;
        let valid_id = "550e8400-e29b-41d4-a716-446655440000";
        let json_ct = Some("application/json");
        let patch_url = format!("/api/v1/trips/{valid_id}");

        assert_bad(
            &app.router,
            Method::GET,
            "/api/v1/trips/not-a-uuid",
            json_ct,
            "",
        )
        .await;
        assert_bad(
            &app.router,
            Method::PATCH,
            "/api/v1/trips/not-a-uuid",
            json_ct,
            r#"{"title":"X"}"#,
        )
        .await;
        assert_bad(
            &app.router,
            Method::DELETE,
            "/api/v1/trips/not-a-uuid",
            json_ct,
            "",
        )
        .await;

        assert_bad(&app.router, Method::POST, "/api/v1/trips", json_ct, "{bad").await;
        assert_bad(
            &app.router,
            Method::POST,
            "/api/v1/trips",
            json_ct,
            r#"{"title":123}"#,
        )
        .await;
        assert_bad(&app.router, Method::POST, "/api/v1/trips", json_ct, "{}").await;
        assert_bad(
            &app.router,
            Method::POST,
            "/api/v1/trips",
            Some("text/plain"),
            r#"{"title":"Tokyo"}"#,
        )
        .await;
        assert_bad(
            &app.router,
            Method::POST,
            "/api/v1/trips",
            None,
            r#"{"title":"Tokyo"}"#,
        )
        .await;
        assert_bad(&app.router, Method::PATCH, &patch_url, json_ct, "{bad").await;
        assert_bad(
            &app.router,
            Method::PATCH,
            &patch_url,
            json_ct,
            r#"{"default_zoom":"nope"}"#,
        )
        .await;
        assert_bad(
            &app.router,
            Method::PATCH,
            &format!("{patch_url}?force=notabool"),
            json_ct,
            r#"{"title":"Tokyo"}"#,
        )
        .await;

        app.db.close().await;
    }
}
