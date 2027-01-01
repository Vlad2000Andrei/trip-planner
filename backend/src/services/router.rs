use std::time::Duration;

use async_trait::async_trait;
use serde::Deserialize;
use serde_json::json;

use crate::error::AppError;
use crate::models::day::TravelMode;
use crate::models::route::{validate_wgs84, GeoJsonLineString, RoutePoint, RoutedLeg};

pub const DEFAULT_ROUTER_TIMEOUT: Duration = Duration::from_secs(10);
const EARTH_RADIUS_M: f64 = 6_371_000.0;
const MAX_SCALED_METRIC: f64 = 1e12;

#[async_trait]
pub trait RouterProvider: Send + Sync {
    fn provider_name(&self) -> &'static str;
    async fn route_leg(
        &self,
        from: RoutePoint,
        to: RoutePoint,
        mode: TravelMode,
    ) -> Result<RoutedLeg, AppError>;
}

fn gw(msg: &str) -> AppError {
    AppError::bad_gateway(msg)
}

#[derive(Clone)]
struct HttpClient {
    client: reqwest::Client,
    base_url: String,
}

impl HttpClient {
    fn new(base_url: &str, timeout: Duration) -> Self {
        let client = reqwest::Client::builder()
            .timeout(timeout)
            .user_agent("trip-planner/0.1")
            .build()
            .expect("failed to build reqwest client");
        Self {
            client,
            base_url: base_url.trim_end_matches('/').to_owned(),
        }
    }

    async fn send(
        &self,
        req: reqwest::RequestBuilder,
        provider: &str,
    ) -> Result<Vec<u8>, AppError> {
        let resp = req.send().await.map_err(|err| {
            tracing::warn!(provider, error = %err, is_timeout = err.is_timeout(), "routing request failed");
            gw("routing provider request failed")
        })?;
        if !resp.status().is_success() {
            tracing::warn!(provider, status = %resp.status(), "routing provider returned error status");
            return Err(gw("routing provider returned an error"));
        }
        resp.bytes().await.map(|b| b.to_vec()).map_err(|err| {
            tracing::warn!(provider, error = %err, "failed to read routing response bytes");
            gw("routing provider response failed")
        })
    }
}

fn finite_non_neg_i64(val: f64, scale: f64) -> Result<i64, AppError> {
    let scaled = val * scale;
    if !val.is_finite() || val < 0.0 || !scaled.is_finite() || scaled > MAX_SCALED_METRIC {
        return Err(gw("routing provider returned invalid metric"));
    }
    Ok(scaled.round() as i64)
}

fn decode_signed_varint(bytes: &[u8], idx: &mut usize) -> Result<i64, AppError> {
    let mut result: u64 = 0;
    let mut shift: u32 = 0;
    loop {
        let b = *bytes
            .get(*idx)
            .ok_or_else(|| gw("routing provider returned truncated polyline"))?;
        *idx += 1;
        if !(63..=126).contains(&b) {
            return Err(gw("routing provider returned invalid polyline character"));
        }
        if shift >= 60 {
            return Err(gw("routing provider returned overflowing polyline"));
        }
        let chunk = (b - 63) as u64;
        result |= (chunk & 0x1f) << shift;
        shift += 5;
        if chunk < 0x20 {
            let signed = if (result & 1) != 0 {
                !(result >> 1)
            } else {
                result >> 1
            };
            return Ok(signed as i64);
        }
    }
}

/// Decodes a 1e-6 precision Valhalla/Google polyline string into GeoJSON `[lng, lat]` pairs.
pub fn decode_polyline6(encoded: &str) -> Result<Vec<[f64; 2]>, AppError> {
    if encoded.is_empty() {
        return Err(gw("routing provider returned empty polyline"));
    }
    let bytes = encoded.as_bytes();
    let (mut lat_e6, mut lng_e6, mut idx, mut coords) = (0_i64, 0_i64, 0, Vec::new());
    while idx < bytes.len() {
        let dlat = decode_signed_varint(bytes, &mut idx)?;
        let dlng = decode_signed_varint(bytes, &mut idx)?;
        lat_e6 = lat_e6
            .checked_add(dlat)
            .ok_or_else(|| gw("routing provider polyline overflow"))?;
        lng_e6 = lng_e6
            .checked_add(dlng)
            .ok_or_else(|| gw("routing provider polyline overflow"))?;
        let (lat, lng) = (lat_e6 as f64 / 1_000_000.0, lng_e6 as f64 / 1_000_000.0);
        validate_wgs84(lat, lng)
            .map_err(|_| gw("routing provider returned out-of-bounds polyline coordinates"))?;
        coords.push([lng, lat]);
    }
    Ok(coords)
}

