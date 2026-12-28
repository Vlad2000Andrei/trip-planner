use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::Value;
use tempfile::TempDir;
use tower::ServiceExt;
use trip_planner_backend::app::test_support::TestApp;

async fn request(router: axum::Router, method: Method, uri: &str) -> (StatusCode, String, String) {
    let resp = router
        .oneshot(
            Request::builder()
                .method(method)
                .uri(uri)
                .body(Body::empty())
                .unwrap(),
        )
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
async fn health_returns_ok_then_503_when_pool_closed() {
    let app = TestApp::new().await;
    let (st, ct, body) = request(app.router.clone(), Method::GET, "/api/v1/health").await;
    assert_eq!(st, StatusCode::OK);
    assert!(ct.starts_with("application/json"), "ct={ct}");
    let json: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(
        (
            json["status"].as_str(),
            json["database"].as_str(),
            json["version"].as_str()
        ),
        (Some("ok"), Some("ok"), Some(env!("CARGO_PKG_VERSION")))
    );

    app.db.pool().close().await;
    let (st, ct, body) = request(app.router, Method::GET, "/api/v1/health").await;
    assert_eq!(st, StatusCode::SERVICE_UNAVAILABLE);
    assert!(ct.starts_with("application/json"), "ct={ct}");
    let json: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(json["error"]["code"], "SERVICE_UNAVAILABLE");
    assert!(!body.to_lowercase().contains("sqlx"));
}

#[tokio::test]
async fn openapi_and_swagger_ui_serve_expected_spec_url() {
    let app = TestApp::new().await;
    let (st, ct, body) = request(app.router.clone(), Method::GET, "/api/openapi.json").await;
    assert_eq!(st, StatusCode::OK);
    assert!(ct.starts_with("application/json"), "ct={ct}");
    let spec: Value = serde_json::from_str(&body).unwrap();
    assert!(spec["openapi"].as_str().unwrap_or("").starts_with("3.1."));
    assert!(spec["paths"]["/api/v1/health"]["get"].is_object());

    let (st, ct, html) = request(app.router.clone(), Method::GET, "/api/docs/").await;
    assert_eq!(st, StatusCode::OK);
    assert!(ct.contains("text/html") && html.to_lowercase().contains("swagger"));

    let (init_st, _, init_js) = request(
        app.router.clone(),
        Method::GET,
        "/api/docs/swagger-initializer.js",
    )
    .await;
    if init_st == StatusCode::OK {
        assert!(init_js.contains("/api/openapi.json"), "init_js={init_js}");
    } else {
        assert!(html.contains("/api/openapi.json"), "html={html}");
    }

    let bare_resp = app
        .router
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/api/docs")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let bare_st = bare_resp.status();
    if bare_st.is_redirection() {
        let loc = bare_resp
            .headers()
            .get(header::LOCATION)
            .and_then(|v| v.to_str().ok());
        assert_eq!(loc, Some("/api/docs/"), "status={bare_st} loc={loc:?}");
    } else {
        assert!(bare_st.is_success(), "status={bare_st}");
    }
    app.db.close().await;
}

#[tokio::test]
async fn unknown_api_routes_return_json_404_even_with_spa_fallback() {
    let dir = TempDir::new().unwrap();
    std::fs::write(dir.path().join("index.html"), "<html>spa</html>").unwrap();
    std::fs::write(dir.path().join("manifest.webmanifest"), r#"{"name":"TP"}"#).unwrap();

    let app = TestApp::with_static_dir(Some(dir.path().to_path_buf())).await;
    for (method, uri) in [
        (Method::GET, "/api"),
        (Method::GET, "/api/"),
        (Method::GET, "/api/v1"),
        (Method::GET, "/api/v1/"),
        (Method::GET, "/api/unknown"),
        (Method::GET, "/api/v1/unknown"),
        (Method::POST, "/api/v1/unknown"),
    ] {
        let (st, ct, body) = request(app.router.clone(), method.clone(), uri).await;
        assert_eq!(st, StatusCode::NOT_FOUND, "{method} {uri}");
        assert!(ct.starts_with("application/json"), "{method} {uri} ct={ct}");
        let json: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(json["error"]["code"], "NOT_FOUND");
    }

    let (st, ct, body) = request(app.router.clone(), Method::GET, "/trips/tokyo").await;
    assert_eq!(st, StatusCode::OK);
    assert!(ct.contains("text/html") && body.contains("spa"));

    let (st, ct, _) = request(app.router, Method::GET, "/manifest.webmanifest").await;
    assert_eq!(st, StatusCode::OK);
    assert!(ct.contains("application/manifest+json"), "ct={ct}");
    app.db.close().await;
}
