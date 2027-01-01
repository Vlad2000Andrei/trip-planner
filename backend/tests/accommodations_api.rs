use axum::body::Body;
use axum::http::{header, Method, Request};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;
use trip_planner_backend::app::test_support::TestApp;

async fn raw(r: &axum::Router, m: &str, u: &str, body: Option<Value>) -> (u16, String, Value) {
    let mut b = Request::builder()
        .method(Method::from_bytes(m.as_bytes()).unwrap())
        .uri(u);
    let body = match body {
        Some(v) => {
            b = b.header(header::CONTENT_TYPE, "application/json");
            Body::from(serde_json::to_vec(&v).unwrap())
        }
        None => Body::empty(),
    };
    let resp = r.clone().oneshot(b.body(body).unwrap()).await.unwrap();
    let ct = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_owned();
    let st = resp.status().as_u16();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    (
        st,
        ct,
        if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes).unwrap_or(Value::Null)
        },
    )
}

async fn ok(r: &axum::Router, m: &str, u: &str, body: Option<Value>, exp: u16) -> Value {
    let (st, ct, j) = raw(r, m, u, body).await;
    assert_eq!(st, exp, "{m} {u} -> {j}");
    if exp != 204 {
        assert!(ct.starts_with("application/json"), "ct={ct}");
    }
    j
}

