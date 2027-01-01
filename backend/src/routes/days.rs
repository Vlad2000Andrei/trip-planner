use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;

use crate::app::AppState;
use crate::error::{AppError, ErrorResponse};
use crate::models::day::{
    AddDayStopRequest, DayStop, DayWithStops, ReorderStopsRequest, UpdateDayRequest,
    UpdateDayStopRequest,
};
use crate::models::route::{
    DayRouteQuery, DayRouteResponse, OptimizeDayQuery, OptimizeDayResponse,
};
use crate::routes::{parse_uuid, ApiJson, ApiQuery};
use crate::services::day_service;

#[utoipa::path(
    get,
    path = "/api/v1/trips/{id}/days",
    tag = "days",
    params(("id" = String, Path, description = "Trip UUID", format = "uuid")),
    responses(
        (status = 200, description = "List trip days with ordered stops", body = [DayWithStops]),
        (status = 400, description = "Invalid trip UUID", body = ErrorResponse),
        (status = 404, description = "Trip not found", body = ErrorResponse)
    )
)]
pub async fn list_days(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Vec<DayWithStops>>, AppError> {
    let trip_id = parse_uuid(&id)?;
    Ok(Json(day_service::list_days(&state.pool, &trip_id).await?))
}

#[utoipa::path(
    patch,
    path = "/api/v1/days/{id}",
    tag = "days",
    params(("id" = String, Path, description = "Day UUID", format = "uuid")),
    request_body = UpdateDayRequest,
    responses(
        (status = 200, description = "Day updated", body = DayWithStops),
        (status = 400, description = "Invalid day UUID or payload", body = ErrorResponse),
        (status = 404, description = "Day not found", body = ErrorResponse)
    )
)]
pub async fn update_day(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiJson(req): ApiJson<UpdateDayRequest>,
) -> Result<Json<DayWithStops>, AppError> {
    let day_id = parse_uuid(&id)?;
    Ok(Json(
        day_service::update_day(&state.pool, &day_id, req).await?,
    ))
}

#[utoipa::path(
    post,
    path = "/api/v1/days/{id}/stops",
    tag = "days",
    params(("id" = String, Path, description = "Day UUID", format = "uuid")),
    request_body = AddDayStopRequest,
    responses(
        (status = 201, description = "Stop scheduled on day", body = DayStop),
        (status = 400, description = "Invalid UUID, payload, or cross-trip place", body = ErrorResponse),
        (status = 404, description = "Day or place not found", body = ErrorResponse),
        (status = 409, description = "Place is already scheduled on this day", body = ErrorResponse)
    )
)]
pub async fn add_stop(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiJson(mut req): ApiJson<AddDayStopRequest>,
) -> Result<(StatusCode, Json<DayStop>), AppError> {
    let day_id = parse_uuid(&id)?;
    req.place_id = parse_uuid(&req.place_id)?;
    let stop = day_service::add_stop(&state.pool, &day_id, req).await?;
    Ok((StatusCode::CREATED, Json(stop)))
}

#[utoipa::path(
    patch,
    path = "/api/v1/stops/{id}",
    tag = "days",
    params(("id" = String, Path, description = "Stop UUID", format = "uuid")),
    request_body = UpdateDayStopRequest,
    responses(
        (status = 200, description = "Stop updated", body = DayStop),
        (status = 400, description = "Invalid stop UUID or payload", body = ErrorResponse),
        (status = 404, description = "Stop not found", body = ErrorResponse)
    )
)]
pub async fn update_stop(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiJson(req): ApiJson<UpdateDayStopRequest>,
) -> Result<Json<DayStop>, AppError> {
    let stop_id = parse_uuid(&id)?;
    Ok(Json(
        day_service::update_stop(&state.pool, &stop_id, req).await?,
    ))
}

#[utoipa::path(
    delete,
    path = "/api/v1/stops/{id}",
    tag = "days",
    params(("id" = String, Path, description = "Stop UUID", format = "uuid")),
    responses(
        (status = 204, description = "Stop removed from day"),
        (status = 400, description = "Invalid stop UUID", body = ErrorResponse),
        (status = 404, description = "Stop not found", body = ErrorResponse)
    )
)]
pub async fn delete_stop(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, AppError> {
    let stop_id = parse_uuid(&id)?;
    day_service::delete_stop(&state.pool, &stop_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    put,
    path = "/api/v1/days/{id}/stops/reorder",
    tag = "days",
    params(("id" = String, Path, description = "Day UUID", format = "uuid")),
    request_body = ReorderStopsRequest,
    responses(
        (status = 200, description = "Stops reordered", body = DayWithStops),
        (status = 400, description = "Invalid day UUID or stop_ids permutation", body = ErrorResponse),
        (status = 404, description = "Day not found", body = ErrorResponse)
    )
)]
pub async fn reorder_stops(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiJson(mut req): ApiJson<ReorderStopsRequest>,
) -> Result<Json<DayWithStops>, AppError> {
    let day_id = parse_uuid(&id)?;
    req.stop_ids = req
        .stop_ids
        .iter()
        .map(|s| parse_uuid(s))
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Json(
        day_service::reorder_stops(&state.pool, &day_id, req).await?,
    ))
}

