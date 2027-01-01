use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;

use crate::app::AppState;
use crate::error::{AppError, ErrorResponse};
use crate::models::transport::{CreateTransportRequest, Transport, UpdateTransportRequest};
use crate::routes::{parse_uuid, ApiJson};
use crate::services::transport_service;

#[utoipa::path(
    get,
    path = "/api/v1/trips/{id}/transports",
    tag = "transports",
    params(("id" = String, Path, description = "Trip UUID", format = "uuid")),
    responses(
        (status = 200, description = "List trip transports", body = [Transport]),
        (status = 400, description = "Invalid trip UUID", body = ErrorResponse),
        (status = 404, description = "Trip not found", body = ErrorResponse)
    )
)]
pub async fn list_transports(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Vec<Transport>>, AppError> {
    let trip_id = parse_uuid(&id)?;
    Ok(Json(
        transport_service::list_transports(&state.pool, &trip_id).await?,
    ))
}

#[utoipa::path(
    post,
    path = "/api/v1/trips/{id}/transports",
    tag = "transports",
    params(("id" = String, Path, description = "Trip UUID", format = "uuid")),
    request_body = CreateTransportRequest,
    responses(
        (status = 201, description = "Transport created", body = Transport),
        (status = 400, description = "Invalid trip UUID or payload", body = ErrorResponse),
        (status = 404, description = "Trip not found", body = ErrorResponse)
    )
)]
pub async fn create_transport(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiJson(req): ApiJson<CreateTransportRequest>,
) -> Result<(StatusCode, Json<Transport>), AppError> {
    let trip_id = parse_uuid(&id)?;
    let created = transport_service::create_transport(&state.pool, &trip_id, req).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[utoipa::path(
    patch,
    path = "/api/v1/transports/{id}",
    tag = "transports",
    params(("id" = String, Path, description = "Transport UUID", format = "uuid")),
    request_body = UpdateTransportRequest,
    responses(
        (status = 200, description = "Transport updated", body = Transport),
        (status = 400, description = "Invalid transport UUID or payload", body = ErrorResponse),
        (status = 404, description = "Transport not found", body = ErrorResponse)
    )
)]
pub async fn update_transport(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiJson(req): ApiJson<UpdateTransportRequest>,
) -> Result<Json<Transport>, AppError> {
    let id = parse_uuid(&id)?;
    Ok(Json(
        transport_service::update_transport(&state.pool, &id, req).await?,
    ))
}

#[utoipa::path(
    delete,
    path = "/api/v1/transports/{id}",
    tag = "transports",
    params(("id" = String, Path, description = "Transport UUID", format = "uuid")),
    responses(
        (status = 204, description = "Transport deleted"),
        (status = 400, description = "Invalid transport UUID", body = ErrorResponse),
        (status = 404, description = "Transport not found", body = ErrorResponse)
    )
)]
pub async fn delete_transport(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, AppError> {
    let id = parse_uuid(&id)?;
    transport_service::delete_transport(&state.pool, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}
