use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;
use trip_planner_backend::app::test_support::TestApp;
use trip_planner_backend::models::day::TravelMode;
use trip_planner_backend::models::route::DayRouteResponse;
use wiremock::matchers::{body_json, method, path, query_param};
use wiremock::{Mock, MockGuard, MockServer, ResponseTemplate};

async fn send(r: &axum::Router, uri: &str, body: Option<Value>) -> (StatusCode, String, Value) {
    let mut b = Request::builder()
        .method(if body.is_some() {
            Method::POST
        } else {
            Method::GET
        })
        .uri(uri);
    let raw = match body {
        Some(v) => {
            b = b.header(header::CONTENT_TYPE, "application/json");
            Body::from(serde_json::to_vec(&v).unwrap())
        }
        None => Body::empty(),
    };
    let resp = r.clone().oneshot(b.body(raw).unwrap()).await.unwrap();
    let st = resp.status();
    let ct = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .into();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    (
        st,
        ct,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn post(r: &axum::Router, uri: &str, body: Value) -> Value {
    let (st, _, v) = send(r, uri, Some(body)).await;
    assert_eq!(st, StatusCode::CREATED);
    v
}

async fn get_ok(r: &axum::Router, uri: &str) -> Value {
    let (st, ct, v) = send(r, uri, None).await;
    assert_eq!(st, StatusCode::OK);
    assert!(ct.starts_with("application/json"), "ct={ct}");
    v
}

async fn get_route(r: &axum::Router, uri: &str) -> DayRouteResponse {
    serde_json::from_value(get_ok(r, uri).await).unwrap()
}

async fn setup_day(
    r: &axum::Router,
    stops: &[(&str, f64, f64, Option<&str>)],
) -> (String, Vec<String>) {
    let tid = post(
        r,
        "/api/v1/trips",
        json!({ "title": "Tokyo", "start_date": "2099-10-12", "end_date": "2099-10-12" }),
    )
    .await["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let did = get_ok(r, &format!("/api/v1/trips/{tid}/days")).await[0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let mut ids = Vec::new();
    for (name, lat, lng, mode) in stops {
        let p = post(
            r,
            &format!("/api/v1/trips/{tid}/places"),
            json!({ "name": name, "category": "activity", "lat": lat, "lng": lng }),
        )
        .await;
        let mut req = json!({ "place_id": p["id"] });
        if let Some(m) = mode {
            req["travel_mode_to_next"] = json!(m);
        }
        ids.push(
            post(r, &format!("/api/v1/days/{did}/stops"), req).await["id"]
                .as_str()
                .unwrap()
                .to_owned(),
        );
    }
    (did, ids)
}

fn v_ok(km: f64, s: f64) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_json(json!({ "trip": { "legs": [{ "summary": { "length": km, "time": s }, "shape": "cmn_cA{psmiGcni@mbaC" }] } }))
}

async fn mount_v(srv: &MockServer, resp: ResponseTemplate) -> MockGuard {
    Mock::given(method("POST"))
        .and(path("/route"))
        .respond_with(resp)
        .expect(1)
        .mount_as_scoped(srv)
        .await
}

#[tokio::test]
async fn day_route_uses_valhalla_caches_repeats_and_bypasses_transit() {
    let (valhalla, osrm) = (MockServer::start().await, MockServer::start().await);
    let (p1, p2, p3) = (
        (35.65949, 139.70051),
        (35.681236, 139.767125),
        (35.714765, 139.796655),
    );
    Mock::given(method("POST"))
        .and(path("/route"))
        .and(body_json(json!({ "locations": [{ "lat": p1.0, "lon": p1.1 }, { "lat": p2.0, "lon": p2.1 }], "costing": "pedestrian", "units": "kilometers" })))
        .respond_with(v_ok(1.4, 1000.0))
        .expect(1)
        .mount(&valhalla)
        .await;

    let app = TestApp::with_routing_base_urls(format!("{}/", valhalla.uri()), osrm.uri()).await;
    let (did, stops) = setup_day(
        &app.router,
        &[
            ("Shibuya", p1.0, p1.1, None),
            ("Tokyo St", p2.0, p2.1, Some("transit")),
            ("Senso-ji", p3.0, p3.1, None),
        ],
    )
    .await;
    let uri = format!("/api/v1/days/{did}/route");
    let r1 = get_route(&app.router, &uri).await;
    assert_eq!(
        (&*r1.day_id, r1.default_travel_mode, r1.legs.len()),
        (&*did, TravelMode::Walk, 2)
    );

    let (l0, l1) = (&r1.legs[0], &r1.legs[1]);
    assert_eq!(
        (
            &*l0.from_stop_id,
            &*l0.to_stop_id,
            l0.mode,
            &*l0.provider,
            l0.is_estimate,
            l0.distance_meters,
            l0.duration_seconds,
            &*l0.geometry_geojson.kind
        ),
        (
            &*stops[0],
            &*stops[1],
            TravelMode::Walk,
            "valhalla",
            false,
            1400,
            1000,
            "LineString"
        )
    );
    assert!(l0.external_maps_url.contains("travelmode=walking"));
    assert_eq!(
        (l1.mode, &*l1.provider, l1.is_estimate),
        (TravelMode::Transit, "estimate", true)
    );
    assert!(l1.external_maps_url.contains("travelmode=transit"));
    assert_eq!(
        (r1.total_distance_meters, r1.total_duration_seconds),
        (1400 + l1.distance_meters, 1000 + l1.duration_seconds)
    );

    assert_eq!(
        get_route(&app.router, &format!("{uri}?include_hotel_anchors=true")).await,
        r1
    );
    assert!(osrm.received_requests().await.unwrap().is_empty());

    let spec = get_ok(&app.router, "/api/openapi.json").await;
    assert!(spec["paths"]["/api/v1/days/{id}/route"]["get"].is_object());
    assert!(
        spec["components"]["schemas"]["DayRouteResponse"].is_object()
            && spec["components"]["schemas"]["DayRouteLeg"].is_object()
    );
    valhalla.verify().await;
    app.db.close().await;
}

#[tokio::test]
async fn day_route_falls_back_to_osrm_and_recovers_after_double_outage() {
    let (valhalla, osrm) = (MockServer::start().await, MockServer::start().await);
    let (lat1, lng1, lat2, lng2) = (35.65949, 139.70051, 35.681236, 139.767125);
    let vg = mount_v(&valhalla, ResponseTemplate::new(500)).await;
    let og = Mock::given(method("GET")).and(path("/route/v1/foot/139.70051,35.65949;139.767125,35.681236"))
        .and(query_param("overview", "full")).and(query_param("geometries", "geojson"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "code": "Ok", "routes": [{ "distance": 6700.0, "duration": 4800.0, "geometry": { "type": "LineString", "coordinates": [[lng1, lat1], [lng2, lat2]] } }] })))
        .expect(1).mount_as_scoped(&osrm).await;

    let app = TestApp::with_routing_base_urls(valhalla.uri(), osrm.uri()).await;
    let (day1, _) = setup_day(
        &app.router,
        &[("A", lat1, lng1, None), ("B", lat2, lng2, None)],
    )
    .await;
    let osrm_r = get_route(&app.router, &format!("/api/v1/days/{day1}/route")).await;
    assert_eq!(
        (&*osrm_r.legs[0].provider, osrm_r.legs[0].is_estimate),
        ("osrm", false)
    );
    assert_eq!(
        get_route(&app.router, &format!("/api/v1/days/{day1}/route")).await,
        osrm_r
    );
    drop((vg, og));
    valhalla.reset().await;
    osrm.reset().await;

    let (day2, _) = setup_day(
        &app.router,
        &[("A", lat1, lng1, Some("bike")), ("B", lat2, lng2, None)],
    )
    .await;
    let vd = mount_v(&valhalla, ResponseTemplate::new(500)).await;
    let od = Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(502))
        .expect(1)
        .mount_as_scoped(&osrm)
        .await;
    let out = get_route(&app.router, &format!("/api/v1/days/{day2}/route")).await;
    assert_eq!(
        (&*out.legs[0].provider, out.legs[0].is_estimate),
        ("estimate", true)
    );
    drop((vd, od));
    valhalla.reset().await;

    let _vr = mount_v(&valhalla, v_ok(6.5, 1600.0)).await;
    let rec = get_route(&app.router, &format!("/api/v1/days/{day2}/route")).await;
    assert_eq!(
        (&*rec.legs[0].provider, rec.legs[0].is_estimate),
        ("valhalla", false)
    );

    let (day0, _) = setup_day(&app.router, &[]).await;
    assert!(
        get_route(&app.router, &format!("/api/v1/days/{day0}/route"))
            .await
            .legs
            .is_empty()
    );
    for (u, exp) in [
        ("/api/v1/days/not-a-uuid/route", StatusCode::BAD_REQUEST),
        (
            &format!("/api/v1/days/{day0}/route?include_hotel_anchors=invalid"),
            StatusCode::BAD_REQUEST,
        ),
        (
            "/api/v1/days/00000000-0000-0000-0000-000000000000/route",
            StatusCode::NOT_FOUND,
        ),
    ] {
        assert_eq!(send(&app.router, u, None).await.0, exp, "{u}");
    }
    app.db.close().await;
}
