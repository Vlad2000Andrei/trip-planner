use axum::extract::State;
use axum::Json;

use crate::app::AppState;
use crate::error::{AppError, ErrorResponse};
use crate::models::geo::{GeoResult, GeoSearchQuery, GeoSearchRequest};
use crate::routes::ApiQuery;

#[utoipa::path(
    get,
    path = "/api/v1/geo/search",
    tag = "geo",
    params(GeoSearchQuery),
    responses(
        (status = 200, description = "Normalized geocoding search results", body = [GeoResult]),
        (status = 400, description = "Invalid search query parameters", body = ErrorResponse),
        (status = 502, description = "Upstream geocoding provider error", body = ErrorResponse)
    )
)]
pub async fn search_places(
    State(state): State<AppState>,
    ApiQuery(query): ApiQuery<GeoSearchQuery>,
) -> Result<Json<Vec<GeoResult>>, AppError> {
    let req = GeoSearchRequest::from_query(query)?;
    let results = state.geocoder.search(&req).await?;
    Ok(Json(results))
}
