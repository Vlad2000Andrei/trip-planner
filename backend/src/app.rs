use std::sync::{Arc, OnceLock};

use axum::routing::{any, get, patch, post, put};
use axum::{Json, Router};
use sqlx::SqlitePool;
use tower_http::compression::CompressionLayer;
use tower_http::services::{ServeDir, ServeFile};
use tower_http::trace::TraceLayer;
use utoipa::OpenApi;
use utoipa_swagger_ui::{Config as SwaggerConfig, SwaggerUi};

use crate::config::AppConfig;
use crate::error::{AppError, ErrorBody, ErrorResponse};
use crate::models::accommodation::{
    Accommodation, CreateAccommodationRequest, DayStayingAccommodation, UpdateAccommodationRequest,
};
use crate::models::day::{
    AddDayStopRequest, DayStop, DayStopPlace, DayWithStops, ReorderStopsRequest, TravelMode,
    UpdateDayRequest, UpdateDayStopRequest,
};
use crate::models::geo::GeoResult;
use crate::models::place::{
    CreatePlaceRequest, Place, PlaceCategory, PlacePriority, PlaceStatus, ScheduledDayRef,
    UpdatePlaceRequest,
};
use crate::models::route::{
    DayRouteLeg, DayRouteResponse, GeoJsonLineString, OptimizeDayResponse, RouteLegKind, RoutePoint,
};
use crate::models::transport::{
    CreateTransportRequest, DayTransport, Transport, TransportDayRole, TransportMode,
    UpdateTransportRequest,
};
use crate::models::trip::{
    ConflictingDay, CreateTripRequest, TripStatus, TripSummary, UpdateTripRequest,
};
use crate::routes::health::{self, HealthResponse};
use crate::routes::{accommodations, days, geo, places, transports, trips};
use crate::services::geocoder::{CachedGeocoder, Geocoder, PhotonGeocoder};
use crate::services::router::{CachedFallbackRouter, OsrmRouter, RouterProvider, ValhallaRouter};

#[derive(Clone)]
pub struct AppState {
    pub pool: SqlitePool,
    pub config: AppConfig,
    pub geocoder: Arc<dyn Geocoder>,
    pub router: Arc<dyn RouterProvider>,
}

impl AppState {
    fn default_router(pool: SqlitePool, config: &AppConfig) -> Arc<dyn RouterProvider> {
        let valhalla = Arc::new(ValhallaRouter::new(&config.valhalla_base_url));
        let osrm = Arc::new(OsrmRouter::new(&config.osrm_base_url));
        Arc::new(CachedFallbackRouter::new(pool, valhalla, osrm))
    }

    pub fn new(pool: SqlitePool, config: AppConfig) -> Self {
        let photon = PhotonGeocoder::new(&config.photon_base_url);
        let geocoder: Arc<dyn Geocoder> = Arc::new(CachedGeocoder::new(pool.clone(), photon));
        let router = Self::default_router(pool.clone(), &config);
        Self::with_services(pool, config, geocoder, router)
    }

    pub fn with_geocoder(pool: SqlitePool, config: AppConfig, geocoder: Arc<dyn Geocoder>) -> Self {
        let router = Self::default_router(pool.clone(), &config);
        Self::with_services(pool, config, geocoder, router)
    }

