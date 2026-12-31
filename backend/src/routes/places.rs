use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;

use crate::app::AppState;
use crate::error::{AppError, ErrorResponse};
use crate::models::place::{CreatePlaceRequest, Place, PlaceFilter, UpdatePlaceRequest};
use crate::routes::{parse_uuid, ApiJson, ApiQuery};
use crate::services::place_service;

#[utoipa::path(
    get,
    path = "/api/v1/trips/{id}/places",
    tag = "places",
    params(
        ("id" = String, Path, description = "Trip UUID", format = "uuid"),
        PlaceFilter
    ),
    responses(
        (status = 200, description = "List shortlist places for a trip", body = [Place]),
        (status = 400, description = "Invalid trip UUID or filter parameter", body = ErrorResponse),
        (status = 404, description = "Trip not found", body = ErrorResponse)
    )
)]
pub async fn list_places(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiQuery(filter): ApiQuery<PlaceFilter>,
) -> Result<Json<Vec<Place>>, AppError> {
    let trip_id = parse_uuid(&id)?;
    Ok(Json(
        place_service::list_places(&state.pool, &trip_id, filter).await?,
    ))
}

#[utoipa::path(
    post,
    path = "/api/v1/trips/{id}/places",
    tag = "places",
    params(("id" = String, Path, description = "Trip UUID", format = "uuid")),
    request_body = CreatePlaceRequest,
    responses(
        (status = 201, description = "Place created", body = Place),
        (status = 400, description = "Invalid trip UUID or place payload", body = ErrorResponse),
        (status = 404, description = "Trip not found", body = ErrorResponse)
    )
)]
pub async fn create_place(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiJson(req): ApiJson<CreatePlaceRequest>,
) -> Result<(StatusCode, Json<Place>), AppError> {
    let trip_id = parse_uuid(&id)?;
    let created = place_service::create_place(&state.pool, &trip_id, req).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[utoipa::path(
    patch,
    path = "/api/v1/places/{id}",
    tag = "places",
    params(("id" = String, Path, description = "Place UUID", format = "uuid")),
    request_body = UpdatePlaceRequest,
    responses(
        (status = 200, description = "Place updated", body = Place),
        (status = 400, description = "Invalid place UUID or payload", body = ErrorResponse),
        (status = 404, description = "Place not found", body = ErrorResponse)
    )
)]
pub async fn update_place(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiJson(req): ApiJson<UpdatePlaceRequest>,
) -> Result<Json<Place>, AppError> {
    let id = parse_uuid(&id)?;
    Ok(Json(
        place_service::update_place(&state.pool, &id, req).await?,
    ))
}

#[utoipa::path(
    delete,
    path = "/api/v1/places/{id}",
    tag = "places",
    params(("id" = String, Path, description = "Place UUID", format = "uuid")),
    responses(
        (status = 204, description = "Place deleted"),
        (status = 400, description = "Invalid place UUID", body = ErrorResponse),
        (status = 404, description = "Place not found", body = ErrorResponse)
    )
)]
pub async fn delete_place(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, AppError> {
    let id = parse_uuid(&id)?;
    place_service::delete_place(&state.pool, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use axum::body::Body;
    use axum::extract::{FromRequestParts, Query};
    use axum::http::{header, Method, Request, StatusCode, Uri};
    use http_body_util::BodyExt;
    use serde_json::Value;
    use tower::ServiceExt;

    use super::*;
    use crate::app::test_support::TestApp;
    use crate::models::place::{PlaceCategory, PlacePriority, PlaceStatus};

    async fn assert_err(
        router: &axum::Router,
        method: Method,
        uri: &str,
        content_type: Option<&str>,
        body: &str,
        status: StatusCode,
        code: &str,
    ) {
        let mut builder = Request::builder().method(method.clone()).uri(uri);
        if let Some(ct) = content_type {
            builder = builder.header(header::CONTENT_TYPE, ct);
        }
        let resp = router
            .clone()
            .oneshot(builder.body(Body::from(body.to_owned())).unwrap())
            .await
            .unwrap();
        let st = resp.status();
        let ct = resp
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_owned();
        let bytes = resp.into_body().collect().await.unwrap().to_bytes();
        let json: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        assert_eq!(
            (st, json["error"]["code"].as_str()),
            (status, Some(code)),
            "{method} {uri} body={body}"
        );
        assert!(ct.starts_with("application/json"), "ct={ct}");
    }

    #[tokio::test]
    async fn unit_place_filter_query_validation() {
        let empty = Query::<PlaceFilter>::try_from_uri(&"/places".parse::<Uri>().unwrap()).unwrap();
        assert_eq!(empty.0, PlaceFilter::default());

        let full = Query::<PlaceFilter>::try_from_uri(
            &"/places?category=food&priority=must_do&status=shortlist&unscheduled=true&q=nishiki"
                .parse::<Uri>()
                .unwrap(),
        )
        .unwrap();
        assert_eq!(
            full.0,
            PlaceFilter {
                category: Some(PlaceCategory::Food),
                priority: Some(PlacePriority::MustDo),
                status: Some(PlaceStatus::Shortlist),
                unscheduled: Some(true),
                q: Some("nishiki".to_owned()),
            }
        );

        let unsched_false = Query::<PlaceFilter>::try_from_uri(
            &"/places?unscheduled=false".parse::<Uri>().unwrap(),
        )
        .unwrap();
        assert_eq!(unsched_false.0.unscheduled, Some(false));

        for bad in [
            "?category=lodging",
            "?category=",
            "?priority=urgent",
            "?priority=",
            "?status=done",
            "?status=",
            "?unscheduled=yes",
            "?unscheduled=1",
            "?unscheduled=notabool",
            "?unscheduled=",
        ] {
            let uri = format!("/places{bad}");
            assert!(
                Query::<PlaceFilter>::try_from_uri(&uri.parse::<Uri>().unwrap()).is_err(),
                "expected Query rejection for {bad}"
            );
            let (mut parts, _) = Request::builder().uri(&uri).body(()).unwrap().into_parts();
            let err = ApiQuery::<PlaceFilter>::from_request_parts(&mut parts, &())
                .await
                .err()
                .expect("expected ApiQuery validation error");
            assert!(matches!(err, AppError::Validation(_)), "bad={bad}");
        }
    }

    #[tokio::test]
    async fn component_places_routes_validate_uuids_queries_payloads_and_missing_ids() {
        let app = TestApp::new().await;
        let valid_id = "550e8400-e29b-41d4-a716-446655440000";
        let missing_id = "00000000-0000-0000-0000-000000000000";
        let json_ct = Some("application/json");
        let list_url = format!("/api/v1/trips/{valid_id}/places");
        let patch_url = format!("/api/v1/places/{valid_id}");
        let valid_create = r#"{"name":"Kissa","category":"coffee","lat":35.0,"lng":135.7}"#;

        for bad_q in [
            "category=lodging",
            "priority=urgent",
            "status=done",
            "unscheduled=yes",
            "unscheduled=",
        ] {
            let uri = format!("{list_url}?{bad_q}");
            assert_err(
                &app.router,
                Method::GET,
                &uri,
                None,
                "",
                StatusCode::BAD_REQUEST,
                "VALIDATION_ERROR",
            )
            .await;
        }
        for (method, uri, ct, body) in [
            (Method::GET, "/api/v1/trips/not-a-uuid/places", None, ""),
            (
                Method::POST,
                "/api/v1/trips/not-a-uuid/places",
                json_ct,
                valid_create,
            ),
            (
                Method::PATCH,
                "/api/v1/places/not-a-uuid",
                json_ct,
                r#"{"name":"X"}"#,
            ),
            (Method::DELETE, "/api/v1/places/not-a-uuid", None, ""),
            (Method::POST, &list_url, json_ct, "{bad"),
            (Method::POST, &list_url, json_ct, r#"{"name":123}"#),
            (Method::POST, &list_url, json_ct, "{}"),
            (Method::POST, &list_url, Some("text/plain"), valid_create),
            (Method::POST, &list_url, None, valid_create),
            (Method::PATCH, &patch_url, json_ct, "{bad"),
            (Method::PATCH, &patch_url, json_ct, r#"{"lat":"nope"}"#),
            (
                Method::PATCH,
                &patch_url,
                Some("text/plain"),
                r#"{"name":"X"}"#,
            ),
        ] {
            assert_err(
                &app.router,
                method,
                uri,
                ct,
                body,
                StatusCode::BAD_REQUEST,
                "VALIDATION_ERROR",
            )
            .await;
        }

        for (method, uri, ct, body) in [
            (
                Method::GET,
                format!("/api/v1/trips/{missing_id}/places"),
                None,
                "",
            ),
            (
                Method::POST,
                format!("/api/v1/trips/{missing_id}/places"),
                json_ct,
                valid_create,
            ),
            (
                Method::PATCH,
                format!("/api/v1/places/{missing_id}"),
                json_ct,
                r#"{"name":"X"}"#,
            ),
            (
                Method::DELETE,
                format!("/api/v1/places/{missing_id}"),
                None,
                "",
            ),
        ] {
            assert_err(
                &app.router,
                method,
                &uri,
                ct,
                body,
                StatusCode::NOT_FOUND,
                "NOT_FOUND",
            )
            .await;
        }

        app.db.close().await;
    }
}
