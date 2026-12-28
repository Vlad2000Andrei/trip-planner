use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;
use trip_planner_backend::app::test_support::TestApp;

async fn send_json(
    router: &axum::Router,
    method: Method,
    uri: &str,
    payload: Option<Value>,
) -> (StatusCode, String, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    let body = match payload {
        Some(v) => {
            builder = builder.header(header::CONTENT_TYPE, "application/json");
            Body::from(serde_json::to_vec(&v).unwrap())
        }
        None => Body::empty(),
    };
    let resp = router
        .clone()
        .oneshot(builder.body(body).unwrap())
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
    let json = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap_or(Value::Null)
    };
    (status, ct, json)
}

#[tokio::test]
async fn trips_http_crud_lifecycle_and_validation() {
    let app = TestApp::new().await;
    let r = &app.router;

    let (st, ct, list) = send_json(r, Method::GET, "/api/v1/trips", None).await;
    assert_eq!(st, StatusCode::OK);
    assert!(ct.starts_with("application/json"));
    assert_eq!(list, json!([]));

    let (st, _, draft) = send_json(
        r,
        Method::POST,
        "/api/v1/trips",
        Some(json!({ "title": "  Sicily Ideas  ", "description": "  " })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    assert_eq!(draft["title"], "Sicily Ideas");
    assert_eq!(draft["description"], Value::Null);
    assert_eq!(draft["status"], "draft");
    assert_eq!(draft["day_count"], 0);
    assert_eq!(draft["default_zoom"], 12.0);
    let draft_id = draft["id"].as_str().unwrap().to_owned();

    let (st, _, tokyo) = send_json(
        r,
        Method::POST,
        "/api/v1/trips",
        Some(json!({
            "title": "Tokyo",
            "description": "Autumn trip",
            "start_date": "2099-06-10",
            "end_date": "2099-06-12",
            "center_lat": 35.68,
            "center_lng": 139.76,
            "default_zoom": 13.0
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    assert_eq!(tokyo["status"], "upcoming");
    assert_eq!(tokyo["day_count"], 3);
    assert_eq!(tokyo["default_zoom"], 13.0);
    let tokyo_id = tokyo["id"].as_str().unwrap().to_owned();

    let day_count_db: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM days WHERE trip_id = ?1")
        .bind(&tokyo_id)
        .fetch_one(app.db.pool())
        .await
        .unwrap();
    assert_eq!(day_count_db, 3);

    let (st, _, list) = send_json(r, Method::GET, "/api/v1/trips", None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(list.as_array().unwrap().len(), 2);

    let (st, _, fetched) =
        send_json(r, Method::GET, &format!("/api/v1/trips/{tokyo_id}"), None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(fetched["id"], tokyo_id);
    assert_eq!(fetched["day_count"], 3);

    let missing_id = "00000000-0000-0000-0000-000000000000";
    let (st, _, err) =
        send_json(r, Method::GET, &format!("/api/v1/trips/{missing_id}"), None).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    assert_eq!(err["error"]["code"], "NOT_FOUND");

    let (st, _, updated) = send_json(
        r,
        Method::PATCH,
        &format!("/api/v1/trips/{tokyo_id}"),
        Some(json!({ "title": "Tokyo & Nikko", "end_date": "2099-06-13", "center_lat": null, "center_lng": null })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(updated["title"], "Tokyo & Nikko");
    assert_eq!(updated["day_count"], 4);
    assert_eq!(updated["center_lat"], Value::Null);
    assert_eq!(updated["center_lng"], Value::Null);

    for bad_payload in [
        json!({ "title": "   " }),
        json!({ "title": "Bad", "start_date": "2099-06-01" }),
        json!({ "title": "Bad", "start_date": "2099-06-10", "end_date": "2099-06-01" }),
        json!({ "title": "Bad", "start_date": "2099-01-01", "end_date": "2100-01-01" }),
        json!({ "title": "Bad", "center_lat": 95.0, "center_lng": 0.0 }),
        json!({ "title": "Bad", "default_zoom": 25.0 }),
    ] {
        let (st, _, err) = send_json(r, Method::POST, "/api/v1/trips", Some(bad_payload)).await;
        assert_eq!(st, StatusCode::BAD_REQUEST);
        assert_eq!(err["error"]["code"], "VALIDATION_ERROR");
    }

    let (st, _, body) = send_json(
        r,
        Method::DELETE,
        &format!("/api/v1/trips/{draft_id}"),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT);
    assert_eq!(body, Value::Null);

    let (st, _, _) = send_json(
        r,
        Method::DELETE,
        &format!("/api/v1/trips/{tokyo_id}"),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT);
    let remaining_days: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM days WHERE trip_id = ?1")
        .bind(&tokyo_id)
        .fetch_one(app.db.pool())
        .await
        .unwrap();
    assert_eq!(remaining_days, 0);

    let (st, _, _) = send_json(r, Method::GET, &format!("/api/v1/trips/{draft_id}"), None).await;
    assert_eq!(st, StatusCode::NOT_FOUND);

    let (st, _, err) = send_json(
        r,
        Method::DELETE,
        &format!("/api/v1/trips/{missing_id}"),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NOT_FOUND);
    assert_eq!(err["error"]["code"], "NOT_FOUND");

    app.db.close().await;
}

#[tokio::test]
async fn trips_patch_returns_409_day_has_stops_and_force_true_preserves_places() {
    let app = TestApp::new().await;
    let r = &app.router;

    let (st, _, trip) = send_json(
        r,
        Method::POST,
        "/api/v1/trips",
        Some(json!({ "title": "Osaka", "start_date": "2099-07-01", "end_date": "2099-07-03" })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    let trip_id = trip["id"].as_str().unwrap().to_owned();

    let day3_id: String =
        sqlx::query_scalar("SELECT id FROM days WHERE trip_id = ?1 AND date = '2099-07-03'")
            .bind(&trip_id)
            .fetch_one(app.db.pool())
            .await
            .unwrap();

    sqlx::query("INSERT INTO places (id, trip_id, name, category, lat, lng, created_at, updated_at) VALUES ('p1', ?1, 'Kuromon', 'food', 34.66, 135.50, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')")
        .bind(&trip_id).execute(app.db.pool()).await.unwrap();
    sqlx::query("INSERT INTO day_stops (id, day_id, place_id, position, created_at, updated_at) VALUES ('s1', ?1, 'p1', 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')")
        .bind(&day3_id).execute(app.db.pool()).await.unwrap();

    for suffix in ["", "?force=false"] {
        let (st, _, err) = send_json(
            r,
            Method::PATCH,
            &format!("/api/v1/trips/{trip_id}{suffix}"),
            Some(json!({ "end_date": "2099-07-02" })),
        )
        .await;
        assert_eq!(st, StatusCode::CONFLICT, "suffix={suffix}");
        assert_eq!(err["error"]["code"], "DAY_HAS_STOPS");
        let affected = err["error"]["details"]["affected_days"].as_array().unwrap();
        assert_eq!(affected.len(), 1);
        assert_eq!(affected[0]["day_id"], day3_id);
        assert_eq!(affected[0]["date"], "2099-07-03");
        assert_eq!(affected[0]["stop_count"], 1);
    }

    let (st, _, current) =
        send_json(r, Method::GET, &format!("/api/v1/trips/{trip_id}"), None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(current["day_count"], 3);

    let (st, _, forced) = send_json(
        r,
        Method::PATCH,
        &format!("/api/v1/trips/{trip_id}?force=true"),
        Some(json!({ "end_date": "2099-07-02" })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(forced["day_count"], 2);
    assert_eq!(forced["place_count"], 1);

    let places_remaining: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM places WHERE trip_id = ?1")
            .bind(&trip_id)
            .fetch_one(app.db.pool())
            .await
            .unwrap();
    assert_eq!(places_remaining, 1);

    app.db.close().await;
}

#[tokio::test]
async fn openapi_spec_exposes_trips_paths_params_and_schemas() {
    let app = TestApp::new().await;

    let (st, _, spec) = send_json(&app.router, Method::GET, "/api/openapi.json", None).await;
    assert_eq!(st, StatusCode::OK);

    let trips_path = &spec["paths"]["/api/v1/trips"];
    assert!(trips_path["get"].is_object());
    assert!(trips_path["post"].is_object());

    let trip_by_id = &spec["paths"]["/api/v1/trips/{id}"];
    assert!(trip_by_id["get"].is_object());
    assert!(trip_by_id["patch"].is_object());
    assert!(trip_by_id["delete"].is_object());

    let patch_params = trip_by_id["patch"]["parameters"].as_array().unwrap();
    assert!(patch_params
        .iter()
        .any(|p| p["name"] == "force" && p["in"] == "query"));

    let schemas = &spec["components"]["schemas"];
    for schema_name in [
        "TripSummary",
        "TripStatus",
        "CreateTripRequest",
        "UpdateTripRequest",
        "ConflictingDay",
        "ErrorResponse",
        "ErrorBody",
    ] {
        assert!(
            schemas[schema_name].is_object(),
            "missing schema {schema_name}"
        );
    }

    app.db.close().await;
}