fn id(v: &Value) -> String {
    v["id"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn accommodations_http_crud_validation_and_dynamic_day_linking() {
    let app = TestApp::new().await;
    let r = &app.router;
    let tj = json!({"title":"Kyoto","start_date":"2099-10-12","end_date":"2099-10-15"});
    let tid = id(&ok(r, "POST", "/api/v1/trips", Some(tj), 201).await);
    let (acc_u, days_u) = (
        format!("/api/v1/trips/{tid}/accommodations"),
        format!("/api/v1/trips/{tid}/days"),
    );
    assert_eq!(ok(r, "GET", &acc_u, None, 200).await, json!([]));

    let aj = json!({"name":"  Ace Hotel Kyoto  ","address":"  Nakagyo  ","lat":35.008,"lng":135.76,"check_in_date":"2099-10-12","check_in_time":"15:00","check_out_date":"2099-10-14","check_out_time":"11:00","booking_ref":"  ACE-1  ","url":"https://acehotel.com/kyoto","notes":"  Courtyard  "});
    let ha = ok(r, "POST", &acc_u, Some(aj), 201).await;
    let a_id = id(&ha);
    assert_eq!(
        (&ha["name"], &ha["booking_ref"]),
        (&json!("Ace Hotel Kyoto"), &json!("ACE-1"))
    );
    let bj =
        json!({"name":"Gion Ryokan","check_in_date":"2099-10-14","check_out_date":"2099-10-15"});
    let dj = json!({"name":"Day Spa","check_in_date":"2099-10-13","check_out_date":"2099-10-13"});
    let b_id = id(&ok(r, "POST", &acc_u, Some(bj.clone()), 201).await);
    let d_id = id(&ok(r, "POST", &acc_u, Some(dj), 201).await);

    let names: Vec<_> = ok(r, "GET", &acc_u, None, 200)
        .await
        .as_array()
        .unwrap()
        .iter()
        .map(|x| x["name"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(names, ["Ace Hotel Kyoto", "Day Spa", "Gion Ryokan"]);
    assert_eq!(
        ok(r, "GET", &format!("/api/v1/trips/{tid}"), None, 200).await["accommodation_count"],
        3
    );

    for (k, v) in [
        ("name", json!("  ")),
        ("check_out_date", json!("2099-10-11")),
        ("lat", json!(35.0)),
        ("check_in_time", json!("25:00")),
        ("url", json!("ftp://x.com")),
    ] {
        let mut bad = bj.clone();
        bad[k] = v;
        let (st, _, err) = raw(r, "POST", &acc_u, Some(bad)).await;
        assert_eq!(
            (st, err["error"]["code"].as_str()),
            (400, Some("VALIDATION_ERROR"))
        );
    }

    let days = ok(r, "GET", &days_u, None, 200).await;
    let da = days.as_array().unwrap();
    let link_summary: Vec<_> = da
        .iter()
        .map(|d| {
            let st: Vec<_> = d["staying_accommodations"]
                .as_array()
                .unwrap()
                .iter()
                .map(|s| {
                    (
                        s["id"].as_str().unwrap(),
                        s["is_check_in"].as_bool().unwrap(),
                    )
                })
                .collect();
            let co: Vec<_> = d["check_out_accommodations"]
                .as_array()
                .unwrap()
                .iter()
                .map(|c| c["id"].as_str().unwrap())
                .collect();
            (st, co)
        })
        .collect();
    assert_eq!(
        link_summary,
        vec![
            (vec![(&*a_id, true)], vec![]),
            (vec![(&*a_id, false)], vec![&*d_id]),
            (vec![(&*b_id, true)], vec![&*a_id]),
            (vec![], vec![&*b_id]),
        ]
    );

    let pj = json!({"name":"Nishiki","category":"food","lat":35.0,"lng":135.7});
    let (pl_u, d1) = (format!("/api/v1/trips/{tid}/places"), id(&da[0]));
    let (d1_u, st_u, re_u) = (
        format!("/api/v1/days/{d1}"),
        format!("/api/v1/days/{d1}/stops"),
        format!("/api/v1/days/{d1}/stops/reorder"),
    );
    let pid = id(&ok(r, "POST", &pl_u, Some(pj), 201).await);
    let sid = id(&ok(r, "POST", &st_u, Some(json!({"place_id":pid})), 201).await);
    let pd = ok(r, "PATCH", &d1_u, Some(json!({"title":"Arrival"})), 200).await;
    let rd = ok(r, "PUT", &re_u, Some(json!({"stop_ids":[sid]})), 200).await;
    assert_eq!(
        (
            &pd["staying_accommodations"][0]["id"],
            &rd["staying_accommodations"][0]["id"]
        ),
        (&json!(a_id), &json!(a_id))
    );

    let au = format!("/api/v1/accommodations/{a_id}");
    assert_eq!(
        raw(
            r,
            "PATCH",
            &au,
            Some(json!({"check_out_date":"2099-10-11"}))
        )
        .await
        .0,
        400
    );
    let up = json!({"lat":null,"lng":null,"booking_ref":null,"check_out_date":"2099-10-15"});
    let patched = ok(r, "PATCH", &au, Some(up), 200).await;
    assert!(
        patched["lat"].is_null()
            && patched["lng"].is_null()
            && patched["booking_ref"].is_null()
            && patched["check_out_date"] == "2099-10-15"
    );
    assert_eq!(
        ok(r, "GET", &days_u, None, 200).await[2]["staying_accommodations"]
            .as_array()
            .unwrap()
            .len(),
        2
    );

    ok(r, "DELETE", &au, None, 204).await;
    assert_eq!(raw(r, "PATCH", &au, Some(json!({}))).await.0, 404);
    let after = ok(r, "GET", &days_u, None, 200).await;
    assert_eq!(
        (
            &after[0]["staying_accommodations"],
            after[0]["stops"].as_array().unwrap().len()
        ),
        (&json!([]), 1)
    );

    ok(r, "DELETE", &format!("/api/v1/trips/{tid}"), None, 204).await;
    let (bu, bi, mi) = (
        "/api/v1/trips/bad/accommodations",
        "/api/v1/accommodations/bad",
        "/api/v1/accommodations/00000000-0000-0000-0000-000000000000",
    );
    for (m, u, b, exp) in [
        ("GET", bu, None, 400),
        ("POST", bu, Some(bj.clone()), 400),
        ("PATCH", bi, Some(json!({})), 400),
        ("DELETE", bi, None, 400),
        ("GET", &acc_u, None, 404),
        ("POST", &acc_u, Some(bj), 404),
        ("DELETE", mi, None, 404),
    ] {
        assert_eq!(raw(r, m, u, b).await.0, exp, "{m} {u}");
    }
    app.db.close().await;
}

#[tokio::test]
async fn openapi_spec_exposes_accommodations_paths_and_day_schemas() {
    let app = TestApp::new().await;
    let spec = ok(&app.router, "GET", "/api/openapi.json", None, 200).await;
    let (col, item) = (
        &spec["paths"]["/api/v1/trips/{id}/accommodations"],
        &spec["paths"]["/api/v1/accommodations/{id}"],
    );
    assert!(
        col["get"].is_object()
            && col["post"].is_object()
            && item["patch"].is_object()
            && item["delete"].is_object()
    );
    let sc = &spec["components"]["schemas"];
    for n in [
        "Accommodation",
        "DayStayingAccommodation",
        "CreateAccommodationRequest",
        "UpdateAccommodationRequest",
    ] {
        assert!(sc[n].is_object(), "missing {n}");
    }
    let (stay_s, dp) = (
        sc["DayStayingAccommodation"].to_string(),
        &sc["DayWithStops"]["properties"],
    );
    assert!(stay_s.contains("is_check_in") && stay_s.contains("Accommodation"));
    assert!(dp["staying_accommodations"]
        .to_string()
        .contains("DayStayingAccommodation"));
    assert!(dp["check_out_accommodations"]
        .to_string()
        .contains("Accommodation"));
    app.db.close().await;
}
