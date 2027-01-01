use axum::body::Body;
use axum::http::{header, Method, Request};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;
use trip_planner_backend::app::test_support::TestApp;

async fn send(r: &axum::Router, m: &str, u: &str, b: Option<Value>) -> (u16, Value) {
    let mut rb = Request::builder()
        .method(Method::from_bytes(m.as_bytes()).unwrap())
        .uri(u);
    let body = match b {
        Some(v) => {
            rb = rb.header(header::CONTENT_TYPE, "application/json");
            Body::from(serde_json::to_vec(&v).unwrap())
        }
        None => Body::empty(),
    };
    let resp = r.clone().oneshot(rb.body(body).unwrap()).await.unwrap();
    let st = resp.status().as_u16();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let j = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap_or(Value::Null)
    };
    (st, j)
}

async fn ok(r: &axum::Router, m: &str, u: &str, b: Option<Value>, exp: u16) -> Value {
    let (st, j) = send(r, m, u, b).await;
    assert_eq!(st, exp, "{m} {u} -> {j}");
    j
}

fn id(v: &Value) -> String {
    v["id"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn transports_http_crud_validation_and_dynamic_day_linking() {
    let app = TestApp::new().await;
    let r = &app.router;
    let tj = json!({"title":"Kyoto","start_date":"2099-10-12","end_date":"2099-10-15"});
    let tid = id(&ok(r, "POST", "/api/v1/trips", Some(tj), 201).await);
    let tr_u = format!("/api/v1/trips/{tid}/transports");
    let days_u = format!("/api/v1/trips/{tid}/days");
    assert_eq!(ok(r, "GET", &tr_u, None, 200).await, json!([]));

    let aj = json!({"mode":"train","title":"  Nozomi 23  ","carrier":"  JR Central  ","reference_number":"  N23  ","booking_ref":"  PNR-1  ","departure_location":"  Tokyo Station  ","departure_lat":35.681,"departure_lng":139.767,"arrival_location":"  Kyoto Station  ","arrival_lat":34.985,"arrival_lng":135.758,"departure_date":"2099-10-12","departure_time":"09:00","arrival_date":"2099-10-12","arrival_time":"11:15","notes":"  Car 7  "});
    let ta = ok(r, "POST", &tr_u, Some(aj), 201).await;
    let a_id = id(&ta);
    assert_eq!(
        (&ta["mode"], &ta["title"]),
        (&json!("train"), &json!("Nozomi 23"))
    );
    assert_eq!(ta["booking_ref"], "PNR-1");
    let bj = json!({"mode":"flight","title":"NH201","departure_date":"2099-10-13","departure_time":"22:00","arrival_date":"2099-10-15","arrival_time":"06:30"});
    let b_id = id(&ok(r, "POST", &tr_u, Some(bj.clone()), 201).await);
    let cj = json!({"mode":"taxi","title":"Airport Limo","departure_date":"2099-10-12"});
    let c_id = id(&ok(r, "POST", &tr_u, Some(cj), 201).await);

    let list = ok(r, "GET", &tr_u, None, 200).await;
    let titles: Vec<_> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|x| &x["title"])
        .collect();
    assert_eq!(
        titles,
        [&json!("Airport Limo"), &json!("Nozomi 23"), &json!("NH201")]
    );
    let trip_u = format!("/api/v1/trips/{tid}");
    assert_eq!(ok(r, "GET", &trip_u, None, 200).await["transport_count"], 3);

    for (k, v) in [
        ("mode", json!("rocket")),
        ("title", json!("  ")),
        ("arrival_date", json!("2099-10-11")),
        ("departure_lat", json!(35.0)),
        ("arrival_lng", json!(135.0)),
        ("departure_time", json!("25:00")),
    ] {
        let mut bad = bj.clone();
        bad[k] = v;
        let (st, err) = send(r, "POST", &tr_u, Some(bad)).await;
        assert_eq!(
            (st, err["error"]["code"].as_str()),
            (400, Some("VALIDATION_ERROR"))
        );
    }
    let back = json!({"mode":"bus","title":"Back","departure_date":"2099-10-12","departure_time":"14:00","arrival_date":"2099-10-12","arrival_time":"10:00"});
    assert_eq!(send(r, "POST", &tr_u, Some(back)).await.0, 400);

    let days = ok(r, "GET", &days_u, None, 200).await;
    let da = days.as_array().unwrap();
    let roles: Vec<Vec<_>> = da
        .iter()
        .map(|d| {
            d["transports"]
                .as_array()
                .unwrap()
                .iter()
                .map(|t| (t["id"].as_str().unwrap(), t["day_role"].as_str().unwrap()))
                .collect()
        })
        .collect();
    assert_eq!(roles[0], [(&*c_id, "departure"), (&*a_id, "same_day")]);
    assert_eq!(roles[1], [(&*b_id, "departure")]);
    assert!(roles[2].is_empty());
    assert_eq!(roles[3], [(&*b_id, "arrival")]);

    let d1 = id(&da[0]);
    let pj = json!({"name":"Nishiki","category":"food","lat":35.0,"lng":135.7});
    let pl_u = format!("/api/v1/trips/{tid}/places");
    let pid = id(&ok(r, "POST", &pl_u, Some(pj), 201).await);
    let st_u = format!("/api/v1/days/{d1}/stops");
    let sid = id(&ok(r, "POST", &st_u, Some(json!({"place_id":pid})), 201).await);
    let pd = ok(
        r,
        "PATCH",
        &format!("/api/v1/days/{d1}"),
        Some(json!({"title":"Arrival"})),
        200,
    )
    .await;
    let re_u = format!("/api/v1/days/{d1}/stops/reorder");
    let rd = ok(r, "PUT", &re_u, Some(json!({"stop_ids":[sid]})), 200).await;
    assert_eq!(pd["transports"][1]["id"], a_id);
    assert_eq!(rd["transports"][1]["id"], a_id);

    let au = format!("/api/v1/transports/{a_id}");
    assert_eq!(
        send(r, "PATCH", &au, Some(json!({"arrival_date":"2099-10-11"})))
            .await
            .0,
        400
    );
    assert_eq!(
        send(r, "PATCH", &au, Some(json!({"arrival_time":"08:59"})))
            .await
            .0,
        400
    );
    let up = json!({"departure_lat":null,"departure_lng":null,"booking_ref":null,"arrival_date":"2099-10-13"});
    let patched = ok(r, "PATCH", &au, Some(up), 200).await;
    assert!(patched["departure_lat"].is_null() && patched["departure_lng"].is_null());
    assert!(patched["booking_ref"].is_null() && patched["arrival_date"] == "2099-10-13");
    let shifted = ok(r, "GET", &days_u, None, 200).await;
    assert_eq!(shifted[0]["transports"][1]["day_role"], "departure");
    assert_eq!(shifted[1]["transports"][0]["day_role"], "arrival");

    ok(r, "DELETE", &au, None, 204).await;
    assert_eq!(send(r, "PATCH", &au, Some(json!({}))).await.0, 404);
    let after = ok(r, "GET", &days_u, None, 200).await;
    assert_eq!(after[0]["transports"].as_array().unwrap().len(), 1);
    assert_eq!(after[0]["stops"].as_array().unwrap().len(), 1);

    ok(r, "DELETE", &trip_u, None, 204).await;
    let miss = "/api/v1/transports/00000000-0000-0000-0000-000000000000";
    for (m, u, b, exp) in [
        ("GET", "/api/v1/trips/bad/transports", None, 400),
        (
            "POST",
            "/api/v1/trips/bad/transports",
            Some(bj.clone()),
            400,
        ),
        ("PATCH", "/api/v1/transports/bad", Some(json!({})), 400),
        ("DELETE", "/api/v1/transports/bad", None, 400),
        ("GET", &tr_u, None, 404),
        ("POST", &tr_u, Some(bj), 404),
        ("DELETE", miss, None, 404),
    ] {
        assert_eq!(send(r, m, u, b).await.0, exp, "{m} {u}");
    }
    app.db.close().await;
}

#[tokio::test]
async fn openapi_spec_exposes_transports_paths_and_day_schemas() {
    let app = TestApp::new().await;
    let spec = ok(&app.router, "GET", "/api/openapi.json", None, 200).await;
    let col = &spec["paths"]["/api/v1/trips/{id}/transports"];
    let item = &spec["paths"]["/api/v1/transports/{id}"];
    assert!(col["get"].is_object() && col["post"].is_object());
    assert!(item["patch"].is_object() && item["delete"].is_object());
    let sc = &spec["components"]["schemas"];
    for n in [
        "TransportMode",
        "TransportDayRole",
        "Transport",
        "DayTransport",
        "CreateTransportRequest",
        "UpdateTransportRequest",
    ] {
        assert!(sc[n].is_object(), "missing {n}");
    }
    let dt = sc["DayTransport"].to_string();
    assert!(dt.contains("day_role") && dt.contains("Transport"));
    assert!(sc["DayWithStops"]["properties"]["transports"]
        .to_string()
        .contains("DayTransport"));
    app.db.close().await;
}
