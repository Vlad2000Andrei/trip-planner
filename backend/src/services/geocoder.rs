use std::time::Duration;

use async_trait::async_trait;
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use serde::Deserialize;
use serde_json::{Map, Value};
use sqlx::SqlitePool;

use crate::error::AppError;
use crate::models::geo::{GeoResult, GeoSearchRequest};

pub const DEFAULT_PHOTON_TIMEOUT: Duration = Duration::from_secs(8);
pub const DEFAULT_CACHE_TTL_DAYS: i64 = 30;
pub const DEFAULT_EMPTY_CACHE_TTL_HOURS: i64 = 1;

#[async_trait]
pub trait Geocoder: Send + Sync {
    fn provider_name(&self) -> &'static str;
    async fn search(&self, req: &GeoSearchRequest) -> Result<Vec<GeoResult>, AppError>;
}

fn round3_str(val: f64) -> String {
    let rounded = (val * 1000.0).round() / 1000.0;
    format!("{:.3}", if rounded == 0.0 { 0.0 } else { rounded })
}

/// Builds a normalized `geocode_cache` key with 3-decimal coordinate rounding.
pub fn build_cache_key(req: &GeoSearchRequest) -> String {
    let q = req
        .q
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    let (lat, lng) = match req.bias {
        Some((la, ln)) => (round3_str(la), round3_str(ln)),
        None => ("none".to_owned(), "none".to_owned()),
    };
    format!("v1|q={q}|lat={lat}|lng={lng}|lim={}", req.limit)
}

#[derive(Deserialize)]
struct PhotonResponse {
    features: Vec<PhotonFeature>,
}

#[derive(Deserialize)]
struct PhotonFeature {
    geometry: Option<PhotonGeometry>,
    properties: Option<Map<String, Value>>,
}

#[derive(Deserialize)]
struct PhotonGeometry {
    coordinates: Vec<f64>,
}

fn map_category_hint(key: Option<&str>, val: Option<&str>) -> Option<String> {
    let hint = match (key, val) {
        (_, Some("cafe" | "coffee_shop")) => "coffee",
        (
            _,
            Some(
                "restaurant" | "fast_food" | "bakery" | "ice_cream" | "food_court"
                | "confectionery" | "deli",
            ),
        ) => "food",
        (_, Some("bar" | "pub" | "biergarten" | "nightclub" | "winery" | "brewery")) => "drinks",
        (
            Some("tourism"),
            Some(
                "museum" | "attraction" | "viewpoint" | "gallery" | "zoo" | "theme_park"
                | "aquarium" | "artwork",
            ),
        )
        | (Some("historic"), Some(_))
        | (Some("leisure"), Some("park" | "garden" | "nature_reserve"))
        | (Some("amenity"), Some("theatre" | "cinema" | "arts_centre")) => "activity",
        _ => return None,
    };
    Some(hint.to_owned())
}

fn normalize_feature(feature: PhotonFeature) -> Option<GeoResult> {
    let coords = feature.geometry?.coordinates;
    if coords.len() < 2 {
        return None;
    }
    let (lng, lat) = (coords[0], coords[1]);
    if !lat.is_finite()
        || !lng.is_finite()
        || !(-90.0..=90.0).contains(&lat)
        || !(-180.0..=180.0).contains(&lng)
    {
        return None;
    }
    let p = feature.properties.unwrap_or_default();
    let prop = |k: &str| {
        p.get(k)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
    };
    let street_line = match (prop("street"), prop("housenumber")) {
        (Some(s), Some(h)) => Some(format!("{s} {h}")),
        (s, h) => s.or(h),
    };
    let (district, locality, city, country) = (
        prop("district"),
        prop("locality"),
        prop("city"),
        prop("country"),
    );
    let name = prop("name")
        .or_else(|| street_line.clone())
        .or_else(|| district.clone())
        .or_else(|| locality.clone())
        .or_else(|| city.clone())
        .or_else(|| country.clone())?;
    let parts: Vec<String> = [street_line, prop("postcode"), city, prop("state"), country]
        .into_iter()
        .flatten()
        .collect();
    Some(GeoResult {
        name,
        address: (!parts.is_empty()).then(|| parts.join(", ")),
        neighborhood: district.or(locality).or_else(|| prop("suburb")),
        lat,
        lng,
        osm_type: prop("osm_type"),
        osm_id: p.get("osm_id").and_then(Value::as_i64),
        category_hint: map_category_hint(prop("osm_key").as_deref(), prop("osm_value").as_deref()),
    })
}

