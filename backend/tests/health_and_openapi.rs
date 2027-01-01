use std::collections::HashSet;
use std::path::Path;

use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::Value;
use tempfile::TempDir;
use tower::ServiceExt;
use trip_planner_backend::app::test_support::TestApp;

async fn request_bytes(
    router: axum::Router,
    method: Method,
    uri: &str,
) -> (StatusCode, String, Vec<u8>) {
    // Omit Accept-Encoding so CompressionLayer returns raw bytes for binary signature/IHDR checks.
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
    let bytes = resp
        .into_body()
        .collect()
        .await
        .unwrap()
        .to_bytes()
        .to_vec();
    (status, ct, bytes)
}

async fn request(router: axum::Router, method: Method, uri: &str) -> (StatusCode, String, String) {
    let (status, ct, bytes) = request_bytes(router, method, uri).await;
    (status, ct, String::from_utf8(bytes).unwrap())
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

fn assert_valid_png(bytes: &[u8], expected_width: u32, expected_height: u32, uri: &str) {
    const PNG_SIG: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    assert!(
        bytes.len() >= 24,
        "{uri}: PNG too short ({} bytes)",
        bytes.len()
    );
    assert_eq!(&bytes[0..8], &PNG_SIG, "{uri}: invalid PNG signature");
    assert_eq!(
        &bytes[8..12],
        &13u32.to_be_bytes(),
        "{uri}: invalid IHDR length"
    );
    assert_eq!(&bytes[12..16], b"IHDR", "{uri}: missing IHDR chunk");
    let width = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
    let height = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
    assert_eq!(
        (width, height),
        (expected_width, expected_height),
        "{uri}: unexpected PNG dimensions"
    );
}

#[tokio::test]
async fn static_dir_serves_pwa_manifest_and_png_icons() {
    let public_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../frontend/public");
    let app = TestApp::with_static_dir(Some(public_dir)).await;

    let (st, ct, body) = request(app.router.clone(), Method::GET, "/manifest.webmanifest").await;
    assert_eq!(st, StatusCode::OK);
    assert!(ct.contains("application/manifest+json"), "ct={ct}");

    let manifest: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(manifest["name"], "Trip Planner");
    assert_eq!(manifest["short_name"], "Trips");
    assert!(manifest["description"]
        .as_str()
        .is_some_and(|s| !s.is_empty()));
    assert_eq!(manifest["id"], "/");
    assert_eq!(manifest["start_url"], "/");
    assert_eq!(manifest["scope"], "/");
    assert_eq!(manifest["display"], "standalone");
    assert_eq!(manifest["theme_color"], "#0284c7");
    assert_eq!(manifest["background_color"], "#f8fafc");

    let icons = manifest["icons"].as_array().expect("manifest icons array");
    assert!(icons
        .iter()
        .any(|i| i["sizes"] == "192x192" && i["type"] == "image/png" && i["purpose"] == "any"));
    assert!(icons
        .iter()
        .any(|i| i["sizes"] == "512x512" && i["type"] == "image/png" && i["purpose"] == "any"));
    assert!(icons.iter().any(|i| i["sizes"] == "512x512"
        && i["type"] == "image/png"
        && i["purpose"] == "maskable"));
    assert!(
        icons.iter().all(|i| i["purpose"] != "any maskable"),
        "avoid combined 'any maskable' purpose"
    );

    let mut checked = HashSet::new();
    for icon in icons {
        let src = icon["src"].as_str().expect("icon src");
        let sizes = icon["sizes"].as_str().expect("icon sizes");
        let (w, h) = sizes.split_once('x').expect("WxH sizes");
        let (w, h): (u32, u32) = (w.parse().unwrap(), h.parse().unwrap());
        if checked.insert((src.to_owned(), w, h)) {
            let (st, ct, bytes) = request_bytes(app.router.clone(), Method::GET, src).await;
            assert_eq!(st, StatusCode::OK, "{src}");
            assert!(ct.starts_with("image/png"), "{src}: ct={ct}");
            assert_valid_png(&bytes, w, h, src);
        }
    }

    let (st, ct, bytes) =
        request_bytes(app.router, Method::GET, "/icons/apple-touch-icon.png").await;
    assert_eq!(st, StatusCode::OK);
    assert!(ct.starts_with("image/png"), "ct={ct}");
    assert_valid_png(&bytes, 180, 180, "/icons/apple-touch-icon.png");

    app.db.close().await;
}
