use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;
use trip_planner_backend::app::test_support::TestApp;

async fn send(
    r: &axum::Router,
    method: Method,
    uri: &str,
    payload: Option<Value>,
) -> (StatusCode, String, Value) {
    let mut b = Request::builder().method(method).uri(uri);
    let body = match payload {
        Some(v) => {
            b = b.header(header::CONTENT_TYPE, "application/json");
            Body::from(serde_json::to_vec(&v).unwrap())
        }
        None => Body::empty(),
    };
    let resp = r.clone().oneshot(b.body(body).unwrap()).await.unwrap();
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

async fn create_trip(r: &axum::Router, title: &str, start: &str, end: &str) -> String {
    let p = json!({ "title": title, "start_date": start, "end_date": end });
    let (st, _, trip) = send(r, Method::POST, "/api/v1/trips", Some(p)).await;
    assert_eq!(st, StatusCode::CREATED);
    trip["id"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn places_http_crud_filters_and_validation() {
    let app = TestApp::new().await;
    let r = &app.router;
    let trip_id = create_trip(r, "Kyoto", "2099-10-12", "2099-10-14").await;
    let url = format!("/api/v1/trips/{trip_id}/places");

    let (st, ct, empty) = send(r, Method::GET, &url, None).await;
    assert_eq!((st, empty), (StatusCode::OK, json!([])));
    assert!(ct.starts_with("application/json"));

    let (st, _, nishiki) = send(
        r,
        Method::POST,
        &url,
        Some(json!({
            "name": "  Nishiki Market  ",
            "category": "food",
            "priority": "must_do",
            "lat": 35.005,
            "lng": 135.765,
            "address": "  Nakagyo Ward  ",
            "neighborhood": "  Nakagyo  ",
            "url": "https://nishiki.example/guide",
            "estimated_duration_min": 90,
            "tags": ["Covered", "covered", "  100%_local  "],
            "notes": "  Try matcha sweets  "
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    assert_eq!(nishiki["trip_id"], trip_id);
    assert_eq!(nishiki["name"], "Nishiki Market");
    assert_eq!(nishiki["category"], "food");
    assert_eq!(nishiki["priority"], "must_do");
    assert_eq!(nishiki["status"], "shortlist");
    assert_eq!(nishiki["tags"], json!(["Covered", "100%_local"]));
    assert_eq!(nishiki["scheduled_days"], json!([]));
    let nishiki_id = nishiki["id"].as_str().unwrap().to_owned();

    let (st, _, bar) = send(
        r,
        Method::POST,
        &url,
        Some(json!({
            "name": "L'Escamoteur",
            "category": "drinks",
            "priority": "backup",
            "status": "visited",
            "lat": 35.003,
            "lng": 135.771,
            "address": "Pontocho Alley"
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    assert_eq!(
        (&bar["priority"], &bar["status"]),
        (&json!("backup"), &json!("visited"))
    );
    let bar_id = bar["id"].as_str().unwrap().to_owned();

    let (st, _, cafe) = send(
        r,
        Method::POST,
        &url,
        Some(json!({ "name": "Weekenders Coffee", "category": "coffee", "lat": 35.006, "lng": 135.762 })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    assert_eq!(
        (&cafe["priority"], &cafe["status"]),
        (&json!("idea"), &json!("shortlist"))
    );

    for (query, expected_len, expected_first) in [
        ("?category=food", 1, Some(nishiki_id.as_str())),
        ("?priority=backup&status=visited", 1, Some(bar_id.as_str())),
        ("?q=pontocho", 1, Some(bar_id.as_str())),
        ("?q=nakagyo", 1, Some(nishiki_id.as_str())),
        ("?q=matcha", 1, Some(nishiki_id.as_str())),
        ("?q=100%25_", 1, Some(nishiki_id.as_str())),
        ("?q=%20%20", 3, None),
    ] {
        let (st, _, items) = send(r, Method::GET, &format!("{url}{query}"), None).await;
        assert_eq!(st, StatusCode::OK, "query={query}");
        let arr = items.as_array().unwrap();
        assert_eq!(arr.len(), expected_len, "query={query}");
        if let Some(id) = expected_first {
            assert_eq!(arr[0]["id"], id, "query={query}");
        }
    }

    let (st, _, patched) = send(
        r,
        Method::PATCH,
        &format!("/api/v1/places/{nishiki_id}"),
        Some(json!({
            "status": "visited",
            "url": null,
            "estimated_duration_min": null,
            "notes": null,
            "tags": ["Market", "market", "morning"]
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(
        (&patched["name"], &patched["status"]),
        (&json!("Nishiki Market"), &json!("visited"))
    );
    assert_eq!(
        (
            &patched["url"],
            &patched["estimated_duration_min"],
            &patched["notes"]
        ),
        (&Value::Null, &Value::Null, &Value::Null)
    );
    assert_eq!(patched["tags"], json!(["Market", "morning"]));

    for bad_payload in [
        json!({ "name": "   ", "category": "food", "lat": 35.0, "lng": 135.7 }),
        json!({ "name": "Bad", "category": "food", "lat": 95.0, "lng": 135.7 }),
        json!({ "name": "Bad", "category": "food", "lat": 35.0, "lng": 185.0 }),
        json!({ "name": "Bad", "category": "food", "lat": 35.0, "lng": 135.7, "url": "ftp://bad.example" }),
        json!({ "name": "Bad", "category": "food", "lat": 35.0, "lng": 135.7, "url": "" }),
        json!({ "name": "Bad", "category": "food", "lat": 35.0, "lng": 135.7, "estimated_duration_min": 0 }),
    ] {
        let (st, _, err) = send(r, Method::POST, &url, Some(bad_payload)).await;
        assert_eq!(
            (st, err["error"]["code"].as_str()),
            (StatusCode::BAD_REQUEST, Some("VALIDATION_ERROR"))
        );
    }

    let (st, _, body) = send(r, Method::DELETE, &format!("/api/v1/places/{bar_id}"), None).await;
    assert_eq!((st, body), (StatusCode::NO_CONTENT, Value::Null));

    let patch_gone = Some(json!({ "name": "Gone" }));
    let (st, _, err) = send(
        r,
        Method::PATCH,
        &format!("/api/v1/places/{bar_id}"),
        patch_gone,
    )
    .await;
    assert_eq!(
        (st, err["error"]["code"].as_str()),
        (StatusCode::NOT_FOUND, Some("NOT_FOUND"))
    );

    app.db.close().await;
}

#[tokio::test]
async fn places_http_scheduled_days_projection_and_cascade_delete() {
    let app = TestApp::new().await;
    let r = &app.router;
    let trip_id = create_trip(r, "Kyoto", "2099-10-12", "2099-10-14").await;
    let url = format!("/api/v1/trips/{trip_id}/places");

    let days: Vec<String> =
        sqlx::query_scalar("SELECT id FROM days WHERE trip_id = ?1 ORDER BY date ASC")
            .bind(&trip_id)
            .fetch_all(app.db.pool())
            .await
            .unwrap();
    assert_eq!(days.len(), 3);

    let (_, _, scheduled_place) = send(
        r,
        Method::POST,
        &url,
        Some(json!({ "name": "Fushimi Inari", "category": "activity", "priority": "must_do", "lat": 34.967, "lng": 135.772 })),
    )
    .await;
    let sched_id = scheduled_place["id"].as_str().unwrap().to_owned();

    let (_, _, unscheduled_place) = send(
        r,
        Method::POST,
        &url,
        Some(json!({ "name": "Kamo River", "category": "other", "lat": 35.004, "lng": 135.771 })),
    )
    .await;
    let unsched_id = unscheduled_place["id"].as_str().unwrap().to_owned();

    for (sid, did, pos) in [("stop-d3", &days[2], 0), ("stop-d1", &days[0], 1)] {
        sqlx::query("INSERT INTO day_stops (id, day_id, place_id, position, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')")
            .bind(sid).bind(did).bind(&sched_id).bind(pos).execute(app.db.pool()).await.unwrap();
    }

    let expected_sched = json!([
        { "day_id": days[0], "date": "2099-10-12", "day_number": 1, "stop_id": "stop-d1" },
        { "day_id": days[2], "date": "2099-10-14", "day_number": 3, "stop_id": "stop-d3" }
    ]);

    let (st, _, only_sched) = send(r, Method::GET, &format!("{url}?unscheduled=false"), None).await;
    assert_eq!(st, StatusCode::OK);
    let arr = only_sched.as_array().unwrap();
    assert_eq!(arr.len(), 1);
    assert_eq!(
        (&arr[0]["id"], &arr[0]["scheduled_days"]),
        (&json!(sched_id), &expected_sched)
    );

    let (st, _, only_unsched) =
        send(r, Method::GET, &format!("{url}?unscheduled=true"), None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(only_unsched.as_array().unwrap().len(), 1);
    assert_eq!(only_unsched[0]["id"], unsched_id);

    let combo = "?category=activity&priority=must_do&unscheduled=false&q=fushimi";
    let (st, _, combined) = send(r, Method::GET, &format!("{url}{combo}"), None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(combined.as_array().unwrap().len(), 1);
    assert_eq!(combined[0]["id"], sched_id);

    let note_patch = Some(json!({ "notes": "Early morning" }));
    let (st, _, patched) = send(
        r,
        Method::PATCH,
        &format!("/api/v1/places/{sched_id}"),
        note_patch,
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(patched["scheduled_days"], expected_sched);

    sqlx::query("DELETE FROM day_stops WHERE place_id = ?1")
        .bind(&sched_id)
        .execute(app.db.pool())
        .await
        .unwrap();
    let (st, _, all_unsched) = send(r, Method::GET, &format!("{url}?unscheduled=true"), None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(all_unsched.as_array().unwrap().len(), 2);

    sqlx::query("INSERT INTO day_stops (id, day_id, place_id, position, created_at, updated_at) VALUES ('stop-del', ?1, ?2, 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')")
        .bind(&days[1]).bind(&sched_id).execute(app.db.pool()).await.unwrap();
    let (st, _, _) = send(
        r,
        Method::DELETE,
        &format!("/api/v1/places/{sched_id}"),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::NO_CONTENT);

    let stop_cnt: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM day_stops")
        .fetch_one(app.db.pool())
        .await
        .unwrap();
    let day_cnt: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM days WHERE trip_id = ?1")
        .bind(&trip_id)
        .fetch_one(app.db.pool())
        .await
        .unwrap();
    assert_eq!((stop_cnt, day_cnt), (0, 3));

    app.db.close().await;
}

#[tokio::test]
async fn openapi_spec_exposes_places_paths_params_and_enums() {
    let app = TestApp::new().await;
    let (st, _, spec) = send(&app.router, Method::GET, "/api/openapi.json", None).await;
    assert_eq!(st, StatusCode::OK);

    let trip_places = &spec["paths"]["/api/v1/trips/{id}/places"];
    assert!(trip_places["get"].is_object() && trip_places["post"].is_object());

    let get_params = trip_places["get"]["parameters"].as_array().unwrap();
    assert!(get_params
        .iter()
        .any(|p| p["name"] == "id" && p["in"] == "path"));
    for q_param in ["category", "priority", "status", "unscheduled", "q"] {
        assert!(
            get_params
                .iter()
                .any(|p| p["name"] == q_param && p["in"] == "query"),
            "missing query param {q_param}"
        );
    }

    let place_by_id = &spec["paths"]["/api/v1/places/{id}"];
    assert!(place_by_id["patch"].is_object() && place_by_id["delete"].is_object());

    let schemas = &spec["components"]["schemas"];
    for name in [
        "Place",
        "PlaceCategory",
        "PlacePriority",
        "PlaceStatus",
        "ScheduledDayRef",
        "CreatePlaceRequest",
        "UpdatePlaceRequest",
    ] {
        assert!(schemas[name].is_object(), "missing schema {name}");
    }
    assert_eq!(
        schemas["PlaceCategory"]["enum"],
        json!(["food", "coffee", "drinks", "activity", "other"])
    );
    assert_eq!(
        schemas["PlacePriority"]["enum"],
        json!(["must_do", "idea", "backup"])
    );
    assert_eq!(
        schemas["PlaceStatus"]["enum"],
        json!(["shortlist", "visited", "skipped"])
    );

    app.db.close().await;
}