/// Computes great-circle distance in meters between two WGS-84 coordinates.
pub fn haversine_meters(from: RoutePoint, to: RoutePoint) -> f64 {
    let (lat1, lat2) = (from.lat.to_radians(), to.lat.to_radians());
    let dlat = (to.lat - from.lat).to_radians();
    let dlng = (to.lng - from.lng).to_radians();
    let a = (dlat / 2.0).sin().powi(2) + lat1.cos() * lat2.cos() * (dlng / 2.0).sin().powi(2);
    2.0 * EARTH_RADIUS_M * a.sqrt().min(1.0).asin()
}

/// Builds a detour-adjusted straight-line fallback leg marked `is_estimate = true`.
pub fn estimate_leg(from: RoutePoint, to: RoutePoint, mode: TravelMode) -> RoutedLeg {
    let straight_m = haversine_meters(from, to);
    let (detour, speed_kmh, overhead_s) = match mode {
        TravelMode::Walk => (1.30, 4.8, 0_i64),
        TravelMode::Bike => (1.25, 15.0, 0_i64),
        TravelMode::Drive => (1.30, 30.0, 0_i64),
        TravelMode::Transit => (1.30, 20.0, if straight_m > 0.0 { 300 } else { 0 }),
    };
    let distance_m = (straight_m * detour).round() as i64;
    let duration_s = ((distance_m as f64) / (speed_kmh / 3.6)).round() as i64 + overhead_s;
    RoutedLeg {
        provider: "estimate".to_owned(),
        distance_m,
        duration_s,
        geometry: GeoJsonLineString::new(vec![[from.lng, from.lat], [to.lng, to.lat]]),
        is_estimate: true,
    }
}

fn map_mode(
    mode: TravelMode,
    name: &str,
    opts: [&'static str; 3],
) -> Result<&'static str, AppError> {
    match mode {
        TravelMode::Walk => Ok(opts[0]),
        TravelMode::Bike => Ok(opts[1]),
        TravelMode::Drive => Ok(opts[2]),
        TravelMode::Transit => Err(AppError::validation(format!(
            "{name} does not support transit routing"
        ))),
    }
}

pub fn valhalla_costing(mode: TravelMode) -> Result<&'static str, AppError> {
    map_mode(mode, "valhalla", ["pedestrian", "bicycle", "auto"])
}

pub fn build_valhalla_route_request(
    from: RoutePoint,
    to: RoutePoint,
    mode: TravelMode,
) -> Result<serde_json::Value, AppError> {
    let costing = valhalla_costing(mode)?;
    Ok(json!({
        "locations": [
            { "lat": from.lat, "lon": from.lng },
            { "lat": to.lat, "lon": to.lng }
        ],
        "costing": costing,
        "units": "kilometers"
    }))
}

#[derive(Deserialize)]
struct ValhallaResponse {
    trip: ValhallaTrip,
}

#[derive(Deserialize)]
struct ValhallaTrip {
    legs: Vec<ValhallaLeg>,
}

#[derive(Deserialize)]
struct ValhallaLeg {
    summary: ValhallaSummary,
    shape: String,
}

#[derive(Deserialize)]
struct ValhallaSummary {
    length: f64,
    time: f64,
}

fn build_routed_leg(
    provider: &str,
    distance_m: i64,
    duration_s: i64,
    geometry: GeoJsonLineString,
) -> Result<RoutedLeg, AppError> {
    geometry
        .validate()
        .map_err(|_| gw("routing provider returned invalid geometry"))?;
    Ok(RoutedLeg {
        provider: provider.to_owned(),
        distance_m,
        duration_s,
        geometry,
        is_estimate: false,
    })
}