/// Parses a Photon GeoJSON `FeatureCollection` payload into normalized `GeoResult` items.
pub fn parse_photon_response(body: &[u8]) -> Result<Vec<GeoResult>, AppError> {
    let collection: PhotonResponse = serde_json::from_slice(body).map_err(|err| {
        tracing::warn!(error = %err, "failed to parse photon GeoJSON response");
        AppError::bad_gateway("geocoding provider returned invalid response")
    })?;
    Ok(collection
        .features
        .into_iter()
        .filter_map(normalize_feature)
        .collect())
}

pub struct PhotonGeocoder {
    client: reqwest::Client,
    base_url: String,
}

impl PhotonGeocoder {
    pub fn new(base_url: &str) -> Self {
        Self::with_timeout(base_url, DEFAULT_PHOTON_TIMEOUT)
    }

    pub fn with_timeout(base_url: &str, timeout: Duration) -> Self {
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
}

#[async_trait]
impl Geocoder for PhotonGeocoder {
    fn provider_name(&self) -> &'static str {
        "photon"
    }

    async fn search(&self, req: &GeoSearchRequest) -> Result<Vec<GeoResult>, AppError> {
        let mut params = vec![("q", req.q.clone()), ("limit", req.limit.to_string())];
        if let Some((lat, lng)) = req.bias {
            params.push(("lat", lat.to_string()));
            params.push(("lon", lng.to_string()));
        }
        let resp = self.client.get(format!("{}/api/", self.base_url)).query(&params).send().await.map_err(|err| {
            tracing::warn!(error = %err, is_timeout = err.is_timeout(), "photon request failed");
            AppError::bad_gateway("geocoding provider request failed")
        })?;
        if !resp.status().is_success() {
            tracing::warn!(status = %resp.status(), "photon returned non-success HTTP status");
            return Err(AppError::bad_gateway(
                "geocoding provider returned an error",
            ));
        }
        let bytes = resp.bytes().await.map_err(|err| {
            tracing::warn!(error = %err, "failed to read photon response bytes");
            AppError::bad_gateway("geocoding provider response failed")
        })?;
        parse_photon_response(&bytes)
    }
}

pub struct CachedGeocoder<G> {
    pool: SqlitePool,
    inner: G,
    hit_ttl: ChronoDuration,
    empty_ttl: ChronoDuration,
}

impl<G> CachedGeocoder<G> {
    pub fn new(pool: SqlitePool, inner: G) -> Self {
        Self::with_ttls(
            pool,
            inner,
            ChronoDuration::days(DEFAULT_CACHE_TTL_DAYS),
            ChronoDuration::hours(DEFAULT_EMPTY_CACHE_TTL_HOURS),
        )
    }

    pub fn with_ttls(
        pool: SqlitePool,
        inner: G,
        hit_ttl: ChronoDuration,
        empty_ttl: ChronoDuration,
    ) -> Self {
        Self {
            pool,
            inner,
            hit_ttl,
            empty_ttl,
        }
    }
}

