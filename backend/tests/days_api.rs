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

async fn ok(r: &axum::Router, m: Method, uri: &str, body: Option<Value>, exp: StatusCode) -> Value {
    let (st, ct, json) = send(r, m, uri, body).await;
    assert_eq!(st, exp);
    if exp != StatusCode::NO_CONTENT {
        assert!(ct.starts_with("application/json"), "ct={ct}");
    }
    json
}

async fn err(r: &axum::Router, m: Method, uri: &str, body: Value, exp: StatusCode, code: &str) {
    let (st, _, json) = send(r, m, uri, Some(body)).await;
    assert_eq!((st, json["error"]["code"].as_str()), (exp, Some(code)));
}

async fn mk_trip(r: &axum::Router, title: &str, start: &str, end: &str) -> String {
    let body = json!({ "title": title, "start_date": start, "end_date": end });
    ok(
        r,
        Method::POST,
        "/api/v1/trips",
        Some(body),
        StatusCode::CREATED,
    )
    .await["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

async fn mk_place(r: &axum::Router, trip_id: &str, name: &str, cat: &str) -> String {
    let body = json!({ "name": name, "category": cat, "lat": 35.0, "lng": 135.7 });
    let uri = format!("/api/v1/trips/{trip_id}/places");
    ok(r, Method::POST, &uri, Some(body), StatusCode::CREATED).await["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

fn stop_ids(day: &Value) -> Vec<String> {
    day["stops"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["id"].as_str().unwrap().to_owned())
        .collect()
}

#[tokio::test]
async fn days_and_stops_http_lifecycle_reorder_and_unscheduled() {
    let app = TestApp::new().await;
    let r = &app.router;
    let trip_id = mk_trip(r, "Kyoto", "2099-10-12", "2099-10-14").await;
    let other_id = mk_trip(r, "Tokyo", "2099-11-01", "2099-11-01").await;

    let p1 = mk_place(r, &trip_id, "Nishiki Market", "food").await;
    let p2 = mk_place(r, &trip_id, "Kiyomizu-dera", "activity").await;
    let p3 = mk_place(r, &trip_id, "Weekenders Coffee", "coffee").await;
    let p_foreign = mk_place(r, &other_id, "Senso-ji", "activity").await;

    let days_u = format!("/api/v1/trips/{trip_id}/days");
    let days_upper = format!("/api/v1/trips/{}/days", trip_id.to_uppercase());
    let days = ok(r, Method::GET, &days_upper, None, StatusCode::OK).await;
    let arr = days.as_array().unwrap();
    assert_eq!(arr.len(), 3);
    assert_eq!(
        arr.iter()
            .map(|d| d["day_number"].as_i64().unwrap())
            .collect::<Vec<_>>(),
        [1, 2, 3]
    );
    assert_eq!(
        (
            &arr[0]["stops"],
            &arr[0]["staying_accommodations"],
            &arr[0]["check_out_accommodations"],
            &arr[0]["transports"]
        ),
        (&json!([]), &json!([]), &json!([]), &json!([]))
    );
    let day1 = arr[0]["id"].as_str().unwrap().to_owned();
    let day2 = arr[1]["id"].as_str().unwrap().to_owned();
    let d1_stops_u = format!("/api/v1/days/{day1}/stops");

    // Missing place_id (valid UUID) -> 404; foreign-trip place -> 400
    let miss = json!({ "place_id": "00000000-0000-0000-0000-000000000000" });
    err(
        r,
        Method::POST,
        &d1_stops_u,
        miss,
        StatusCode::NOT_FOUND,
        "NOT_FOUND",
    )
    .await;
    err(
        r,
        Method::POST,
        &d1_stops_u,
        json!({ "place_id": p_foreign }),
        StatusCode::BAD_REQUEST,
        "VALIDATION_ERROR",
    )
    .await;

    // Schedule P1 (uppercase UUID normalization), P2 at position 0, P3 appended
    let s1_body = json!({ "place_id": p1.to_uppercase(), "start_time": "09:00", "duration_min": 60, "travel_mode_to_next": "walk", "notes": "Morning" });
    let s1 = ok(
        r,
        Method::POST,
        &format!("/api/v1/days/{}/stops", day1.to_uppercase()),
        Some(s1_body),
        StatusCode::CREATED,
    )
    .await;
    assert_eq!(
        (&s1["position"], &s1["place"]["id"]),
        (&json!(0), &json!(p1))
    );
    let s1_id = s1["id"].as_str().unwrap().to_owned();

    let s2 = ok(
        r,
        Method::POST,
        &d1_stops_u,
        Some(json!({ "place_id": p2, "position": 0 })),
        StatusCode::CREATED,
    )
    .await;
    assert_eq!(s2["position"], 0);
    let s2_id = s2["id"].as_str().unwrap().to_owned();

    let s3 = ok(
        r,
        Method::POST,
        &d1_stops_u,
        Some(json!({ "place_id": p3 })),
        StatusCode::CREATED,
    )
    .await;
    assert_eq!(s3["position"], 2);
    let s3_id = s3["id"].as_str().unwrap().to_owned();

    // Duplicate same-day schedule -> 409; different day -> 201
    err(
        r,
        Method::POST,
        &d1_stops_u,
        json!({ "place_id": p1 }),
        StatusCode::CONFLICT,
        "PLACE_ALREADY_SCHEDULED",
    )
    .await;
    let s_day2 = ok(
        r,
        Method::POST,
        &format!("/api/v1/days/{day2}/stops"),
        Some(json!({ "place_id": p1 })),
        StatusCode::CREATED,
    )
    .await;
    assert_eq!(s_day2["day_id"], day2);

    // Patch day & clear nullable fields
    let d1_u = format!("/api/v1/days/{day1}");
    let p_day = ok(r, Method::PATCH, &d1_u, Some(json!({ "title": "  Higashiyama  ", "default_travel_mode": "transit", "notes": "Early" })), StatusCode::OK).await;
    assert_eq!(
        (&p_day["title"], &p_day["default_travel_mode"]),
        (&json!("Higashiyama"), &json!("transit"))
    );
    let c_day = ok(
        r,
        Method::PATCH,
        &d1_u,
        Some(json!({ "title": null, "notes": null })),
        StatusCode::OK,
    )
    .await;
    assert_eq!(
        (
            &c_day["title"],
            &c_day["notes"],
            &c_day["default_travel_mode"]
        ),
        (&Value::Null, &Value::Null, &json!("transit"))
    );

    // Patch stop, reject bad start_time, and clear nullable overrides
    let s1_u = format!("/api/v1/stops/{s1_id}");
    err(
        r,
        Method::PATCH,
        &s1_u,
        json!({ "start_time": "25:00" }),
        StatusCode::BAD_REQUEST,
        "VALIDATION_ERROR",
    )
    .await;
    let clr = ok(r, Method::PATCH, &s1_u, Some(json!({ "start_time": null, "duration_min": null, "travel_mode_to_next": null, "notes": null })), StatusCode::OK).await;
    assert_eq!(
        (
            &clr["start_time"],
            &clr["duration_min"],
            &clr["travel_mode_to_next"],
            &clr["notes"]
        ),
        (&Value::Null, &Value::Null, &Value::Null, &Value::Null)
    );

    // Reorder stops (incl. uppercase UUID normalization) and reject invalid sets atomically
    let reord_u = format!("/api/v1/days/{day1}/stops/reorder");
    let reord = ok(
        r,
        Method::PUT,
        &reord_u,
        Some(json!({ "stop_ids": [s3_id.to_uppercase(), s1_id, s2_id] })),
        StatusCode::OK,
    )
    .await;
    let expected_order = vec![s3_id.clone(), s1_id.clone(), s2_id.clone()];
    assert_eq!(stop_ids(&reord), expected_order);

    let s_d2_id = s_day2["id"].as_str().unwrap();
    for bad in [
        json!({ "stop_ids": [s3_id, s1_id] }),
        json!({ "stop_ids": [s3_id, s3_id, s2_id] }),
        json!({ "stop_ids": [s3_id, s1_id, s_d2_id] }),
    ] {
        err(
            r,
            Method::PUT,
            &reord_u,
            bad,
            StatusCode::BAD_REQUEST,
            "VALIDATION_ERROR",
        )
        .await;
    }
    let kept = ok(r, Method::GET, &days_u, None, StatusCode::OK).await;
    assert_eq!(stop_ids(&kept[0]), expected_order);

    // Delete s1 -> compacts positions; delete s2 -> leaves P2 unscheduled without deleting place
    assert_eq!(
        ok(r, Method::DELETE, &s1_u, None, StatusCode::NO_CONTENT).await,
        Value::Null
    );
    let after = ok(r, Method::GET, &days_u, None, StatusCode::OK).await;
    let d1_stops = after[0]["stops"].as_array().unwrap();
    assert_eq!(d1_stops.len(), 2);
    assert_eq!(
        (&d1_stops[0]["id"], &d1_stops[0]["position"]),
        (&json!(s3_id), &json!(0))
    );
    assert_eq!(
        (&d1_stops[1]["id"], &d1_stops[1]["position"]),
        (&json!(s2_id), &json!(1))
    );

    ok(
        r,
        Method::DELETE,
        &format!("/api/v1/stops/{s2_id}"),
        None,
        StatusCode::NO_CONTENT,
    )
    .await;
    let unsched = ok(
        r,
        Method::GET,
        &format!("/api/v1/trips/{trip_id}/places?unscheduled=true"),
        None,
        StatusCode::OK,
    )
    .await;
    let u_arr = unsched.as_array().unwrap();
    assert_eq!(u_arr.len(), 1);
    assert_eq!(
        (&u_arr[0]["id"], &u_arr[0]["scheduled_days"]),
        (&json!(p2), &json!([]))
    );

    app.db.close().await;
}

#[tokio::test]
async fn openapi_spec_exposes_days_and_stops_paths_and_schemas() {
    let app = TestApp::new().await;
    let spec = ok(
        &app.router,
        Method::GET,
        "/api/openapi.json",
        None,
        StatusCode::OK,
    )
    .await;

    let paths = &spec["paths"];
    assert!(paths["/api/v1/trips/{id}/days"]["get"].is_object());
    assert!(paths["/api/v1/days/{id}"]["patch"].is_object());
    assert!(paths["/api/v1/days/{id}/stops"]["post"].is_object());
    assert!(paths["/api/v1/stops/{id}"]["patch"].is_object());
    assert!(paths["/api/v1/stops/{id}"]["delete"].is_object());
    assert!(paths["/api/v1/days/{id}/stops/reorder"]["put"].is_object());

    let schemas = &spec["components"]["schemas"];
    for name in [
        "TravelMode",
        "DayStopPlace",
        "DayStop",
        "DayWithStops",
        "UpdateDayRequest",
        "AddDayStopRequest",
        "UpdateDayStopRequest",
        "ReorderStopsRequest",
    ] {
        assert!(schemas[name].is_object(), "missing schema {name}");
    }
    assert_eq!(
        schemas["TravelMode"]["enum"],
        json!(["walk", "bike", "drive", "transit"])
    );

    app.db.close().await;
}
