use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;

use crate::app::AppState;
use crate::error::{AppError, ErrorResponse};
use crate::models::accommodation::{
    Accommodation, CreateAccommodationRequest, UpdateAccommodationRequest,
};
use crate::routes::{parse_uuid, ApiJson};
use crate::services::accommodation_service;

#[utoipa::path(
    get,
    path = "/api/v1/trips/{id}/accommodations",
    tag = "accommodations",
    params(("id" = String, Path, description = "Trip UUID", format = "uuid")),
    responses(
        (status = 200, description = "List trip accommodations", body = [Accommodation]),
        (status = 400, description = "Invalid trip UUID", body = ErrorResponse),
        (status = 404, description = "Trip not found", body = ErrorResponse)
    )
)]
pub async fn list_accommodations(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Vec<Accommodation>>, AppError> {
    let trip_id = parse_uuid(&id)?;
    Ok(Json(
        accommodation_service::list_accommodations(&state.pool, &trip_id).await?,
    ))
}

#[utoipa::path(
    post,
    path = "/api/v1/trips/{id}/accommodations",
    tag = "accommodations",
    params(("id" = String, Path, description = "Trip UUID", format = "uuid")),
    request_body = CreateAccommodationRequest,
    responses(
        (status = 201, description = "Accommodation created", body = Accommodation),
        (status = 400, description = "Invalid trip UUID or payload", body = ErrorResponse),
        (status = 404, description = "Trip not found", body = ErrorResponse)
    )
)]
pub async fn create_accommodation(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiJson(req): ApiJson<CreateAccommodationRequest>,
) -> Result<(StatusCode, Json<Accommodation>), AppError> {
    let trip_id = parse_uuid(&id)?;
    let created = accommodation_service::create_accommodation(&state.pool, &trip_id, req).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[utoipa::path(
    patch,
    path = "/api/v1/accommodations/{id}",
    tag = "accommodations",
    params(("id" = String, Path, description = "Accommodation UUID", format = "uuid")),
    request_body = UpdateAccommodationRequest,
    responses(
        (status = 200, description = "Accommodation updated", body = Accommodation),
        (status = 400, description = "Invalid accommodation UUID or payload", body = ErrorResponse),
        (status = 404, description = "Accommodation not found", body = ErrorResponse)
    )
)]
pub async fn update_accommodation(
    State(state): State<AppState>,
    Path(id): Path<String>,
    ApiJson(req): ApiJson<UpdateAccommodationRequest>,
) -> Result<Json<Accommodation>, AppError> {
    let id = parse_uuid(&id)?;
    Ok(Json(
        accommodation_service::update_accommodation(&state.pool, &id, req).await?,
    ))
}

#[utoipa::path(
    delete,
    path = "/api/v1/accommodations/{id}",
    tag = "accommodations",
    params(("id" = String, Path, description = "Accommodation UUID", format = "uuid")),
    responses(
        (status = 204, description = "Accommodation deleted"),
        (status = 400, description = "Invalid accommodation UUID", body = ErrorResponse),
        (status = 404, description = "Accommodation not found", body = ErrorResponse)
    )
)]
pub async fn delete_accommodation(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, AppError> {
    let id = parse_uuid(&id)?;
    accommodation_service::delete_accommodation(&state.pool, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}
