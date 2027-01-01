use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;
use trip_planner_backend::app::test_support::TestApp;
use wiremock::matchers::{body_json, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

async fn send(r: &axum::Router, m: Method, uri: &str, body: Option<Value>) -> (StatusCode, Value) {
    let mut b = Request::builder().method(m).uri(uri);
    let raw = match body {
        Some(v) => {
            b = b.header(header::CONTENT_TYPE, "application/json");
            Body::from(serde_json::to_vec(&v).unwrap())
        }
        None => Body::empty(),
    };
    let resp = r.clone().oneshot(b.body(raw).unwrap()).await.unwrap();
    let st = resp.status();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    (st, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}

async fn post(r: &axum::Router, uri: &str, body: Value) -> Value {
    let (st, v) = send(r, Method::POST, uri, Some(body)).await;
    assert_eq!(st, StatusCode::CREATED, "{uri}: {v}");
    v
}

async fn add_stay(
    r: &axum::Router,
    tid: &str,
    name: &str,
    ci: &str,
    co: &str,
    pt: Option<(f64, f64)>,
) -> String {
    let mut b = json!({ "name": name, "check_in_date": ci, "check_out_date": co });
    if let Some((la, ln)) = pt {
        (b["lat"], b["lng"]) = (json!(la), json!(ln));
    }
    let u = format!("/api/v1/trips/{tid}/accommodations");
    post(r, &u, b).await["id"].as_str().unwrap().into()
}

async fn setup(
    r: &axum::Router,
    end: &str,
    stops: &[(&str, f64, f64, Option<&str>)],
) -> (String, String, Vec<String>) {
    let trip = json!({ "title": "Kyoto", "start_date": "2099-10-12", "end_date": end });
    let tid = post(r, "/api/v1/trips", trip).await["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let (st, dv) = send(r, Method::GET, &format!("/api/v1/trips/{tid}/days"), None).await;
    assert_eq!(st, StatusCode::OK);
    let did = dv[0]["id"].as_str().unwrap().to_owned();
    let mut sids = Vec::new();
    for (name, lat, lng, mode) in stops {
        let p_u = format!("/api/v1/trips/{tid}/places");
        let p_b = json!({ "name": name, "category": "activity", "lat": lat, "lng": lng });
        let pid = post(r, &p_u, p_b).await["id"].as_str().unwrap().to_owned();
        let mut sb = json!({ "place_id": pid });
        if let Some(m) = mode {
            sb["travel_mode_to_next"] = json!(m);
        }
        let s_u = format!("/api/v1/days/{did}/stops");
        sids.push(post(r, &s_u, sb).await["id"].as_str().unwrap().into());
    }
    (tid, did, sids)
}

fn v_route(km: f64, s: f64) -> ResponseTemplate {
    let leg = json!({ "summary": { "length": km, "time": s }, "shape": "cmn_cA{psmiGcni@mbaC" });
    ResponseTemplate::new(200).set_body_json(json!({ "trip": { "legs": [leg] } }))
}

#[tokio::test]
async fn anchored_day_route_wraps_stops_caches_and_noops_without_coords() {
    let (valhalla, osrm) = (MockServer::start().await, MockServer::start().await);
    let (h_pt, s0, s1) = ((35.008, 135.760), (35.005, 135.765), (35.003, 135.775));
    for (a, b, c, km, s) in [
        (h_pt, s0, "pedestrian", 0.6, 420.0),
        (s0, s1, "bicycle", 1.1, 300.0),
        (s1, h_pt, "pedestrian", 1.5, 1100.0),
    ] {
        let body = json!({
            "locations": [{ "lat": a.0, "lon": a.1 }, { "lat": b.0, "lon": b.1 }],
            "costing": c,
            "units": "kilometers"
        });
        Mock::given(method("POST"))
            .and(path("/route"))
            .and(body_json(body))
            .respond_with(v_route(km, s))
            .expect(1)
            .mount(&valhalla)
            .await;
    }

    let app = TestApp::with_routing_base_urls(valhalla.uri(), osrm.uri()).await;
    let stops = [
        ("A", s0.0, s0.1, Some("bike")),
        ("B", s1.0, s1.1, Some("drive")),
    ];
    let (tid, did, sids) = setup(&app.router, "2099-10-13", &stops).await;

    // Ungeocoded stay + check-out-only stay on day 1 must both be ignored gracefully.
    for (n, ci, co, pt) in [
        ("Ungeo", "2099-10-12", "2099-10-13", None),
        ("Out", "2099-10-10", "2099-10-12", Some((35.02, 135.75))),
    ] {
        add_stay(&app.router, &tid, n, ci, co, pt).await;
    }
    let get_rt = |anc: bool| {
        let u = format!("/api/v1/days/{did}/route?include_hotel_anchors={anc}");
        let r = &app.router;
        async move { send(r, Method::GET, &u, None).await }
    };
    let (st_n, r_n) = get_rt(true).await;
    assert!(
        st_n == StatusCode::OK
            && r_n["legs"].as_array().unwrap().len() == 1
            && r_n["legs"][0]["kind"] == json!("stop")
    );

    // Overlapping geocoded stays: deterministic (check_in_date, name) picks Ace over Zebra.
    add_stay(
        &app.router,
        &tid,
        "Zebra",
        "2099-10-12",
        "2099-10-13",
        Some((35.03, 135.79)),
    )
    .await;
    let hid = add_stay(
        &app.router,
        &tid,
        "Ace",
        "2099-10-12",
        "2099-10-13",
        Some(h_pt),
    )
    .await;

    let (st_un, r_un) = get_rt(false).await;
    assert!(st_un == StatusCode::OK && r_un["legs"].as_array().unwrap().len() == 1);

    let (st_a, r_a) = get_rt(true).await;
    let legs: Vec<_> = r_a["legs"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| {
            (
                l["kind"].as_str().unwrap(),
                l["from_stop_id"].as_str().unwrap(),
                l["to_stop_id"].as_str().unwrap(),
                l["mode"].as_str().unwrap(),
            )
        })
        .collect();
    assert_eq!(st_a, StatusCode::OK);
    assert_eq!(
        legs,
        vec![
            ("hotel_start", &*hid, &*sids[0], "walk"),
            ("stop", &*sids[0], &*sids[1], "bike"),
            ("hotel_end", &*sids[1], &*hid, "walk")
        ]
    );
    assert!(
        r_a["total_distance_meters"] == json!(3200) && r_a["total_duration_seconds"] == json!(1820)
    );

    // Repeat request must hit SQLite route_cache (Valhalla expect(1) per leg holds).
    assert_eq!(get_rt(true).await, (StatusCode::OK, r_a));
    assert!(osrm.received_requests().await.unwrap().is_empty());

    let (_, spec) = send(&app.router, Method::GET, "/api/openapi.json", None).await;
    assert!(
        spec["components"]["schemas"]["RouteLegKind"]["enum"].is_array()
            && spec["components"]["schemas"]["DayRouteLeg"]["properties"]["kind"].is_object()
    );
    valhalla.verify().await;
    app.db.close().await;
}

#[tokio::test]
async fn anchored_optimize_keeps_hotel_fixed_and_honors_threshold() {
    let (valhalla, osrm) = (MockServer::start().await, MockServer::start().await);
    let hotel = (35.008, 135.760);
    let stops = [
        ("S0", 35.005, 135.765, None),
        ("S1", 35.020, 135.790, None),
        ("S2", 35.003, 135.775, None),
    ];
    let app = TestApp::with_routing_base_urls(valhalla.uri(), osrm.uri()).await;
    let (tid, did, sids) = setup(&app.router, "2099-10-12", &stops).await;
    let opt_call = |q: &str| {
        let u = format!("/api/v1/days/{did}/optimize?{q}");
        let r = &app.router;
        async move { send(r, Method::POST, &u, Some(json!({}))).await }
    };

    // 3 stops + ungeocoded stay -> short-circuits cleanly; geocoded stay + include_hotel_anchors=false -> still short-circuits.
    let hid = add_stay(&app.router, &tid, "Ace", "2099-10-12", "2099-10-13", None).await;
    let (st_no, v_no) = opt_call("include_hotel_anchors=true").await;
    assert!(
        st_no == StatusCode::OK
            && v_no["unchanged"] == json!(true)
            && v_no["applied"] == json!(false)
    );
    let (st_p, _) = send(
        &app.router,
        Method::PATCH,
        &format!("/api/v1/accommodations/{hid}"),
        Some(json!({ "lat": hotel.0, "lng": hotel.1 })),
    )
    .await;
    let (st_f, v_f) = opt_call("include_hotel_anchors=false").await;
    assert!(st_p == StatusCode::OK && st_f == StatusCode::OK && v_f["unchanged"] == json!(true));
    assert!(valhalla.received_requests().await.unwrap().is_empty());

    let locs: Vec<_> = [
        hotel,
        (stops[0].1, stops[0].2),
        (stops[1].1, stops[1].2),
        (stops[2].1, stops[2].2),
        hotel,
    ]
    .into_iter()
    .map(|(lat, lon)| json!({ "lat": lat, "lon": lon }))
    .collect();
    let opt_locs: Vec<_> = [0, 2, 1, 3, 4]
        .into_iter()
        .map(|i| json!({ "original_index": i }))
        .collect();
    let legs_r: Vec<_> = (0..4)
        .map(|_| json!({ "summary": { "length": 1.0, "time": 600.0 } }))
        .collect();
    Mock::given(method("POST"))
        .and(path("/optimized_route"))
        .and(body_json(
            json!({ "locations": locs, "costing": "pedestrian", "units": "kilometers" }),
        ))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(json!({ "trip": { "locations": opt_locs, "legs": legs_r } })),
        )
        .expect(2)
        .mount(&valhalla)
        .await;
    Mock::given(method("POST"))
        .and(path("/route"))
        .respond_with(v_route(1.5, 900.0))
        .expect(4)
        .mount(&valhalla)
        .await;

    let (st_pr, vp) = opt_call("apply=false&include_hotel_anchors=true").await;
    let exp_opt = json!([sids[1], sids[0], sids[2]]);
    assert!(
        st_pr == StatusCode::OK && vp["applied"] == json!(false) && vp["unchanged"] == json!(false)
    );
    assert_eq!(
        (&vp["current_stop_ids"], &vp["optimized_stop_ids"]),
        (&json!(sids), &exp_opt)
    );
    assert!(
        vp["current_distance_meters"] == json!(6000)
            && vp["optimized_distance_meters"] == json!(4000)
            && vp["saved_distance_meters"] == json!(2000)
    );

    let (st_a, va) = opt_call("apply=true&include_hotel_anchors=true").await;
    let persisted: Vec<String> = va["stops"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["id"].as_str().unwrap().into())
        .collect();
    assert!(st_a == StatusCode::OK && va["applied"] == json!(true) && json!(persisted) == exp_opt);

    valhalla.verify().await;
    app.db.close().await;
}