pub fn parse_valhalla_route_response(body: &[u8]) -> Result<RoutedLeg, AppError> {
    let parsed: ValhallaResponse = serde_json::from_slice(body).map_err(|err| {
        tracing::warn!(error = %err, "failed to parse valhalla response");
        gw("routing provider returned invalid response")
    })?;
    if parsed.trip.legs.is_empty() {
        return Err(gw("routing provider returned no route legs"));
    }
    let (mut total_km, mut total_s, mut coords) = (0.0_f64, 0.0_f64, Vec::<[f64; 2]>::new());
    for leg in parsed.trip.legs {
        let _ = finite_non_neg_i64(leg.summary.length, 1000.0)?;
        let _ = finite_non_neg_i64(leg.summary.time, 1.0)?;
        total_km += leg.summary.length;
        total_s += leg.summary.time;
        let mut pts = decode_polyline6(&leg.shape)?.into_iter();
        if let Some(first) = pts.next() {
            let dup_seam = coords
                .last()
                .is_some_and(|p| (p[0] - first[0]).abs() < 1e-9 && (p[1] - first[1]).abs() < 1e-9);
            if !dup_seam {
                coords.push(first);
            }
            coords.extend(pts);
        }
    }
    build_routed_leg(
        "valhalla",
        finite_non_neg_i64(total_km, 1000.0)?,
        finite_non_neg_i64(total_s, 1.0)?,
        GeoJsonLineString::new(coords),
    )
}

pub struct ValhallaRouter(HttpClient);

impl ValhallaRouter {
    pub fn new(base_url: &str) -> Self {
        Self::with_timeout(base_url, DEFAULT_ROUTER_TIMEOUT)
    }

    pub fn with_timeout(base_url: &str, timeout: Duration) -> Self {
        Self(HttpClient::new(base_url, timeout))
    }
}

#[async_trait]
impl RouterProvider for ValhallaRouter {
    fn provider_name(&self) -> &'static str {
        "valhalla"
    }

    async fn route_leg(
        &self,
        from: RoutePoint,
        to: RoutePoint,
        mode: TravelMode,
    ) -> Result<RoutedLeg, AppError> {
        from.validate()?;
        to.validate()?;
        let payload = build_valhalla_route_request(from, to, mode)?;
        let req = self
            .0
            .client
            .post(format!("{}/route", self.0.base_url))
            .json(&payload);
        let bytes = self.0.send(req, self.provider_name()).await?;
        parse_valhalla_route_response(&bytes)
    }
}

pub fn osrm_profile(mode: TravelMode) -> Result<&'static str, AppError> {
    map_mode(mode, "osrm", ["foot", "bike", "car"])
}

pub fn build_osrm_route_url(
    base_url: &str,
    from: RoutePoint,
    to: RoutePoint,
    mode: TravelMode,
) -> Result<String, AppError> {
    let profile = osrm_profile(mode)?;
    let base = base_url.trim_end_matches('/');
    Ok(format!(
        "{base}/route/v1/{profile}/{},{};{},{}?overview=full&geometries=geojson",
        from.lng, from.lat, to.lng, to.lat
    ))
}

#[derive(Deserialize)]
struct OsrmResponse {
    code: String,
    routes: Vec<OsrmRoute>,
}

#[derive(Deserialize)]
struct OsrmRoute {
    distance: f64,
    duration: f64,
    geometry: GeoJsonLineString,
}

pub fn parse_osrm_route_response(body: &[u8]) -> Result<RoutedLeg, AppError> {
    let parsed: OsrmResponse = serde_json::from_slice(body).map_err(|err| {
        tracing::warn!(error = %err, "failed to parse osrm response");
        gw("routing provider returned invalid response")
    })?;
    if parsed.code != "Ok" {
        return Err(gw("routing provider could not find route"));
    }
    let route = parsed
        .routes
        .into_iter()
        .next()
        .ok_or_else(|| gw("routing provider returned no routes"))?;
    build_routed_leg(
        "osrm",
        finite_non_neg_i64(route.distance, 1.0)?,
        finite_non_neg_i64(route.duration, 1.0)?,
        route.geometry,
    )
}

pub struct OsrmRouter(HttpClient);

impl OsrmRouter {
    pub fn new(base_url: &str) -> Self {
        Self::with_timeout(base_url, DEFAULT_ROUTER_TIMEOUT)
    }

