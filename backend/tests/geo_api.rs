use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;
use trip_planner_backend::app::test_support::TestApp;
use trip_planner_backend::services::geocoder::{CachedGeocoder, PhotonGeocoder};
use wiremock::matchers::{header_exists, method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

async fn get_json(router: &axum::Router, uri: &str) -> (StatusCode, String, Value) {
    let resp = router
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(uri)
                .body(Body::empty())
                .unwrap(),
        )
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
    (
        st,
        ct,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn mount_photon(
    server: &MockServer,
    q: &str,
    limit: &str,
    bias: Option<(&str, &str)>,
    resp: ResponseTemplate,
) {
    let mut m = Mock::given(method("GET"))
        .and(path("/api/"))
        .and(query_param("q", q))
        .and(query_param("limit", limit))
        .and(header_exists("user-agent"));
    if let Some((lat, lon)) = bias {
        m = m.and(query_param("lat", lat)).and(query_param("lon", lon));
    }
    m.respond_with(resp).expect(1).mount(server).await;
}

#[tokio::test]
async fn geo_search_proxies_photon_caches_duplicates_and_handles_empty() {
    let server = MockServer::start().await;
    let ok_body = r#"{"type":"FeatureCollection","features":[{"geometry":{"type":"Point","coordinates":[139.711,35.664]},"properties":{"osm_id":240109189,"osm_type":"N","osm_key":"amenity","osm_value":"cafe","name":"Koffee Mameya","street":"Jingumae","district":"Shibuya","city":"Tokyo","country":"Japan"}}]}"#;
    mount_photon(
        &server,
        "Koffee Mameya",
        "5",
        Some(("35.66", "139.71")),
        ResponseTemplate::new(200).set_body_string(ok_body),
    )
    .await;
    mount_photon(
        &server,
        "clamp-max",
        "20",
        None,
        ResponseTemplate::new(200).set_body_string(ok_body),
    )
    .await;
    mount_photon(
        &server,
        "nonexistent place",
        "1",
        None,
        ResponseTemplate::new(200).set_body_string(r#"{"type":"FeatureCollection","features":[]}"#),
    )
    .await;

    let app = TestApp::with_photon_base_url(format!("{}/", server.uri())).await;
    let (st, ct, body) = get_json(
        &app.router,
        "/api/v1/geo/search?q=%20Koffee%20Mameya%20&lat=35.66&lng=139.71&limit=5",
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert!(ct.starts_with("application/json"));
    assert_eq!(
        (body[0]["name"].as_str(), body[0]["category_hint"].as_str()),
        (Some("Koffee Mameya"), Some("coffee"))
    );

    let (st2, _, body2) = get_json(
        &app.router,
        "/api/v1/geo/search?q=koffee%20%20mameya&lat=35.6604&lng=139.7104&limit=5",
    )
    .await;
    assert_eq!((st2, body2), (StatusCode::OK, body));
    assert_eq!(
        get_json(&app.router, "/api/v1/geo/search?q=clamp-max&limit=99")
            .await
            .0,
        StatusCode::OK
    );
    for _ in 0..2 {
        assert_eq!(
            get_json(
                &app.router,
                "/api/v1/geo/search?q=nonexistent%20place&limit=0"
            )
            .await
            .2,
            json!([])
        );
    }
    server.verify().await;
    app.db.close().await;
}

#[tokio::test]
async fn geo_search_validates_params_and_maps_upstream_errors_to_502() {
    let server = MockServer::start().await;
    mount_photon(
        &server,
        "upstream500",
        "8",
        None,
        ResponseTemplate::new(500).set_body_string("secret upstream stack trace"),
    )
    .await;
    mount_photon(
        &server,
        "badjson",
        "8",
        None,
        ResponseTemplate::new(200).set_body_string("<html>oops</html>"),
    )
    .await;
    mount_photon(
        &server,
        "slow",
        "8",
        None,
        ResponseTemplate::new(200)
            .set_delay(Duration::from_millis(250))
            .set_body_string(r#"{"features":[]}"#),
    )
    .await;

    let app = TestApp::with_photon_base_url(server.uri()).await;
    for bad in [
        "/api/v1/geo/search",
        "/api/v1/geo/search?q=a",
        "/api/v1/geo/search?q=%20%20",
        "/api/v1/geo/search?q=tokyo&lat=35.68",
        "/api/v1/geo/search?q=tokyo&lng=139.76",
        "/api/v1/geo/search?q=tokyo&lat=95.0&lng=139.76",
        "/api/v1/geo/search?q=tokyo&lat=35.68&lng=200.0",
        "/api/v1/geo/search?q=tokyo&limit=abc",
    ] {
        let (st, _, err) = get_json(&app.router, bad).await;
        assert_eq!(
            (st, err["error"]["code"].as_str()),
            (StatusCode::BAD_REQUEST, Some("VALIDATION_ERROR")),
            "uri={bad}"
        );
    }

    let (st, _, err500) = get_json(&app.router, "/api/v1/geo/search?q=upstream500").await;
    assert_eq!(
        (st, err500["error"]["code"].as_str()),
        (StatusCode::BAD_GATEWAY, Some("BAD_GATEWAY"))
    );
    assert!(!err500.to_string().contains("secret upstream stack trace"));
    assert_eq!(
        get_json(&app.router, "/api/v1/geo/search?q=badjson")
            .await
            .0,
        StatusCode::BAD_GATEWAY
    );

    let timeout_app = TestApp::with_geocoder(Arc::new(CachedGeocoder::new(
        app.db.pool().clone(),
        PhotonGeocoder::with_timeout(&server.uri(), Duration::from_millis(80)),
    )))
    .await;
    assert_eq!(
        get_json(&timeout_app.router, "/api/v1/geo/search?q=slow")
            .await
            .0,
        StatusCode::BAD_GATEWAY
    );

    let (st, _, spec) = get_json(&app.router, "/api/openapi.json").await;
    assert_eq!(st, StatusCode::OK);
    assert!(
        spec["paths"]["/api/v1/geo/search"]["get"].is_object()
            && spec["components"]["schemas"]["GeoResult"].is_object()
    );
    server.verify().await;
    timeout_app.db.close().await;
    app.db.close().await;
}
