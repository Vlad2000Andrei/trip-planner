use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use serde::Deserialize;
use serde_json::json;
use sqlx::SqlitePool;

use crate::error::AppError;
use crate::models::day::TravelMode;
use crate::models::route::{
    validate_wgs84, GeoJsonLineString, OptimizeOrderResult, RoutePoint, RoutedLeg,
};

pub const DEFAULT_ROUTER_TIMEOUT: Duration = Duration::from_secs(10);
pub const DEFAULT_ROUTE_CACHE_TTL_DAYS: i64 = 30;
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
    async fn optimize_order(
        &self,
        waypoints: &[RoutePoint],
        round_trip: bool,
        mode: TravelMode,
    ) -> Result<OptimizeOrderResult, AppError>;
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

/// Maps a `TravelMode` to a Valhalla `/optimized_route` costing, falling back from `transit` to `pedestrian`.
pub fn valhalla_optimize_costing(mode: TravelMode) -> &'static str {
    match mode {
        TravelMode::Walk | TravelMode::Transit => "pedestrian",
        TravelMode::Bike => "bicycle",
        TravelMode::Drive => "auto",
    }
}

/// Builds a Valhalla `/optimized_route` request payload enforcing at least 4 effective locations.
pub fn build_valhalla_optimize_request(
    waypoints: &[RoutePoint],
    round_trip: bool,
    mode: TravelMode,
) -> Result<serde_json::Value, AppError> {
    let min_waypoints = if round_trip { 3 } else { 4 };
    if waypoints.len() < min_waypoints {
        return Err(AppError::validation(format!(
            "at least {min_waypoints} waypoints required for optimization"
        )));
    }
    for pt in waypoints {
        pt.validate()?;
    }
    let mut locations: Vec<serde_json::Value> = waypoints
        .iter()
        .map(|p| json!({ "lat": p.lat, "lon": p.lng }))
        .collect();
    if round_trip {
        locations.push(json!({ "lat": waypoints[0].lat, "lon": waypoints[0].lng }));
    }
    Ok(json!({
        "locations": locations,
        "costing": valhalla_optimize_costing(mode),
        "units": "kilometers"
    }))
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

#[derive(Deserialize)]
struct ValhallaOptimizeResponse {
    trip: ValhallaOptimizeTrip,
}

#[derive(Deserialize)]
struct ValhallaOptimizeTrip {
    locations: Vec<ValhallaOptimizedLocation>,
    #[serde(default)]
    legs: Vec<ValhallaLegSummaryOnly>,
    summary: Option<ValhallaSummary>,
}

#[derive(Deserialize)]
struct ValhallaOptimizedLocation {
    original_index: Option<usize>,
}

#[derive(Deserialize)]
struct ValhallaLegSummaryOnly {
    summary: ValhallaSummary,
}

/// Parses and validates a Valhalla `/optimized_route` response permutation and totals.
pub fn parse_valhalla_optimize_response(
    body: &[u8],
    waypoint_count: usize,
    round_trip: bool,
) -> Result<OptimizeOrderResult, AppError> {
    let parsed: ValhallaOptimizeResponse = serde_json::from_slice(body).map_err(|err| {
        tracing::warn!(error = %err, "failed to parse valhalla optimize response");
        gw("routing provider returned invalid response")
    })?;
    let expected_locs = if round_trip {
        waypoint_count + 1
    } else {
        waypoint_count
    };
    if parsed.trip.locations.len() != expected_locs || waypoint_count == 0 {
        return Err(gw("routing provider returned unexpected location count"));
    }
    if round_trip {
        let last = parsed.trip.locations[waypoint_count].original_index;
        if last != Some(0) && last != Some(waypoint_count) {
            return Err(gw(
                "routing provider returned invalid round-trip closing index",
            ));
        }
    }
    let mut seen = vec![false; waypoint_count];
    let mut ordered_indices = Vec::with_capacity(waypoint_count);
    for loc in &parsed.trip.locations[..waypoint_count] {
        let idx = loc
            .original_index
            .ok_or_else(|| gw("routing provider omitted original_index"))?;
        if idx >= waypoint_count || seen[idx] {
            return Err(gw("routing provider returned invalid stop permutation"));
        }
        seen[idx] = true;
        ordered_indices.push(idx);
    }
    if round_trip && ordered_indices.first() != Some(&0) {
        return Err(gw(
            "routing provider did not preserve round-trip start anchor",
        ));
    }
    let (distance_m, duration_s) = if !parsed.trip.legs.is_empty() {
        let (mut total_km, mut total_s) = (0.0_f64, 0.0_f64);
        for leg in &parsed.trip.legs {
            let _ = finite_non_neg_i64(leg.summary.length, 1000.0)?;
            let _ = finite_non_neg_i64(leg.summary.time, 1.0)?;
            total_km += leg.summary.length;
            total_s += leg.summary.time;
        }
        (
            finite_non_neg_i64(total_km, 1000.0)?,
            finite_non_neg_i64(total_s, 1.0)?,
        )
    } else if let Some(summary) = parsed.trip.summary {
        (
            finite_non_neg_i64(summary.length, 1000.0)?,
            finite_non_neg_i64(summary.time, 1.0)?,
        )
    } else {
        return Err(gw("routing provider returned no route summary"));
    };
    Ok(OptimizeOrderResult {
        ordered_indices,
        distance_m,
        duration_s,
    })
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

    async fn optimize_order(
        &self,
        waypoints: &[RoutePoint],
        round_trip: bool,
        mode: TravelMode,
    ) -> Result<OptimizeOrderResult, AppError> {
        let payload = build_valhalla_optimize_request(waypoints, round_trip, mode)?;
        let req = self
            .0
            .client
            .post(format!("{}/optimized_route", self.0.base_url))
            .json(&payload);
        let bytes = self.0.send(req, self.provider_name()).await?;
        parse_valhalla_optimize_response(&bytes, waypoints.len(), round_trip)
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

    async fn optimize_order(
        &self,
        _: &[RoutePoint],
        _: bool,
        _: TravelMode,
    ) -> Result<OptimizeOrderResult, AppError> {
        Err(gw("osrm provider does not support day-order optimization"))
    }
}

fn round5_str(val: f64) -> String {
    let rounded = (val * 100_000.0).round() / 100_000.0;
    format!("{:.5}", if rounded == 0.0 { 0.0 } else { rounded })
}

/// Builds a normalized `route_cache` key with 5-decimal (~1 m) coordinate rounding.
pub fn build_route_cache_key(from: RoutePoint, to: RoutePoint, mode: TravelMode) -> String {
    format!(
        "v1|{},{}->{},{}|{}",
        round5_str(from.lat),
        round5_str(from.lng),
        round5_str(to.lat),
        round5_str(to.lng),
        mode.as_str()
    )
}

/// Builds an external Google Maps Directions URL with URL-encoded coordinates and travel mode.
pub fn external_maps_url(from: RoutePoint, to: RoutePoint, mode: TravelMode) -> String {
    let travelmode = match mode {
        TravelMode::Walk => "walking",
        TravelMode::Bike => "bicycling",
        TravelMode::Drive => "driving",
        TravelMode::Transit => "transit",
    };
    let mut url = url::Url::parse("https://www.google.com/maps/dir/?api=1")
        .expect("static Google Maps URL must parse");
    url.query_pairs_mut()
        .append_pair("origin", &format!("{:.6},{:.6}", from.lat, from.lng))
        .append_pair("destination", &format!("{:.6},{:.6}", to.lat, to.lng))
        .append_pair("travelmode", travelmode);
    url.into()
}

pub struct CachedFallbackRouter {
    pool: SqlitePool,
    primary: Arc<dyn RouterProvider>,
    fallback: Arc<dyn RouterProvider>,
    ttl: ChronoDuration,
}

impl CachedFallbackRouter {
    pub fn new(
        pool: SqlitePool,
        primary: Arc<dyn RouterProvider>,
        fallback: Arc<dyn RouterProvider>,
    ) -> Self {
        Self {
            pool,
            primary,
            fallback,
            ttl: ChronoDuration::days(DEFAULT_ROUTE_CACHE_TTL_DAYS),
        }
    }

    async fn fetch_cached(&self, key: &str) -> Result<Option<RoutedLeg>, AppError> {
        let row: Option<(String, i64, i64, String, String)> = sqlx::query_as(
            "SELECT provider, distance_meters, duration_seconds, geometry_geojson, created_at \
             FROM route_cache WHERE cache_key = ?1",
        )
        .bind(key)
        .fetch_optional(&self.pool)
        .await?;

        let Some((provider, distance_m, duration_s, geom_json, ts)) = row else {
            return Ok(None);
        };
        if !matches!(provider.as_str(), "valhalla" | "osrm") || distance_m < 0 || duration_s < 0 {
            tracing::debug!(cache_key = %key, "ignoring invalid route_cache metadata");
            return Ok(None);
        }
        if let (Ok(geometry), Ok(created)) = (
            serde_json::from_str::<GeoJsonLineString>(&geom_json),
            DateTime::parse_from_rfc3339(&ts),
        ) {
            if geometry.validate().is_ok()
                && Utc::now().signed_duration_since(created.with_timezone(&Utc)) < self.ttl
            {
                return Ok(Some(RoutedLeg {
                    provider,
                    distance_m,
                    duration_s,
                    geometry,
                    is_estimate: false,
                }));
            }
        } else {
            tracing::debug!(cache_key = %key, "ignoring corrupt route_cache row");
        }
        Ok(None)
    }

    async fn store_cached(&self, key: &str, leg: &RoutedLeg) -> Result<(), AppError> {
        let geom_json =
            serde_json::to_string(&leg.geometry).map_err(|e| AppError::internal(e.to_string()))?;
        sqlx::query(
            "INSERT INTO route_cache (cache_key, provider, distance_meters, duration_seconds, geometry_geojson, created_at) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6) \
             ON CONFLICT(cache_key) DO UPDATE SET \
               provider = excluded.provider, \
               distance_meters = excluded.distance_meters, \
               duration_seconds = excluded.duration_seconds, \
               geometry_geojson = excluded.geometry_geojson, \
               created_at = excluded.created_at",
        )
        .bind(key)
        .bind(&leg.provider)
        .bind(leg.distance_m)
        .bind(leg.duration_s)
        .bind(&geom_json)
        .bind(Utc::now().to_rfc3339())
        .execute(&self.pool)
        .await?;
        Ok(())
    }
}

#[async_trait]
impl RouterProvider for CachedFallbackRouter {
    fn provider_name(&self) -> &'static str {
        "cached_fallback"
    }

    async fn route_leg(
        &self,
        from: RoutePoint,
        to: RoutePoint,
        mode: TravelMode,
    ) -> Result<RoutedLeg, AppError> {
        from.validate()?;
        to.validate()?;
        if mode == TravelMode::Transit {
            return Ok(estimate_leg(from, to, TravelMode::Transit));
        }
        let key = build_route_cache_key(from, to, mode);
        if let Some(cached) = self.fetch_cached(&key).await? {
            return Ok(cached);
        }

        for provider in [&self.primary, &self.fallback] {
            match provider.route_leg(from, to, mode).await {
                Ok(leg) => {
                    if !leg.is_estimate && matches!(leg.provider.as_str(), "valhalla" | "osrm") {
                        self.store_cached(&key, &leg).await?;
                    }
                    return Ok(leg);
                }
                Err(err) => {
                    tracing::warn!(provider = provider.provider_name(), error = %err, "routing provider failed");
                }
            }
        }
        Ok(estimate_leg(from, to, mode))
    }

    async fn optimize_order(
        &self,
        waypoints: &[RoutePoint],
        round_trip: bool,
        mode: TravelMode,
    ) -> Result<OptimizeOrderResult, AppError> {
        self.primary
            .optimize_order(waypoints, round_trip, mode)
            .await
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

    #[test]
    fn unit_route_cache_key_rounding_and_external_maps_url() {
        let (a1, a2, a3) = (
            pt(35.659491, 139.700512),
            pt(35.659494, 139.700514),
            pt(35.659501, 139.700512),
        );
        let b = pt(35.681236, 139.767125);
        let k1 = build_route_cache_key(a1, b, TravelMode::Walk);
        assert_eq!(k1, "v1|35.65949,139.70051->35.68124,139.76713|walk");
        assert_eq!(k1, build_route_cache_key(a2, b, TravelMode::Walk));
        assert_ne!(k1, build_route_cache_key(a3, b, TravelMode::Walk));
        assert_ne!(k1, build_route_cache_key(a1, b, TravelMode::Bike));
        assert_eq!(
            build_route_cache_key(pt(-0.000001, 0.000001), pt(0.0, 0.0), TravelMode::Drive),
            build_route_cache_key(pt(0.000001, -0.000001), pt(0.0, 0.0), TravelMode::Drive)
        );
        for (mode, exp) in [
            (TravelMode::Walk, "walking"),
            (TravelMode::Bike, "bicycling"),
            (TravelMode::Drive, "driving"),
            (TravelMode::Transit, "transit"),
        ] {
            let u = url::Url::parse(&external_maps_url(a1, b, mode)).unwrap();
            let qp: std::collections::HashMap<_, _> = u.query_pairs().into_owned().collect();
            let g = |k| qp.get(k).map(String::as_str);
            assert_eq!(
                (u.scheme(), u.host_str(), u.path()),
                ("https", Some("www.google.com"), "/maps/dir/")
            );
            assert_eq!(
                (g("api"), g("origin"), g("destination"), g("travelmode")),
                (
                    Some("1"),
                    Some("35.659491,139.700512"),
                    Some("35.681236,139.767125"),
                    Some(exp)
                )
            );
        }
    }

    struct StubRouter(
        &'static str,
        Arc<std::sync::atomic::AtomicUsize>,
        std::sync::Mutex<Option<RoutedLeg>>,
    );

    #[async_trait]
    impl RouterProvider for StubRouter {
        fn provider_name(&self) -> &'static str {
            self.0
        }
        async fn route_leg(
            &self,
            _: RoutePoint,
            _: RoutePoint,
            _: TravelMode,
        ) -> Result<RoutedLeg, AppError> {
            self.1.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            self.2
                .lock()
                .unwrap()
                .clone()
                .ok_or_else(|| gw("stub down"))
        }
        async fn optimize_order(
            &self,
            _: &[RoutePoint],
            _: bool,
            _: TravelMode,
        ) -> Result<OptimizeOrderResult, AppError> {
            Err(gw("stub optimize unused"))
        }
    }

    #[tokio::test]
    async fn component_cached_fallback_router_cache_ttl_fallback_outage_and_transit() {
        use crate::db::test_support::TestDb;
        use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
        use std::sync::Mutex;

        let db = TestDb::new().await;
        let pool = db.pool().clone();
        let (a, b) = (pt(35.659491, 139.700511), pt(35.681236, 139.767125));
        let line = GeoJsonLineString::new(vec![[a.lng, a.lat], [b.lng, b.lat]]);
        let mk_leg = |prov: &str, d, s| RoutedLeg {
            provider: prov.into(),
            distance_m: d,
            duration_s: s,
            geometry: line.clone(),
            is_estimate: false,
        };
        let cache_cnt = |k: String| {
            let p = pool.clone();
            async move {
                sqlx::query_scalar::<_, i64>(
                    "SELECT COUNT(*) FROM route_cache WHERE cache_key = ?1",
                )
                .bind(k)
                .fetch_one(&p)
                .await
                .unwrap()
            }
        };

        let (vc, oc) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
        let v = Arc::new(StubRouter(
            "valhalla",
            vc.clone(),
            Mutex::new(Some(mk_leg("valhalla", 1200, 800))),
        ));
        let o = Arc::new(StubRouter(
            "osrm",
            oc.clone(),
            Mutex::new(Some(mk_leg("osrm", 1250, 820))),
        ));
        let router = CachedFallbackRouter::new(pool.clone(), v.clone(), o.clone());
        assert_eq!(router.provider_name(), "cached_fallback");

        let leg1 = router.route_leg(a, b, TravelMode::Walk).await.unwrap();
        assert_leg(&leg1, "valhalla", 1200, 800, false);
        assert_eq!(
            router
                .route_leg(pt(35.659494, 139.700514), b, TravelMode::Walk)
                .await
                .unwrap(),
            leg1
        );
        assert_eq!((vc.load(SeqCst), oc.load(SeqCst)), (1, 0));

        let key = build_route_cache_key(a, b, TravelMode::Walk);
        sqlx::query("UPDATE route_cache SET created_at = ?1 WHERE cache_key = ?2")
            .bind((Utc::now() - ChronoDuration::days(31)).to_rfc3339())
            .bind(&key)
            .execute(&pool)
            .await
            .unwrap();
        let _ = router.route_leg(a, b, TravelMode::Walk).await.unwrap();
        assert_eq!(vc.load(SeqCst), 2);

        sqlx::query("UPDATE route_cache SET geometry_geojson = '{bad' WHERE cache_key = ?1")
            .bind(&key)
            .execute(&pool)
            .await
            .unwrap();
        let _ = router.route_leg(a, b, TravelMode::Walk).await.unwrap();
        assert_eq!(vc.load(SeqCst), 3);

        *v.2.lock().unwrap() = None;
        let bk1 = router.route_leg(a, b, TravelMode::Bike).await.unwrap();
        assert_leg(&bk1, "osrm", 1250, 820, false);
        assert_eq!(router.route_leg(a, b, TravelMode::Bike).await.unwrap(), bk1);
        assert_eq!((vc.load(SeqCst), oc.load(SeqCst)), (4, 1));

        *o.2.lock().unwrap() = None;
        let est = router.route_leg(a, b, TravelMode::Drive).await.unwrap();
        assert!(est.is_estimate && est.provider == "estimate");
        assert_eq!(
            cache_cnt(build_route_cache_key(a, b, TravelMode::Drive)).await,
            0
        );

        *v.2.lock().unwrap() = Some(mk_leg("valhalla", 6400, 900));
        let rec = router.route_leg(a, b, TravelMode::Drive).await.unwrap();
        assert_leg(&rec, "valhalla", 6400, 900, false);

        let (vb, ob) = (vc.load(SeqCst), oc.load(SeqCst));
        let tr = router.route_leg(a, b, TravelMode::Transit).await.unwrap();
        assert!(tr.is_estimate && tr.provider == "estimate");
        assert_eq!((vc.load(SeqCst), oc.load(SeqCst)), (vb, ob));
        assert_eq!(
            cache_cnt(build_route_cache_key(a, b, TravelMode::Transit)).await,
            0
        );
        db.close().await;
    }

    #[test]
    fn unit_valhalla_optimize_builder_and_parser() {
        let pts = [
            pt(35.65, 139.70),
            pt(35.68, 139.76),
            pt(35.71, 139.79),
            pt(35.66, 139.74),
        ];
        for (m, exp) in [
            (TravelMode::Walk, "pedestrian"),
            (TravelMode::Transit, "pedestrian"),
            (TravelMode::Bike, "bicycle"),
            (TravelMode::Drive, "auto"),
        ] {
            assert_eq!(valhalla_optimize_costing(m), exp);
        }
        assert!(is_val(build_valhalla_optimize_request(
            &pts[..3],
            false,
            TravelMode::Walk
        )));
        assert!(is_val(build_valhalla_optimize_request(
            &pts[..2],
            true,
            TravelMode::Walk
        )));
        assert!(is_val(build_valhalla_optimize_request(
            &[pts[0], pts[1], pts[2], pt(91.0, 0.0)],
            false,
            TravelMode::Walk
        )));

        let open = build_valhalla_optimize_request(&pts, false, TravelMode::Transit).unwrap();
        assert!(
            open["costing"] == json!("pedestrian")
                && open["units"] == json!("kilometers")
                && open["locations"].as_array().unwrap().len() == 4
        );

        let rt = build_valhalla_optimize_request(&pts[..3], true, TravelMode::Bike).unwrap();
        let rt_locs = rt["locations"].as_array().unwrap();
        assert!(
            rt["costing"] == json!("bicycle") && rt_locs.len() == 4 && rt_locs[0] == rt_locs[3]
        );

        let locs = |xs: &[usize]| {
            xs.iter()
                .map(|i| json!({"original_index": i}))
                .collect::<Vec<_>>()
        };
        let parse = |v: serde_json::Value, n, r| {
            parse_valhalla_optimize_response(v.to_string().as_bytes(), n, r)
        };
        let ok_legs = json!({"trip": {"locations": locs(&[0, 2, 1, 3]), "legs": [{"summary": {"length": 1.1, "time": 800.4}}, {"summary": {"length": 1.4, "time": 900.2}}]}});
        assert_eq!(
            parse(ok_legs, 4, false).unwrap(),
            OptimizeOrderResult {
                ordered_indices: vec![0, 2, 1, 3],
                distance_m: 2500,
                duration_s: 1701
            }
        );

        let ok_sum = json!({"trip": {"locations": locs(&[0, 2, 1, 3]), "summary": {"length": 3.2, "time": 950.0}}});
        assert_eq!(
            parse(ok_sum, 3, true).unwrap(),
            OptimizeOrderResult {
                ordered_indices: vec![0, 2, 1],
                distance_m: 3200,
                duration_s: 950
            }
        );

        let sum = json!({"length": 1.0, "time": 10.0});
        for bad in [
            "{bad".to_owned(),
            json!({"trip": {"locations": locs(&[0, 1, 2]), "summary": sum}}).to_string(),
            json!({"trip": {"locations": [json!({"original_index": 0}), json!({"original_index": 1}), json!({"original_index": 2}), json!({})], "summary": sum}}).to_string(),
            json!({"trip": {"locations": locs(&[0, 1, 1, 3]), "summary": sum}}).to_string(),
            json!({"trip": {"locations": locs(&[0, 1, 2, 9]), "summary": sum}}).to_string(),
            json!({"trip": {"locations": locs(&[0, 1, 2, 3]), "legs": []}}).to_string(),
            json!({"trip": {"locations": locs(&[0, 1, 2, 3]), "legs": [{"summary": {"length": -1.0, "time": 10.0}}, {"summary": {"length": 5.0, "time": 10.0}}]}}).to_string(),
        ] {
            assert!(is_bad_gw(parse_valhalla_optimize_response(bad.as_bytes(), 4, false)), "bad={bad}");
        }
        assert!(is_bad_gw(parse(
            json!({"trip": {"locations": locs(&[0, 1, 2, 1]), "summary": sum}}),
            3,
            true
        )));
        assert!(is_bad_gw(parse(
            json!({"trip": {"locations": locs(&[1, 0, 2, 3]), "summary": sum}}),
            3,
            true
        )));
    }

    #[tokio::test]
    async fn component_valhalla_optimize_order_wiremock_and_fallbacks() {
        use crate::db::test_support::TestDb;
        let (server, err_srv) = (MockServer::start().await, MockServer::start().await);
        let pts = [
            pt(35.65, 139.70),
            pt(35.68, 139.76),
            pt(35.71, 139.79),
            pt(35.66, 139.74),
        ];
        let locs: Vec<_> = [0, 2, 1, 3].map(|i| json!({"original_index": i})).into();
        let req_j = json!({"locations": pts.iter().map(|p| json!({"lat": p.lat, "lon": p.lng})).collect::<Vec<_>>(), "costing": "pedestrian", "units": "kilometers"});
        let res_j = json!({"trip": {"locations": locs, "legs": [{"summary": {"length": 1.2, "time": 900.0}}, {"summary": {"length": 1.3, "time": 1000.0}}]}});
        Mock::given(method("POST"))
            .and(path("/optimized_route"))
            .and(body_json(req_j))
            .respond_with(ResponseTemplate::new(200).set_body_json(res_j))
            .expect(1)
            .mount(&server)
            .await;

        let db = TestDb::new().await;
        let osrm = Arc::new(OsrmRouter::new("http://127.0.0.1:9"));
        let cached = CachedFallbackRouter::new(
            db.pool().clone(),
            Arc::new(ValhallaRouter::new(&server.uri())),
            osrm.clone(),
        );
        let res = cached
            .optimize_order(&pts, false, TravelMode::Transit)
            .await
            .unwrap();
        assert_eq!(
            res,
            OptimizeOrderResult {
                ordered_indices: vec![0, 2, 1, 3],
                distance_m: 2500,
                duration_s: 1900
            }
        );
        assert!(is_bad_gw(
            osrm.optimize_order(&pts, false, TravelMode::Walk).await
        ));
        server.verify().await;

        Mock::given(method("POST"))
            .and(path("/optimized_route"))
            .respond_with(ResponseTemplate::new(500).set_body_string("internal trace"))
            .expect(1)
            .mount(&err_srv)
            .await;
        let err = ValhallaRouter::new(&err_srv.uri())
            .optimize_order(&pts, false, TravelMode::Walk)
            .await
            .unwrap_err();
        assert!(matches!(err, AppError::BadGateway(_)) && !err.to_string().contains("internal"));
        err_srv.verify().await;
        db.close().await;
    }
}