    pub fn with_services(
        pool: SqlitePool,
        config: AppConfig,
        geocoder: Arc<dyn Geocoder>,
        router: Arc<dyn RouterProvider>,
    ) -> Self {
        Self {
            pool,
            config,
            geocoder,
            router,
        }
    }
}

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Trip Planner API",
        version = env!("CARGO_PKG_VERSION"),
        description = "Self-hosted map-first trip planner REST API"
    ),
    paths(
        crate::routes::health::health_check,
        crate::routes::trips::list_trips,
        crate::routes::trips::create_trip,
        crate::routes::trips::get_trip,
        crate::routes::trips::update_trip,
        crate::routes::trips::delete_trip,
        crate::routes::places::list_places,
        crate::routes::places::create_place,
        crate::routes::places::update_place,
        crate::routes::places::delete_place,
        crate::routes::accommodations::list_accommodations,
        crate::routes::accommodations::create_accommodation,
        crate::routes::accommodations::update_accommodation,
        crate::routes::accommodations::delete_accommodation,
        crate::routes::transports::list_transports,
        crate::routes::transports::create_transport,
        crate::routes::transports::update_transport,
        crate::routes::transports::delete_transport,
        crate::routes::days::list_days,
        crate::routes::days::update_day,
        crate::routes::days::add_stop,
        crate::routes::days::update_stop,
        crate::routes::days::delete_stop,
        crate::routes::days::reorder_stops,
        crate::routes::days::get_day_route,
        crate::routes::days::optimize_day,
        crate::routes::geo::search_places
    ),
    components(schemas(
        HealthResponse,
        ErrorResponse,
        ErrorBody,
        TripSummary,
        TripStatus,
        CreateTripRequest,
        UpdateTripRequest,
        ConflictingDay,
        Place,
        PlaceCategory,
        PlacePriority,
        PlaceStatus,
        ScheduledDayRef,
        CreatePlaceRequest,
        UpdatePlaceRequest,
        Accommodation,
        DayStayingAccommodation,
        CreateAccommodationRequest,
        UpdateAccommodationRequest,
        TransportMode,
        TransportDayRole,
        Transport,
        DayTransport,
        CreateTransportRequest,
        UpdateTransportRequest,
        TravelMode,
        DayStopPlace,
        DayStop,
        DayWithStops,
        UpdateDayRequest,
        AddDayStopRequest,
        UpdateDayStopRequest,
        ReorderStopsRequest,
        RoutePoint,
        GeoJsonLineString,
        RouteLegKind,
        DayRouteLeg,
        DayRouteResponse,
        OptimizeDayResponse,
        GeoResult
    ))
)]
pub struct ApiDoc;

async fn openapi_json() -> Json<utoipa::openapi::OpenApi> {
    static DOC: OnceLock<utoipa::openapi::OpenApi> = OnceLock::new();
    Json(DOC.get_or_init(ApiDoc::openapi).clone())
}

async fn api_not_found() -> AppError {
    AppError::not_found("API endpoint not found")
}