#[utoipa::path(
    get,
    path = "/api/v1/days/{id}/route",
    tag = "days",
    params(
        ("id" = String, Path, description = "Day UUID", format = "uuid"),
        DayRouteQuery
    ),
    responses(
        (status = 200, description = "Computed or cached leg routes for the day", body = DayRouteResponse),
        (status = 400, description = "Invalid day UUID or query parameters", body = ErrorResponse),
        (status = 404, description = "Day not found", body = ErrorResponse)
    )
)]
pub async fn get_day_route(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiQuery(query): ApiQuery<DayRouteQuery>,
) -> Result<Json<DayRouteResponse>, AppError> {
    let day_id = parse_uuid(&id)?;
    Ok(Json(
        day_service::get_day_route(
            &state.pool,
            state.router.as_ref(),
            &day_id,
            query.include_hotel_anchors,
        )
        .await?,
    ))
}

#[utoipa::path(
    post,
    path = "/api/v1/days/{id}/optimize",
    tag = "days",
    params(
        ("id" = String, Path, description = "Day UUID", format = "uuid"),
        OptimizeDayQuery
    ),
    responses(
        (status = 200, description = "Preview or applied TSP stop optimization for the day", body = OptimizeDayResponse),
        (status = 400, description = "Invalid day UUID or query parameters", body = ErrorResponse),
        (status = 404, description = "Day not found", body = ErrorResponse),
        (status = 409, description = "Day stops changed concurrently during optimization", body = ErrorResponse),
        (status = 502, description = "Upstream Valhalla optimization failure", body = ErrorResponse)
    )
)]
pub async fn optimize_day(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiQuery(query): ApiQuery<OptimizeDayQuery>,
) -> Result<Json<OptimizeDayResponse>, AppError> {
    let day_id = parse_uuid(&id)?;
    Ok(Json(
        day_service::optimize_day(
            &state.pool,
            state.router.as_ref(),
            &day_id,
            query.apply,
            query.include_hotel_anchors,
        )
        .await?,
    ))
}

#[cfg(test)]
mod tests {
    use axum::body::Body;
    use axum::http::{header, Method, Request, StatusCode};
    use http_body_util::BodyExt;
    use serde_json::{json, Value};
    use tower::ServiceExt;

    use crate::app::test_support::TestApp;
    use crate::models::day::{
        AddDayStopRequest, ReorderStopsRequest, TravelMode, UpdateDayRequest, UpdateDayStopRequest,
    };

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