    pub fn with_timeout(base_url: &str, timeout: Duration) -> Self {
        Self(HttpClient::new(base_url, timeout))
    }
}

#[async_trait]
impl RouterProvider for OsrmRouter {
    fn provider_name(&self) -> &'static str {
        "osrm"
    }

    async fn route_leg(
        &self,
        from: RoutePoint,
        to: RoutePoint,
        mode: TravelMode,
    ) -> Result<RoutedLeg, AppError> {
        from.validate()?;
        to.validate()?;
        let url = build_osrm_route_url(&self.0.base_url, from, to, mode)?;
        let bytes = self
            .0
            .send(self.0.client.get(url), self.provider_name())
            .await?;
        parse_osrm_route_response(&bytes)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use wiremock::matchers::{body_json, header_exists, method, path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    fn pt(lat: f64, lng: f64) -> RoutePoint {
        RoutePoint { lat, lng }
    }
    fn is_bad_gw<T>(r: Result<T, AppError>) -> bool {
        matches!(r, Err(AppError::BadGateway(_)))
    }
    fn is_val<T>(r: Result<T, AppError>) -> bool {
        matches!(r, Err(AppError::Validation(_)))
    }
    fn assert_leg(l: &RoutedLeg, prov: &str, d: i64, s: i64, est: bool) {
        assert_eq!((&*l.provider, l.distance_m, l.duration_s), (prov, d, s));
        assert_eq!(l.is_estimate, est);
    }

    async fn assert_provider_error_and_timeout<F: Fn(&str, Duration) -> R, R: RouterProvider>(
        mk: F,
    ) {
        let (a, b) = (pt(35.65949, 139.70051), pt(35.681236, 139.767125));
        let err_srv = MockServer::start().await;
        Mock::given(header_exists("user-agent"))
            .respond_with(ResponseTemplate::new(500).set_body_string("secret upstream stack"))
            .expect(1)
            .mount(&err_srv)
            .await;
        let r = mk(&err_srv.uri(), DEFAULT_ROUTER_TIMEOUT);
        let err = r.route_leg(a, b, TravelMode::Drive).await.unwrap_err();
        assert!(matches!(err, AppError::BadGateway(_)) && !err.to_string().contains("secret"));
        err_srv.verify().await;

        let slow_srv = MockServer::start().await;
        let tmpl = ResponseTemplate::new(200)
            .set_delay(Duration::from_millis(200))
            .set_body_string("{}");
        Mock::given(header_exists("user-agent"))
            .respond_with(tmpl)
            .mount(&slow_srv)
            .await;
        let fast = mk(&slow_srv.uri(), Duration::from_millis(50));
        assert!(is_bad_gw(fast.route_leg(a, b, TravelMode::Walk).await));
    }

    #[test]
    fn unit_decode_polyline6_vectors_and_errors() {
        let pts = decode_polyline6("_izlhA~rlgdF_{geC~ywl@_kwzCn`{nI").unwrap();
        assert_eq!(pts.len(), 3);
        let exp = [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]];
        for (g, e) in pts.iter().zip(exp) {
            assert!((g[0] - e[0]).abs() < 1e-6 && (g[1] - e[1]).abs() < 1e-6);
        }
        let tk = decode_polyline6("cmn_cA{psmiG??cni@mbaC").unwrap();
        assert_eq!(tk.len(), 3);
        assert!((tk[0][0] - tk[1][0]).abs() < 1e-6 && (tk[0][1] - tk[1][1]).abs() < 1e-6);
        assert!((tk[2][0] - 139.767125).abs() < 1e-6 && (tk[2][1] - 35.681236).abs() < 1e-6);
        let bad_vecs = [
            "",
            "abc!def",
            "~",
            "_izlhA",
            "~~~~~~~~~~~~~",
            "````````````````",
            "_~z{~O?",
        ];
        for bad in bad_vecs {
            assert!(is_bad_gw(decode_polyline6(bad)), "bad={bad:?}");
        }
    }

    #[test]
    fn unit_estimate_leg_modes_and_zero_distance() {
        let (a, b) = (pt(35.65949, 139.70051), pt(35.681236, 139.767125));
        let straight = haversine_meters(a, b);
        assert!((6400.0..=6600.0).contains(&straight), "straight={straight}");
        for mode in [
            TravelMode::Walk,
            TravelMode::Bike,
            TravelMode::Drive,
            TravelMode::Transit,
        ] {
            let z = estimate_leg(a, a, mode);
            assert_leg(&z, "estimate", 0, 0, true);
            assert_eq!(z.geometry.coordinates, vec![[a.lng, a.lat], [a.lng, a.lat]]);
        }
        let w = estimate_leg(a, b, TravelMode::Walk);
        let bk = estimate_leg(a, b, TravelMode::Bike);
        let d = estimate_leg(a, b, TravelMode::Drive);
        let t = estimate_leg(a, b, TravelMode::Transit);
        assert_eq!(w.distance_m, (straight * 1.30).round() as i64);
        assert_eq!(bk.distance_m, (straight * 1.25).round() as i64);
        assert_eq!(d.distance_m, (straight * 1.30).round() as i64);
        assert_eq!(t.distance_m, (straight * 1.30).round() as i64);
        assert!(w.duration_s > bk.duration_s && bk.duration_s > d.duration_s);
        assert!(t.duration_s > d.duration_s && t.duration_s >= 300);
        assert!(w.is_estimate && bk.is_estimate && d.is_estimate && t.is_estimate);
    }

    #[test]
    fn unit_valhalla_and_osrm_builders_and_parsers() {
        let (a, b) = (pt(38.5, -120.2), pt(43.252, -126.453));
        let modes = [
            (TravelMode::Walk, "pedestrian", "foot"),
            (TravelMode::Bike, "bicycle", "bike"),
            (TravelMode::Drive, "auto", "car"),
        ];
        for (m, vc, op) in modes {
            assert_eq!(valhalla_costing(m).unwrap(), vc);
            assert_eq!(osrm_profile(m).unwrap(), op);
        }
        assert!(
            is_val(valhalla_costing(TravelMode::Transit))
                && is_val(osrm_profile(TravelMode::Transit))
        );
        assert_eq!(
            build_valhalla_route_request(a, b, TravelMode::Bike).unwrap(),
            json!({"locations": [{"lat": 38.5, "lon": -120.2}, {"lat": 43.252, "lon": -126.453}], "costing": "bicycle", "units": "kilometers"})
        );
        let v_body = json!({"trip": {"legs": [
            {"summary": {"length": 1.25, "time": 900.4}, "shape": "cmn_cA{psmiGcni@mbaC"},
            {"summary": {"length": 0.75, "time": 300.2}, "shape": "g|x`cAituqiG_pR_pR"}
        ]}});
        let v = parse_valhalla_route_response(v_body.to_string().as_bytes()).unwrap();
        assert_leg(&v, "valhalla", 2000, 1201, false);
        assert_eq!(v.geometry.coordinates.len(), 3);

        let v_zero = json!({"trip": {"legs": [{"summary": {"length": 0.0, "time": 0.0}, "shape": "cmn_cA{psmiG??"}]}});
        let vz = parse_valhalla_route_response(v_zero.to_string().as_bytes()).unwrap();
        assert_leg(&vz, "valhalla", 0, 0, false);
        assert_eq!(vz.geometry.coordinates.len(), 2);

        let v_bad = |len: f64, s: &str| {
            json!({"trip":{"legs":[{"summary":{"length":len,"time":10.0},"shape":s}]}}).to_string()
        };
        for bad in [
            "{bad".into(),
            r#"{"trip":{"legs":[]}}"#.into(),
            v_bad(-1.0, "cmn_cA{psmiGcni@mbaC"),
            v_bad(1e20, "cmn_cA{psmiGcni@mbaC"),
            v_bad(1.0, "bad!"),
            v_bad(1.0, "cmn_cA{psmiG"),
        ] {
            assert!(
                is_bad_gw(parse_valhalla_route_response(bad.as_bytes())),
                "bad={bad}"
            );
        }

        let u = build_osrm_route_url("http://osrm.local/", a, b, TravelMode::Walk).unwrap();
        assert_eq!(u, "http://osrm.local/route/v1/foot/-120.2,38.5;-126.453,43.252?overview=full&geometries=geojson");
        let o_ok = json!({"code": "Ok", "routes": [{"distance": 842.6, "duration": 612.3, "geometry": {"type": "LineString", "coordinates": [[139.70, 35.65], [139.71, 35.66]]}}]});
        let o = parse_osrm_route_response(o_ok.to_string().as_bytes()).unwrap();
        assert_leg(&o, "osrm", 843, 612, false);

        let o_bad = |d: f64, k: &str, c: serde_json::Value| {
            json!({"code":"Ok","routes":[{"distance":d,"duration":5.0,"geometry":{"type":k,"coordinates":c}}]}).to_string()
        };
        for bad in [
            "{bad".into(),
            r#"{"code":"NoRoute","routes":[]}"#.into(),
            r#"{"code":"Ok","routes":[]}"#.into(),
            o_bad(10.0, "Point", json!([[0.0, 0.0], [1.0, 1.0]])),
            o_bad(10.0, "LineString", json!([[0.0, 0.0]])),
            o_bad(10.0, "LineString", json!([[181.0, 0.0], [1.0, 1.0]])),
            o_bad(1e20, "LineString", json!([[0.0, 0.0], [1.0, 1.0]])),
        ] {
            assert!(
                is_bad_gw(parse_osrm_route_response(bad.as_bytes())),
                "bad={bad}"
            );
        }
    }

    #[tokio::test]
    async fn component_valhalla_router_wiremock_success_and_failures() {
        let server = MockServer::start().await;
        let (a, b) = (pt(35.65949, 139.70051), pt(35.681236, 139.767125));
        Mock::given(method("POST"))
            .and(path("/route"))
            .and(header_exists("user-agent"))
            .and(body_json(json!({"locations": [{"lat": a.lat, "lon": a.lng}, {"lat": b.lat, "lon": b.lng}], "costing": "pedestrian", "units": "kilometers"})))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({"trip": {"legs": [
                {"summary": {"length": 4.0, "time": 3000.0}, "shape": "cmn_cA{psmiGcni@mbaC"},
                {"summary": {"length": 2.85, "time": 2100.2}, "shape": "g|x`cAituqiG_pR_pR"}
            ]}})))
            .expect(1)
            .mount(&server)
            .await;

        let router: Box<dyn RouterProvider> =
            Box::new(ValhallaRouter::new(&format!("{}/", server.uri())));
        assert_eq!(router.provider_name(), "valhalla");
        let leg = router.route_leg(a, b, TravelMode::Walk).await.unwrap();
        assert_leg(&leg, "valhalla", 6850, 5100, false);
        assert_eq!(leg.geometry.coordinates.len(), 3);
        assert!(is_val(router.route_leg(a, b, TravelMode::Transit).await));
        assert!(is_val(
            router.route_leg(pt(95.0, 0.0), b, TravelMode::Walk).await
        ));
        server.verify().await;
        assert_provider_error_and_timeout(ValhallaRouter::with_timeout).await;
    }

    #[tokio::test]
    async fn component_osrm_router_wiremock_success_and_failures() {
        let server = MockServer::start().await;
        let (a, b) = (pt(35.65949, 139.70051), pt(35.681236, 139.767125));
        Mock::given(method("GET"))
            .and(path("/route/v1/bike/139.70051,35.65949;139.767125,35.681236"))
            .and(query_param("overview", "full"))
            .and(query_param("geometries", "geojson"))
            .and(header_exists("user-agent"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "code": "Ok",
                "routes": [{"distance": 7120.4, "duration": 1710.8, "geometry": {"type": "LineString", "coordinates": [[139.70051, 35.65949], [139.767125, 35.681236]]}}]
            })))
            .expect(1)
            .mount(&server)
            .await;

        let router: Box<dyn RouterProvider> =
            Box::new(OsrmRouter::new(&format!("{}/", server.uri())));
        assert_eq!(router.provider_name(), "osrm");
        let leg = router.route_leg(a, b, TravelMode::Bike).await.unwrap();
        assert_leg(&leg, "osrm", 7120, 1711, false);
        assert!(is_val(router.route_leg(a, b, TravelMode::Transit).await));
        server.verify().await;
        assert_provider_error_and_timeout(OsrmRouter::with_timeout).await;
    }
}