pub fn build_router(state: AppState) -> Router {
    let api_v1 = Router::new()
        .route("/health", get(health::health_check))
        .route("/trips", get(trips::list_trips).post(trips::create_trip))
        .route(
            "/trips/{id}",
            get(trips::get_trip)
                .patch(trips::update_trip)
                .delete(trips::delete_trip),
        )
        .route(
            "/trips/{id}/places",
            get(places::list_places).post(places::create_place),
        )
        .route(
            "/places/{id}",
            patch(places::update_place).delete(places::delete_place),
        )
        .route(
            "/trips/{id}/accommodations",
            get(accommodations::list_accommodations).post(accommodations::create_accommodation),
        )
        .route(
            "/accommodations/{id}",
            patch(accommodations::update_accommodation)
                .delete(accommodations::delete_accommodation),
        )
        .route(
            "/trips/{id}/transports",
            get(transports::list_transports).post(transports::create_transport),
        )
        .route(
            "/transports/{id}",
            patch(transports::update_transport).delete(transports::delete_transport),
        )
        .route("/trips/{id}/days", get(days::list_days))
        .route("/days/{id}", patch(days::update_day))
        .route("/days/{id}/stops", post(days::add_stop))
        .route(
            "/stops/{id}",
            patch(days::update_stop).delete(days::delete_stop),
        )
        .route("/days/{id}/stops/reorder", put(days::reorder_stops))
        .route("/days/{id}/route", get(days::get_day_route))
        .route("/days/{id}/optimize", post(days::optimize_day))
        .route("/geo/search", get(geo::search_places));
    let api_router = Router::new()
        .route("/", any(api_not_found))
        .nest("/v1", api_v1)
        .route("/openapi.json", get(openapi_json))
        .fallback(api_not_found);

    let mut router = Router::new()
        .route("/api/", any(api_not_found))
        .nest("/api", api_router)
        .merge(SwaggerUi::new("/api/docs").config(SwaggerConfig::from("/api/openapi.json")));

    if let Some(ref dir) = state.config.static_dir {
        if dir.is_dir() {
            let index_path = dir.join("index.html");
            if !index_path.is_file() {
                tracing::warn!(index = %index_path.display(), "STATIC_DIR exists but index.html is missing");
            }
            router =
                router.fallback_service(ServeDir::new(dir).fallback(ServeFile::new(index_path)));
        } else {
            tracing::warn!(static_dir = %dir.display(), "STATIC_DIR does not exist or is not a directory; static SPA serving disabled");
        }
    }

    router
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

#[cfg(any(test, feature = "test-helpers"))]
pub mod test_support {
    use std::path::PathBuf;
    use std::sync::Arc;

    use axum::Router;

    use super::{build_router, AppState};
    use crate::config::AppConfig;
    use crate::db::test_support::TestDb;
    use crate::services::geocoder::Geocoder;

    pub struct TestApp {
        pub db: TestDb,
        pub router: Router,
    }

    impl TestApp {
        pub async fn new() -> Self {
            Self::with_static_dir(None).await
        }

        pub async fn with_static_dir(static_dir: Option<PathBuf>) -> Self {
            let db = TestDb::new().await;
            let config = AppConfig::for_test(db.url().to_owned(), static_dir);
            let router = build_router(AppState::new(db.pool().clone(), config));
            Self { db, router }
        }

        pub async fn with_photon_base_url(photon_base_url: impl Into<String>) -> Self {
            let db = TestDb::new().await;
            let mut config = AppConfig::for_test(db.url().to_owned(), None);
            config.photon_base_url = photon_base_url.into();
            let router = build_router(AppState::new(db.pool().clone(), config));
            Self { db, router }
        }

        pub async fn with_geocoder(geocoder: Arc<dyn Geocoder>) -> Self {
            let db = TestDb::new().await;
            let config = AppConfig::for_test(db.url().to_owned(), None);
            let router = build_router(AppState::with_geocoder(db.pool().clone(), config, geocoder));
            Self { db, router }
        }

        pub async fn with_routing_base_urls(
            valhalla_base_url: impl Into<String>,
            osrm_base_url: impl Into<String>,
        ) -> Self {
            let db = TestDb::new().await;
            let mut config = AppConfig::for_test(db.url().to_owned(), None);
            config.valhalla_base_url = valhalla_base_url.into();
            config.osrm_base_url = osrm_base_url.into();
            let router = build_router(AppState::new(db.pool().clone(), config));
            Self { db, router }
        }
    }
}

#[cfg(test)]
mod tests {
    use axum::body::Body;
    use axum::http::{header, Request, StatusCode};
    use http_body_util::BodyExt;
    use tempfile::TempDir;
    use tower::ServiceExt;

    use super::test_support::TestApp;

    async fn send(router: axum::Router, uri: &str) -> (StatusCode, String, String) {
        let resp = router
            .oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
            .await
            .unwrap();
        let status = resp.status();
        let ct = resp
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_owned();
        let body = String::from_utf8(
            resp.into_body()
                .collect()
                .await
                .unwrap()
                .to_bytes()
                .to_vec(),
        )
        .unwrap();
        (status, ct, body)
    }

    #[tokio::test]
    async fn static_dir_serves_assets_manifest_and_spa_fallback() {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join("index.html"), "<html>spa-root</html>").unwrap();
        std::fs::write(dir.path().join("app.js"), "console.log('ok')").unwrap();
        std::fs::write(
            dir.path().join("manifest.webmanifest"),
            r#"{"name":"Trip Planner"}"#,
        )
        .unwrap();

        let app = TestApp::with_static_dir(Some(dir.path().to_path_buf())).await;
        let (st, ct, body) = send(app.router.clone(), "/app.js").await;
        assert_eq!((st, body.as_str()), (StatusCode::OK, "console.log('ok')"));
        assert!(ct.contains("javascript"), "ct={ct}");

        let (st, ct, _) = send(app.router.clone(), "/manifest.webmanifest").await;
        assert_eq!(st, StatusCode::OK);
        assert!(ct.contains("application/manifest+json"), "ct={ct}");

        let (st, ct, body) = send(app.router, "/trips/123").await;
        assert_eq!(st, StatusCode::OK);
        assert!(ct.contains("text/html") && body.contains("spa-root"));
        app.db.close().await;
    }

    #[tokio::test]
    async fn missing_or_unset_static_dir_still_serves_health() {
        let dir = TempDir::new().unwrap();
        for static_dir in [Some(dir.path().join("does-not-exist")), None] {
            let app = TestApp::with_static_dir(static_dir).await;
            assert_eq!(
                send(app.router.clone(), "/api/v1/health").await.0,
                StatusCode::OK
            );
            assert_eq!(send(app.router, "/").await.0, StatusCode::NOT_FOUND);
            app.db.close().await;
        }
    }
}