    #[test]
    fn unit_day_stop_dto_serde_and_tristate_clear() {
        let day_omit: UpdateDayRequest = serde_json::from_str("{}").unwrap();
        assert_eq!(day_omit, UpdateDayRequest::default());

        let day_clear: UpdateDayRequest =
            serde_json::from_str(r#"{"title":null,"notes":null,"default_travel_mode":"drive"}"#)
                .unwrap();
        assert_eq!(day_clear.title, Some(None));
        assert_eq!(day_clear.notes, Some(None));
        assert_eq!(day_clear.default_travel_mode, Some(TravelMode::Drive));

        let stop_add: AddDayStopRequest = serde_json::from_str(
            r#"{"place_id":"550e8400-e29b-41d4-a716-446655440000","position":1,"start_time":"09:30","duration_min":45,"travel_mode_to_next":"transit","notes":"Ticket"}"#,
        )
        .unwrap();
        assert_eq!(stop_add.position, Some(1));
        assert_eq!(stop_add.travel_mode_to_next, Some(TravelMode::Transit));

        let stop_patch: UpdateDayStopRequest = serde_json::from_str(
            r#"{"start_time":null,"duration_min":null,"travel_mode_to_next":null,"notes":null}"#,
        )
        .unwrap();
        assert_eq!(stop_patch.start_time, Some(None));
        assert_eq!(stop_patch.duration_min, Some(None));
        assert_eq!(stop_patch.travel_mode_to_next, Some(None));
        assert_eq!(stop_patch.notes, Some(None));

        let reorder: ReorderStopsRequest =
            serde_json::from_str(r#"{"stop_ids":["s2","s1"]}"#).unwrap();
        assert_eq!(reorder.stop_ids, vec!["s2", "s1"]);

        assert!(
            serde_json::from_str::<UpdateDayRequest>(r#"{"default_travel_mode":"bus"}"#).is_err()
        );
        assert!(
            serde_json::from_str::<UpdateDayStopRequest>(r#"{"travel_mode_to_next":"ferry"}"#)
                .is_err()
        );
    }

    #[tokio::test]
    async fn component_days_routes_validate_uuids_json_enums_and_missing_ids() {
        let app = TestApp::new().await;
        let (ok, miss) = (
            "550e8400-e29b-41d4-a716-446655440000",
            "00000000-0000-0000-0000-000000000000",
        );
        let j = Some("application/json");
        let (du, au, su, ru) = (
            format!("/api/v1/days/{ok}"),
            format!("/api/v1/days/{ok}/stops"),
            format!("/api/v1/stops/{ok}"),
            format!("/api/v1/days/{ok}/stops/reorder"),
        );
        let add_ok = json!({ "place_id": ok }).to_string();
        let (get, patch, post, del, put) = (
            Method::GET,
            Method::PATCH,
            Method::POST,
            Method::DELETE,
            Method::PUT,
        );

        for (m, u, ct, b) in [
            (get.clone(), "/api/v1/trips/not-a-uuid/days", None, ""),
            (get.clone(), "/api/v1/days/not-a-uuid/route", None, ""),
            (
                get.clone(),
                &format!("/api/v1/days/{ok}/route?include_hotel_anchors=maybe"),
                None,
                "",
            ),
            (post.clone(), "/api/v1/days/not-a-uuid/optimize", None, ""),
            (
                post.clone(),
                &format!("/api/v1/days/{ok}/optimize?apply=maybe"),
                None,
                "",
            ),
            (patch.clone(), "/api/v1/days/not-a-uuid", j, "{}"),
            (post.clone(), "/api/v1/days/not-a-uuid/stops", j, &add_ok),
            (patch.clone(), "/api/v1/stops/not-a-uuid", j, "{}"),
            (del.clone(), "/api/v1/stops/not-a-uuid", None, ""),
            (
                put.clone(),
                "/api/v1/days/not-a-uuid/stops/reorder",
                j,
                r#"{"stop_ids":[]}"#,
            ),
            (post.clone(), &au, j, r#"{"place_id":"not-a-uuid"}"#),
            (put.clone(), &ru, j, r#"{"stop_ids":["not-a-uuid"]}"#),
            (patch.clone(), &du, j, "{bad"),
            (
                patch.clone(),
                &du,
                j,
                r#"{"default_travel_mode":"scooter"}"#,
            ),
            (patch.clone(), &du, Some("text/plain"), "{}"),
            (post.clone(), &au, j, "{bad"),
            (post.clone(), &au, j, "{}"),
            (post.clone(), &au, j, r#"{"place_id":123}"#),
            (post.clone(), &au, Some("text/plain"), &add_ok),
            (post.clone(), &au, None, &add_ok),
            (patch.clone(), &su, j, "{bad"),
            (patch.clone(), &su, j, r#"{"travel_mode_to_next":"ferry"}"#),
            (patch.clone(), &su, j, r#"{"duration_min":"fast"}"#),
            (put.clone(), &ru, j, "{bad"),
            (put.clone(), &ru, j, "{}"),
            (put.clone(), &ru, None, r#"{"stop_ids":[]}"#),
        ] {
            assert_err(
                &app.router,
                m,
                u,
                ct,
                b,
                StatusCode::BAD_REQUEST,
                "VALIDATION_ERROR",
            )
            .await;
        }

        for (m, u, ct, b) in [
            (get.clone(), format!("/api/v1/trips/{miss}/days"), None, ""),
            (get, format!("/api/v1/days/{miss}/route"), None, ""),
            (
                post.clone(),
                format!("/api/v1/days/{miss}/optimize"),
                None,
                "",
            ),
            (patch.clone(), format!("/api/v1/days/{miss}"), j, "{}"),
            (post, format!("/api/v1/days/{miss}/stops"), j, &add_ok),
            (patch, format!("/api/v1/stops/{miss}"), j, "{}"),
            (del, format!("/api/v1/stops/{miss}"), None, ""),
            (
                put,
                format!("/api/v1/days/{miss}/stops/reorder"),
                j,
                r#"{"stop_ids":[]}"#,
            ),
        ] {
            assert_err(
                &app.router,
                m,
                &u,
                ct,
                b,
                StatusCode::NOT_FOUND,
                "NOT_FOUND",
            )
            .await;
        }

        app.db.close().await;
    }
}