#[async_trait]
impl<G: Geocoder> Geocoder for CachedGeocoder<G> {
    fn provider_name(&self) -> &'static str {
        self.inner.provider_name()
    }

    async fn search(&self, req: &GeoSearchRequest) -> Result<Vec<GeoResult>, AppError> {
        let key = build_cache_key(req);
        let provider = self.inner.provider_name();
        let row: Option<(String, String)> = sqlx::query_as(
            "SELECT results_json, created_at FROM geocode_cache WHERE cache_key = ?1 AND provider = ?2",
        )
        .bind(&key)
        .bind(provider)
        .fetch_optional(&self.pool)
        .await?;

        if let Some((json, ts)) = row {
            if let (Ok(results), Ok(created)) = (
                serde_json::from_str::<Vec<GeoResult>>(&json),
                DateTime::parse_from_rfc3339(&ts),
            ) {
                let ttl = if results.is_empty() {
                    self.empty_ttl
                } else {
                    self.hit_ttl
                };
                if Utc::now().signed_duration_since(created.with_timezone(&Utc)) < ttl {
                    return Ok(results);
                }
            } else {
                tracing::debug!(cache_key = %key, "ignoring corrupt geocode_cache row");
            }
        }

        let results = self.inner.search(req).await?;
        let json =
            serde_json::to_string(&results).map_err(|e| AppError::internal(e.to_string()))?;
        sqlx::query(
            "INSERT INTO geocode_cache (cache_key, provider, results_json, created_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(cache_key) DO UPDATE SET provider = excluded.provider, results_json = excluded.results_json, created_at = excluded.created_at",
        )
        .bind(&key)
        .bind(provider)
        .bind(&json)
        .bind(Utc::now().to_rfc3339())
        .execute(&self.pool)
        .await?;
        Ok(results)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    use super::*;
    use crate::db::test_support::TestDb;

    fn req(q: &str, bias: Option<(f64, f64)>, limit: u8) -> GeoSearchRequest {
        GeoSearchRequest {
            q: q.to_owned(),
            bias,
            limit,
        }
    }

    #[test]
    fn unit_cache_key_and_photon_parser() {
        let k1 = build_cache_key(&req(
            "  Shibuya   Crossing ",
            Some((35.65949, 139.70051)),
            8,
        ));
        assert_eq!(k1, "v1|q=shibuya crossing|lat=35.659|lng=139.701|lim=8");
        assert_eq!(
            k1,
            build_cache_key(&req("shibuya crossing", Some((35.65912, 139.70099)), 8))
        );
        assert_eq!(
            build_cache_key(&req("eq", Some((-0.0001, 0.0001)), 8)),
            build_cache_key(&req("eq", Some((0.0001, -0.0001)), 8))
        );
        assert_ne!(
            build_cache_key(&req("tokyo", None, 8)),
            build_cache_key(&req("tokyo", None, 5))
        );
        assert_ne!(
            build_cache_key(&req("tokyo", None, 8)),
            build_cache_key(&req("tokyo", Some((35.68, 139.76)), 8))
        );

        let raw = r#"{"type":"FeatureCollection","features":[
            {"geometry":{"type":"Point","coordinates":[139.711,35.664]},"properties":{"osm_id":240109189,"osm_type":"N","osm_key":"amenity","osm_value":"cafe","name":"Koffee Mameya","housenumber":"4-15-3","street":"Jingumae","district":"Shibuya","postcode":"150-0001","city":"Tokyo","country":"Japan"}},
            {"geometry":{"type":"Point","coordinates":[2.3522,48.8566]},"properties":{"osm_key":"tourism","osm_value":"museum","street":"Rue de Rivoli","locality":"1er","city":"Paris","country":"France"}},
            {"geometry":{"type":"Point","coordinates":[10.0]},"properties":{"name":"Bad"}}
        ]}"#;
        let res = parse_photon_response(raw.as_bytes()).unwrap();
        assert_eq!(res.len(), 2);
        assert_eq!(
            (
                res[0].name.as_str(),
                res[0].osm_id,
                res[0].category_hint.as_deref()
            ),
            ("Koffee Mameya", Some(240109189), Some("coffee"))
        );
        assert!((res[0].lat - 35.664).abs() < 1e-9 && (res[0].lng - 139.711).abs() < 1e-9);
        assert_eq!(
            (res[0].address.as_deref(), res[0].neighborhood.as_deref()),
            (
                Some("Jingumae 4-15-3, 150-0001, Tokyo, Japan"),
                Some("Shibuya")
            )
        );
        assert_eq!(
            (
                res[1].name.as_str(),
                res[1].neighborhood.as_deref(),
                res[1].category_hint.as_deref()
            ),
            ("Rue de Rivoli", Some("1er"), Some("activity"))
        );
        assert!(matches!(
            parse_photon_response(b"{bad"),
            Err(AppError::BadGateway(_))
        ));
        assert!(matches!(
            parse_photon_response(br#"{"type":"FeatureCollection"}"#),
            Err(AppError::BadGateway(_))
        ));
    }

    struct StubGeocoder(Arc<AtomicUsize>, Option<Vec<GeoResult>>);

    #[async_trait]
    impl Geocoder for StubGeocoder {
        fn provider_name(&self) -> &'static str {
            "photon"
        }
        async fn search(&self, _req: &GeoSearchRequest) -> Result<Vec<GeoResult>, AppError> {
            self.0.fetch_add(1, Ordering::SeqCst);
            self.1.clone().ok_or_else(|| AppError::bad_gateway("down"))
        }
    }

    async fn set_ts(pool: &SqlitePool, key: &str, ts: DateTime<Utc>) {
        sqlx::query("UPDATE geocode_cache SET created_at = ?1 WHERE cache_key = ?2")
            .bind(ts.to_rfc3339())
            .bind(key)
            .execute(pool)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn component_cached_geocoder_handles_hit_miss_ttl_and_corrupt_rows() {
        let db = TestDb::new().await;
        let place = GeoResult {
            name: "Blue Bottle".into(),
            address: Some("Tokyo".into()),
            neighborhood: Some("Shibuya".into()),
            lat: 35.659,
            lng: 139.701,
            osm_type: Some("N".into()),
            osm_id: Some(1),
            category_hint: Some("coffee".into()),
        };
        let calls = Arc::new(AtomicUsize::new(0));
        let cached = CachedGeocoder::new(
            db.pool().clone(),
            StubGeocoder(calls.clone(), Some(vec![place])),
        );
        let r1 = req("  Blue Bottle ", Some((35.6591, 139.7011)), 8);
        let key = build_cache_key(&r1);

        assert_eq!(cached.search(&r1).await.unwrap().len(), 1);
        assert_eq!(
            cached
                .search(&req("blue bottle", Some((35.6594, 139.7014)), 8))
                .await
                .unwrap()
                .len(),
            1
        );
        assert_eq!(calls.load(Ordering::SeqCst), 1);

        set_ts(db.pool(), &key, Utc::now() - ChronoDuration::days(29)).await;
        assert_eq!(
            (
                cached.search(&r1).await.unwrap().len(),
                calls.load(Ordering::SeqCst)
            ),
            (1, 1)
        );
        set_ts(db.pool(), &key, Utc::now() - ChronoDuration::days(31)).await;
        assert_eq!(
            (
                cached.search(&r1).await.unwrap().len(),
                calls.load(Ordering::SeqCst)
            ),
            (1, 2)
        );

        sqlx::query("UPDATE geocode_cache SET results_json = '{bad' WHERE cache_key = ?1")
            .bind(&key)
            .execute(db.pool())
            .await
            .unwrap();
        assert_eq!(
            (
                cached.search(&r1).await.unwrap().len(),
                calls.load(Ordering::SeqCst)
            ),
            (1, 3)
        );

        let e_calls = Arc::new(AtomicUsize::new(0));
        let e_cached = CachedGeocoder::new(
            db.pool().clone(),
            StubGeocoder(e_calls.clone(), Some(vec![])),
        );
        let e_req = req("zzzzunknown", None, 8);
        assert!(
            e_cached.search(&e_req).await.unwrap().is_empty()
                && e_cached.search(&e_req).await.unwrap().is_empty()
        );
        assert_eq!(e_calls.load(Ordering::SeqCst), 1);
        set_ts(
            db.pool(),
            &build_cache_key(&e_req),
            Utc::now() - ChronoDuration::minutes(61),
        )
        .await;
        assert!(
            e_cached.search(&e_req).await.unwrap().is_empty()
                && e_calls.load(Ordering::SeqCst) == 2
        );

        let err_cached = CachedGeocoder::new(
            db.pool().clone(),
            StubGeocoder(Arc::new(AtomicUsize::new(0)), None),
        );
        let err_req = req("failing query", None, 8);
        assert!(matches!(
            err_cached.search(&err_req).await,
            Err(AppError::BadGateway(_))
        ));
        let cnt: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM geocode_cache WHERE cache_key = ?1")
                .bind(build_cache_key(&err_req))
                .fetch_one(db.pool())
                .await
                .unwrap();
        assert_eq!(cnt, 0);
        db.close().await;
    }
}
