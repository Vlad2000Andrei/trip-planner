use std::collections::HashMap;

use sqlx::sqlite::SqliteRow;
use sqlx::{Row, SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::error::AppError;
use crate::models::accommodation::{
    link_accommodations_to_day, Accommodation, DayStayingAccommodation,
};
use crate::models::day::{
    validate_reorder_ids, AddDayStopRequest, DayStop, DayStopPlace, DayWithStops,
    ReorderStopsRequest, TravelMode, UpdateDayRequest, UpdateDayStopRequest,
};
use crate::models::place::{PlaceCategory, PlacePriority, PlaceStatus};
use crate::models::route::{
    DayRouteLeg, DayRouteResponse, OptimizeDayResponse, RouteLegKind, RoutePoint,
};
use crate::models::transport::{link_transports_to_day, Transport};
use crate::services::router::{external_maps_url, RouterProvider};
use crate::services::{accommodation_service, now_iso_utc, transport_service};

const STOP_COLS: &str = "ds.id AS stop_id, ds.day_id, ds.place_id, ds.position, \
    ds.start_time, ds.duration_min, ds.travel_mode_to_next, ds.notes AS stop_notes, \
    ds.created_at AS stop_created_at, ds.updated_at AS stop_updated_at, \
    p.trip_id AS place_trip_id, p.name AS place_name, p.category AS place_category, \
    p.priority AS place_priority, p.status AS place_status, p.lat AS place_lat, p.lng AS place_lng, \
    p.address AS place_address, p.neighborhood AS place_neighborhood, p.url AS place_url, \
    p.estimated_duration_min AS place_estimated_duration_min, p.tags AS place_tags, \
    p.notes AS place_notes, p.created_at AS place_created_at, p.updated_at AS place_updated_at";

fn day_from_row(
    r: SqliteRow,
    stops: Vec<DayStop>,
    accommodations: &[Accommodation],
    transports: &[Transport],
) -> Result<DayWithStops, AppError> {
    let s = |col| r.try_get::<String, _>(col);
    let mode = s("default_travel_mode")?;
    let date = s("date")?;
    let (staying_accommodations, check_out_accommodations) =
        link_accommodations_to_day(&date, accommodations);
    let day_transports = link_transports_to_day(&date, transports);
    Ok(DayWithStops {
        id: s("id")?,
        trip_id: s("trip_id")?,
        date,
        day_number: r.try_get("day_number")?,
        title: r.try_get("title")?,
        default_travel_mode: TravelMode::from_db_str(&mode)?,
        notes: r.try_get("notes")?,
        stops,
        staying_accommodations,
        check_out_accommodations,
        transports: day_transports,
        created_at: s("created_at")?,
        updated_at: s("updated_at")?,
    })
}

fn into_stop(r: SqliteRow) -> Result<DayStop, AppError> {
    let s = |col| r.try_get::<String, _>(col);
    let tags = serde_json::from_str(&s("place_tags")?)
        .map_err(|e| AppError::internal(format!("corrupt places.tags: {e}")))?;
    let mode: Option<String> = r.try_get("travel_mode_to_next")?;
    let place_id = s("place_id")?;
    Ok(DayStop {
        id: s("stop_id")?,
        day_id: s("day_id")?,
        place_id: place_id.clone(),
        position: r.try_get("position")?,
        start_time: r.try_get("start_time")?,
        duration_min: r.try_get("duration_min")?,
        travel_mode_to_next: mode.as_deref().map(TravelMode::from_db_str).transpose()?,
        notes: r.try_get("stop_notes")?,
        place: DayStopPlace {
            id: place_id,
            trip_id: s("place_trip_id")?,
            name: s("place_name")?,
            category: PlaceCategory::from_db_str(&s("place_category")?)?,
            priority: PlacePriority::from_db_str(&s("place_priority")?)?,
            status: PlaceStatus::from_db_str(&s("place_status")?)?,
            lat: r.try_get("place_lat")?,
            lng: r.try_get("place_lng")?,
            address: r.try_get("place_address")?,
            neighborhood: r.try_get("place_neighborhood")?,
            url: r.try_get("place_url")?,
            estimated_duration_min: r.try_get("place_estimated_duration_min")?,
            tags,
            notes: r.try_get("place_notes")?,
            created_at: s("place_created_at")?,
            updated_at: s("place_updated_at")?,
        },
        created_at: s("stop_created_at")?,
        updated_at: s("stop_updated_at")?,
    })
}

async fn fetch_stop(conn: &mut SqliteConnection, stop_id: &str) -> Result<DayStop, AppError> {
    let sql = format!(
        "SELECT {STOP_COLS} FROM day_stops ds JOIN places p ON p.id = ds.place_id WHERE ds.id = ?1"
    );
    let row = sqlx::query(&sql).bind(stop_id).fetch_optional(conn).await?;
    into_stop(row.ok_or_else(|| AppError::not_found(format!("Stop {stop_id} not found")))?)
}

async fn fetch_day(conn: &mut SqliteConnection, day_id: &str) -> Result<DayWithStops, AppError> {
    let day_sql = "SELECT d.id, d.trip_id, d.date, \
        (SELECT COUNT(*) FROM days d2 WHERE d2.trip_id = d.trip_id AND d2.date <= d.date) AS day_number, \
        d.title, d.default_travel_mode, d.notes, d.created_at, d.updated_at FROM days d WHERE d.id = ?1";
    let day_row = sqlx::query(day_sql)
        .bind(day_id)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or_else(|| AppError::not_found(format!("Day {day_id} not found")))?;
    let stops_sql = format!("SELECT {STOP_COLS} FROM day_stops ds JOIN places p ON p.id = ds.place_id WHERE ds.day_id = ?1 ORDER BY ds.position ASC, ds.id ASC");
    let stops = sqlx::query(&stops_sql)
        .bind(day_id)
        .fetch_all(&mut *conn)
        .await?
        .into_iter()
        .map(into_stop)
        .collect::<Result<Vec<_>, _>>()?;
    let trip_id: String = day_row.try_get("trip_id")?;
    let accommodations =
        accommodation_service::fetch_trip_accommodations(&mut *conn, &trip_id).await?;
    let transports = transport_service::fetch_trip_transports(&mut *conn, &trip_id).await?;
    day_from_row(day_row, stops, &accommodations, &transports)
}

pub async fn list_days(pool: &SqlitePool, trip_id: &str) -> Result<Vec<DayWithStops>, AppError> {
    let mut conn = pool.acquire().await?;
    if sqlx::query_scalar::<_, i64>("SELECT 1 FROM trips WHERE id = ?1")
        .bind(trip_id)
        .fetch_optional(&mut *conn)
        .await?
        .is_none()
    {
        return Err(AppError::not_found(format!("Trip {trip_id} not found")));
    }
    let days_sql = "SELECT id, trip_id, date, ROW_NUMBER() OVER (ORDER BY date ASC) AS day_number, \
        title, default_travel_mode, notes, created_at, updated_at FROM days WHERE trip_id = ?1 ORDER BY date ASC";
    let day_rows = sqlx::query(days_sql)
        .bind(trip_id)
        .fetch_all(&mut *conn)
        .await?;
    if day_rows.is_empty() {
        return Ok(Vec::new());
    }
    let stops_sql = format!(
        "SELECT {STOP_COLS} FROM day_stops ds JOIN days d ON d.id = ds.day_id \
         JOIN places p ON p.id = ds.place_id WHERE d.trip_id = ?1 ORDER BY d.date ASC, ds.position ASC, ds.id ASC"
    );
    let mut by_day: HashMap<String, Vec<DayStop>> = HashMap::new();
    for row in sqlx::query(&stops_sql)
        .bind(trip_id)
        .fetch_all(&mut *conn)
        .await?
    {
        let stop = into_stop(row)?;
        by_day.entry(stop.day_id.clone()).or_default().push(stop);
    }
    let accommodations =
        accommodation_service::fetch_trip_accommodations(&mut conn, trip_id).await?;
    let transports = transport_service::fetch_trip_transports(&mut conn, trip_id).await?;
    day_rows
        .into_iter()
        .map(|r| {
            let id: String = r.try_get("id")?;
            let s = by_day.remove(&id).unwrap_or_default();
            day_from_row(r, s, &accommodations, &transports)
        })
        .collect()
}

pub async fn update_day(
    pool: &SqlitePool,
    day_id: &str,
    req: UpdateDayRequest,
) -> Result<DayWithStops, AppError> {
    let mut tx = pool.begin().await?;
    let cur = fetch_day(&mut tx, day_id).await?;
    let (title, mode, notes) = req.merge_and_validate(&cur)?;
    let now = now_iso_utc();
    sqlx::query("UPDATE days SET title = ?2, default_travel_mode = ?3, notes = ?4, updated_at = ?5 WHERE id = ?1")
        .bind(day_id).bind(&title).bind(mode.as_str()).bind(&notes).bind(&now).execute(&mut *tx).await?;
    let updated = fetch_day(&mut tx, day_id).await?;
    tx.commit().await?;
    Ok(updated)
}

pub async fn add_stop(
    pool: &SqlitePool,
    day_id: &str,
    req: AddDayStopRequest,
) -> Result<DayStop, AppError> {
    let (place_id, position, f) = req.validate()?;
    let mut tx = pool.begin().await?;
    let day_trip: String = sqlx::query_scalar("SELECT trip_id FROM days WHERE id = ?1")
        .bind(day_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::not_found(format!("Day {day_id} not found")))?;
    let place_trip: String = sqlx::query_scalar("SELECT trip_id FROM places WHERE id = ?1")
        .bind(&place_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::not_found(format!("Place {place_id} not found")))?;
    if place_trip != day_trip {
        return Err(AppError::validation(
            "Place does not belong to the same trip as this day",
        ));
    }
    if sqlx::query_scalar::<_, i64>("SELECT 1 FROM day_stops WHERE day_id = ?1 AND place_id = ?2")
        .bind(day_id)
        .bind(&place_id)
        .fetch_optional(&mut *tx)
        .await?
        .is_some()
    {
        return Err(AppError::conflict(
            "PLACE_ALREADY_SCHEDULED",
            "Place is already scheduled on this day",
        ));
    }
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM day_stops WHERE day_id = ?1")
        .bind(day_id)
        .fetch_one(&mut *tx)
        .await?;
    let pos = position.map_or(count, |p| p.min(count));
    let now = now_iso_utc();
    if pos < count {
        sqlx::query("UPDATE day_stops SET position = position + 1, updated_at = ?3 WHERE day_id = ?1 AND position >= ?2")
            .bind(day_id).bind(pos).bind(&now).execute(&mut *tx).await?;
    }
    let sid = Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO day_stops (id, day_id, place_id, position, start_time, duration_min, travel_mode_to_next, notes, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
    )
    .bind(&sid).bind(day_id).bind(&place_id).bind(pos)
    .bind(&f.start_time).bind(f.duration_min).bind(f.travel_mode_to_next.map(TravelMode::as_str)).bind(&f.notes).bind(&now)
    .execute(&mut *tx).await?;
    let stop = fetch_stop(&mut tx, &sid).await?;
    tx.commit().await?;
    Ok(stop)
}

pub async fn update_stop(
    pool: &SqlitePool,
    stop_id: &str,
    req: UpdateDayStopRequest,
) -> Result<DayStop, AppError> {
    let mut tx = pool.begin().await?;
    let cur = fetch_stop(&mut tx, stop_id).await?;
    let f = req.merge_and_validate(&cur)?;
    let now = now_iso_utc();
    sqlx::query("UPDATE day_stops SET start_time = ?2, duration_min = ?3, travel_mode_to_next = ?4, notes = ?5, updated_at = ?6 WHERE id = ?1")
        .bind(stop_id).bind(&f.start_time).bind(f.duration_min)
        .bind(f.travel_mode_to_next.map(TravelMode::as_str)).bind(&f.notes).bind(&now)
        .execute(&mut *tx).await?;
    let updated = fetch_stop(&mut tx, stop_id).await?;
    tx.commit().await?;
    Ok(updated)
}

pub async fn delete_stop(pool: &SqlitePool, stop_id: &str) -> Result<(), AppError> {
    let mut tx = pool.begin().await?;
    let day_id: String = sqlx::query_scalar("SELECT day_id FROM day_stops WHERE id = ?1")
        .bind(stop_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::not_found(format!("Stop {stop_id} not found")))?;
    sqlx::query("DELETE FROM day_stops WHERE id = ?1")
        .bind(stop_id)
        .execute(&mut *tx)
        .await?;
    let rem: Vec<(String, i64)> = sqlx::query_as(
        "SELECT id, position FROM day_stops WHERE day_id = ?1 ORDER BY position ASC, id ASC",
    )
    .bind(&day_id)
    .fetch_all(&mut *tx)
    .await?;
    let now = now_iso_utc();
    for (idx, (id, pos)) in rem.into_iter().enumerate() {
        let new_pos = idx as i64;
        if pos != new_pos {
            sqlx::query("UPDATE day_stops SET position = ?2, updated_at = ?3 WHERE id = ?1")
                .bind(id)
                .bind(new_pos)
                .bind(&now)
                .execute(&mut *tx)
                .await?;
        }
    }
    tx.commit().await?;
    Ok(())
}

async fn apply_stop_positions(
    tx: &mut SqliteConnection,
    day_id: &str,
    stop_ids: &[String],
) -> Result<DayWithStops, AppError> {
    let now = now_iso_utc();
    for (idx, sid) in stop_ids.iter().enumerate() {
        let n = sqlx::query(
            "UPDATE day_stops SET position = ?1, updated_at = ?2 WHERE id = ?3 AND day_id = ?4",
        )
        .bind(idx as i64)
        .bind(&now)
        .bind(sid)
        .bind(day_id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if n != 1 {
            return Err(AppError::internal(format!(
                "unexpected affected rows ({n}) updating stop {sid}"
            )));
        }
    }
    fetch_day(tx, day_id).await
}

pub async fn reorder_stops(
    pool: &SqlitePool,
    day_id: &str,
    req: ReorderStopsRequest,
) -> Result<DayWithStops, AppError> {
    let mut tx = pool.begin().await?;
    if sqlx::query_scalar::<_, i64>("SELECT 1 FROM days WHERE id = ?1")
        .bind(day_id)
        .fetch_optional(&mut *tx)
        .await?
        .is_none()
    {
        return Err(AppError::not_found(format!("Day {day_id} not found")));
    }
    let existing: Vec<String> = sqlx::query_scalar(
        "SELECT id FROM day_stops WHERE day_id = ?1 ORDER BY position ASC, id ASC",
    )
    .bind(day_id)
    .fetch_all(&mut *tx)
    .await?;
    validate_reorder_ids(&existing, &req.stop_ids)?;
    let updated = apply_stop_positions(&mut tx, day_id, &req.stop_ids).await?;
    tx.commit().await?;
    Ok(updated)
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct HotelAnchor {
    pub id: String,
    pub point: RoutePoint,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct PlannedRouteLeg {
    pub kind: RouteLegKind,
    pub from_id: String,
    pub to_id: String,
    pub from: RoutePoint,
    pub to: RoutePoint,
    pub mode: TravelMode,
}

/// Picks the first staying accommodation with paired coordinates in `(check_in_date, name, id)` order.
pub(crate) fn select_hotel_anchor(
    staying: &[DayStayingAccommodation],
) -> Result<Option<HotelAnchor>, AppError> {
    let best = staying
        .iter()
        .filter_map(|s| {
            s.accommodation
                .lat
                .zip(s.accommodation.lng)
                .map(|coords| (&s.accommodation, coords))
        })
        .min_by_key(|(acc, _)| (&acc.check_in_date, &acc.name, &acc.id));
    let Some((acc, (lat, lng))) = best else {
        return Ok(None);
    };
    Ok(Some(HotelAnchor {
        id: acc.id.clone(),
        point: RoutePoint::new(lat, lng)?,
    }))
}

/// Builds sequential route legs for a day, optionally wrapping stops as `[hotel, ...stops, hotel]`.
pub(crate) fn build_day_route_plan(
    day: &DayWithStops,
    anchor: Option<&HotelAnchor>,
) -> Result<Vec<PlannedRouteLeg>, AppError> {
    if day.stops.is_empty() {
        return Ok(Vec::new());
    }
    let stop_pts: Vec<RoutePoint> = day
        .stops
        .iter()
        .map(|s| RoutePoint::new(s.place.lat, s.place.lng))
        .collect::<Result<_, _>>()?;
    let mut plan = Vec::with_capacity(day.stops.len() + 1);
    if let Some(hotel) = anchor {
        plan.push(PlannedRouteLeg {
            kind: RouteLegKind::HotelStart,
            from_id: hotel.id.clone(),
            to_id: day.stops[0].id.clone(),
            from: hotel.point,
            to: stop_pts[0],
            mode: day.default_travel_mode,
        });
    }
    for (idx, pair) in day.stops.windows(2).enumerate() {
        plan.push(PlannedRouteLeg {
            kind: RouteLegKind::Stop,
            from_id: pair[0].id.clone(),
            to_id: pair[1].id.clone(),
            from: stop_pts[idx],
            to: stop_pts[idx + 1],
            mode: pair[0]
                .travel_mode_to_next
                .unwrap_or(day.default_travel_mode),
        });
    }
    if let Some(hotel) = anchor {
        let last = day.stops.len() - 1;
        plan.push(PlannedRouteLeg {
            kind: RouteLegKind::HotelEnd,
            from_id: day.stops[last].id.clone(),
            to_id: hotel.id.clone(),
            from: stop_pts[last],
            to: hotel.point,
            mode: day.default_travel_mode,
        });
    }
    Ok(plan)
}

pub async fn get_day_route(
    pool: &SqlitePool,
    router: &dyn RouterProvider,
    day_id: &str,
    include_hotel_anchors: bool,
) -> Result<DayRouteResponse, AppError> {
    let day = {
        let mut conn = pool.acquire().await?;
        fetch_day(&mut conn, day_id).await?
    };
    let anchor = if include_hotel_anchors {
        select_hotel_anchor(&day.staying_accommodations)?
    } else {
        None
    };
    let plan = build_day_route_plan(&day, anchor.as_ref())?;
    let mut legs = Vec::with_capacity(plan.len());
    let (mut total_distance_meters, mut total_duration_seconds) = (0_i64, 0_i64);
    for item in plan {
        let routed = router.route_leg(item.from, item.to, item.mode).await?;
        total_distance_meters += routed.distance_m;
        total_duration_seconds += routed.duration_s;
        legs.push(DayRouteLeg {
            kind: item.kind,
            from_stop_id: item.from_id,
            to_stop_id: item.to_id,
            mode: item.mode,
            provider: routed.provider,
            is_estimate: routed.is_estimate,
            distance_meters: routed.distance_m,
            duration_seconds: routed.duration_s,
            geometry_geojson: routed.geometry,
            external_maps_url: external_maps_url(item.from, item.to, item.mode),
        });
    }
    Ok(DayRouteResponse {
        day_id: day.id,
        date: day.date,
        default_travel_mode: day.default_travel_mode,
        total_distance_meters,
        total_duration_seconds,
        legs,
    })
}

fn is_valid_permutation(indices: &[usize], len: usize) -> bool {
    if indices.len() != len {
        return false;
    }
    let mut seen = vec![false; len];
    indices
        .iter()
        .all(|&i| i < len && !std::mem::replace(&mut seen[i], true))
}

/// Previews or atomically persists a Valhalla TSP stop optimization for a day.
pub async fn optimize_day(
    pool: &SqlitePool,
    router: &dyn RouterProvider,
    day_id: &str,
    apply: bool,
    include_hotel_anchors: bool,
) -> Result<OptimizeDayResponse, AppError> {
    let day = {
        let mut conn = pool.acquire().await?;
        fetch_day(&mut conn, day_id).await?
    };
    let anchor = if include_hotel_anchors {
        select_hotel_anchor(&day.staying_accommodations)?
    } else {
        None
    };
    let current_stop_ids: Vec<String> = day.stops.iter().map(|s| s.id.clone()).collect();
    let min_stops = if anchor.is_some() { 3 } else { 4 };
    if day.stops.len() < min_stops {
        return Ok(OptimizeDayResponse {
            day_id: day.id,
            applied: false,
            unchanged: true,
            current_stop_ids: current_stop_ids.clone(),
            optimized_stop_ids: current_stop_ids,
            current_distance_meters: 0,
            current_duration_seconds: 0,
            optimized_distance_meters: 0,
            optimized_duration_seconds: 0,
            saved_distance_meters: 0,
            saved_duration_seconds: 0,
            stops: day.stops,
        });
    }

    let mode = match day.default_travel_mode {
        TravelMode::Transit => TravelMode::Walk,
        m => m,
    };
    let stop_pts: Vec<RoutePoint> = day
        .stops
        .iter()
        .map(|s| RoutePoint::new(s.place.lat, s.place.lng))
        .collect::<Result<_, _>>()?;
    let (opt_waypoints, current_route_waypoints, round_trip) = match anchor {
        Some(ref hotel) => {
            let mut opt_pts = Vec::with_capacity(stop_pts.len() + 1);
            opt_pts.push(hotel.point);
            opt_pts.extend_from_slice(&stop_pts);
            let mut cur_pts = Vec::with_capacity(stop_pts.len() + 2);
            cur_pts.push(hotel.point);
            cur_pts.extend_from_slice(&stop_pts);
            cur_pts.push(hotel.point);
            (opt_pts, cur_pts, true)
        }
        None => (stop_pts.clone(), stop_pts, false),
    };
    let opt = router
        .optimize_order(&opt_waypoints, round_trip, mode)
        .await?;
    let stop_indices: Vec<usize> = if round_trip {
        if opt.ordered_indices.first() != Some(&0)
            || opt.ordered_indices.len() != day.stops.len() + 1
        {
            return Err(AppError::bad_gateway(
                "routing provider returned invalid anchored stop permutation",
            ));
        }
        opt.ordered_indices[1..]
            .iter()
            .map(|&i| {
                i.checked_sub(1).ok_or_else(|| {
                    AppError::bad_gateway("routing provider returned invalid anchored stop index")
                })
            })
            .collect::<Result<Vec<_>, _>>()?
    } else {
        opt.ordered_indices
    };
    if !is_valid_permutation(&stop_indices, day.stops.len()) {
        return Err(AppError::bad_gateway(
            "routing provider returned invalid stop permutation",
        ));
    }
    let optimized_stop_ids: Vec<String> = stop_indices
        .iter()
        .map(|&i| day.stops[i].id.clone())
        .collect();
    let unchanged = optimized_stop_ids == current_stop_ids;
    let (mut cur_m, mut cur_s) = if unchanged {
        (opt.distance_m, opt.duration_s)
    } else {
        (0, 0)
    };
    if !unchanged {
        for pair in current_route_waypoints.windows(2) {
            let leg = router.route_leg(pair[0], pair[1], mode).await?;
            cur_m += leg.distance_m;
            cur_s += leg.duration_s;
        }
    }
    let (applied, stops) = if apply && !unchanged {
        let mut tx = pool.begin().await?;
        let existing: Vec<String> = sqlx::query_scalar(
            "SELECT id FROM day_stops WHERE day_id = ?1 ORDER BY position ASC, id ASC",
        )
        .bind(day_id)
        .fetch_all(&mut *tx)
        .await?;
        if existing != current_stop_ids {
            return Err(AppError::conflict(
                "STOPS_CHANGED",
                "Day stops changed while optimizing; please retry",
            ));
        }
        let updated = apply_stop_positions(&mut tx, day_id, &optimized_stop_ids).await?;
        tx.commit().await?;
        (true, updated.stops)
    } else {
        let stops = stop_indices.iter().map(|&i| day.stops[i].clone()).collect();
        (false, stops)
    };

    Ok(OptimizeDayResponse {
        day_id: day.id,
        applied,
        unchanged,
        current_stop_ids,
        optimized_stop_ids,
        current_distance_meters: cur_m,
        current_duration_seconds: cur_s,
        optimized_distance_meters: opt.distance_m,
        optimized_duration_seconds: opt.duration_s,
        saved_distance_meters: cur_m - opt.distance_m,
        saved_duration_seconds: cur_s - opt.duration_s,
        stops,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_support::TestDb;
    use crate::models::place::{CreatePlaceRequest, PlaceCategory};
    use crate::models::trip::CreateTripRequest;
    use crate::services::{place_service, trip_service};

    fn nf<T: std::fmt::Debug>(r: Result<T, AppError>) -> bool {
        matches!(r, Err(AppError::NotFound(_)))
    }
    fn val<T: std::fmt::Debug>(r: Result<T, AppError>) -> bool {
        matches!(r, Err(AppError::Validation(_)))
    }
    fn s_req(pid: &str, pos: Option<i64>) -> AddDayStopRequest {
        AddDayStopRequest {
            place_id: pid.into(),
            position: pos,
            ..Default::default()
        }
    }
    fn pos_of(stops: &[DayStop]) -> Vec<(String, i64)> {
        stops.iter().map(|s| (s.id.clone(), s.position)).collect()
    }
    async fn reord(p: &SqlitePool, did: &str, ids: Vec<String>) -> Result<DayWithStops, AppError> {
        reorder_stops(p, did, ReorderStopsRequest { stop_ids: ids }).await
    }
    async fn patch_day(p: &SqlitePool, did: &str, j: &str) -> Result<DayWithStops, AppError> {
        update_day(p, did, serde_json::from_str(j).unwrap()).await
    }
    async fn patch_stop(p: &SqlitePool, sid: &str, j: &str) -> Result<DayStop, AppError> {
        update_stop(p, sid, serde_json::from_str(j).unwrap()).await
    }
    async fn setup_trip(
        p: &SqlitePool,
        title: &str,
        dates: Option<(&str, &str)>,
    ) -> (String, Vec<String>) {
        let mut req = CreateTripRequest {
            title: title.into(),
            ..Default::default()
        };
        if let Some((s, e)) = dates {
            (req.start_date, req.end_date) = (Some(s.into()), Some(e.into()));
        }
        let trip = trip_service::create_trip(p, req).await.unwrap();
        let days = sqlx::query_scalar("SELECT id FROM days WHERE trip_id = ?1 ORDER BY date ASC")
            .bind(&trip.id)
            .fetch_all(p)
            .await
            .unwrap();
        (trip.id, days)
    }
    async fn mk_place(p: &SqlitePool, tid: &str, name: &str) -> String {
        let r = CreatePlaceRequest {
            name: name.into(),
            category: PlaceCategory::Food,
            priority: None,
            status: None,
            lat: 35.0,
            lng: 135.7,
            address: None,
            neighborhood: None,
            url: None,
            estimated_duration_min: Some(45),
            tags: vec!["tag".into()],
            notes: None,
        };
        place_service::create_place(p, tid, r).await.unwrap().id
    }

    #[tokio::test]
    async fn component_list_and_update_days() {
        let db = TestDb::new().await;
        let p = db.pool();
        assert!(nf(list_days(p, "no").await) && nf(patch_day(p, "no", "{}").await));
        let (draft_id, _) = setup_trip(p, "Draft", None).await;
        assert!(list_days(p, &draft_id).await.unwrap().is_empty());

        let (tid, days) = setup_trip(p, "Kyoto", Some(("2026-10-12", "2026-10-14"))).await;
        let p1 = mk_place(p, &tid, "Nishiki").await;
        let p2 = mk_place(p, &tid, "Kiyomizu").await;
        add_stop(p, &days[1], s_req(&p1, None)).await.unwrap();
        add_stop(p, &days[1], s_req(&p2, Some(0))).await.unwrap();

        let j_up =
            r#"{"title":"  Higashiyama  ","default_travel_mode":"transit","notes":"  Early  "}"#;
        let pt = patch_day(p, &days[1], j_up).await.unwrap();
        assert!(pt.day_number == 2 && pt.title.as_deref() == Some("Higashiyama"));
        assert!(pt.default_travel_mode == TravelMode::Transit);
        assert!(pt.notes.as_deref() == Some("Early") && pt.stops.len() == 2);

        let clr = patch_day(p, &days[1], r#"{"title":null,"notes":null}"#)
            .await
            .unwrap();
        assert!(clr.title.is_none() && clr.notes.is_none());
        assert_eq!(clr.default_travel_mode, TravelMode::Transit);
        let bad_d = UpdateDayRequest {
            title: Some(Some("x".repeat(201))),
            ..Default::default()
        };
        assert!(val(update_day(p, &days[1], bad_d).await));

        let listed = list_days(p, &tid).await.unwrap();
        assert_eq!(
            listed.iter().map(|d| d.day_number).collect::<Vec<_>>(),
            [1, 2, 3]
        );
        assert!(listed[1].stops[0].position == 0 && listed[1].stops[0].place.name == "Kiyomizu");
        assert!(listed[1].stops[1].position == 1 && listed[1].stops[1].place.name == "Nishiki");
        assert!(listed[1].staying_accommodations.is_empty());
        assert!(listed[1].check_out_accommodations.is_empty() && listed[1].transports.is_empty());
        db.close().await;
    }

    #[tokio::test]
    async fn component_add_stop_guards_cross_trip_and_same_day_duplicates() {
        let db = TestDb::new().await;
        let p = db.pool();
        let (tid1, d1) = setup_trip(p, "T1", Some(("2026-10-12", "2026-10-13"))).await;
        let (tid2, _) = setup_trip(p, "T2", Some(("2026-10-12", "2026-10-12"))).await;
        let p1 = mk_place(p, &tid1, "Arashiyama").await;
        let p_foreign = mk_place(p, &tid2, "Senso-ji").await;

        assert!(nf(add_stop(p, "no-day", s_req(&p1, None)).await));
        assert!(nf(add_stop(p, &d1[0], s_req("no-place", None)).await));
        assert!(val(add_stop(p, &d1[0], s_req(&p_foreign, None)).await));

        let req = AddDayStopRequest {
            place_id: p1.clone(),
            position: Some(99),
            start_time: Some("09:00".into()),
            duration_min: Some(90),
            travel_mode_to_next: Some(TravelMode::Walk),
            notes: Some("AM".into()),
        };
        let s1 = add_stop(p, &d1[0], req).await.unwrap();
        assert!(s1.position == 0 && s1.place.id == p1);

        let dup = add_stop(p, &d1[0], s_req(&p1, None)).await;
        assert!(
            matches!(dup, Err(AppError::Conflict { ref code, .. }) if code == "PLACE_ALREADY_SCHEDULED")
        );
        assert_eq!(
            add_stop(p, &d1[1], s_req(&p1, None)).await.unwrap().day_id,
            d1[1]
        );
        db.close().await;
    }

    #[tokio::test]
    async fn component_update_delete_compact_and_atomic_reorder() {
        let db = TestDb::new().await;
        let p = db.pool();
        let (tid, days) = setup_trip(p, "Trip", Some(("2026-10-12", "2026-10-12"))).await;
        let (p1, p2, p3) = (
            mk_place(p, &tid, "P1").await,
            mk_place(p, &tid, "P2").await,
            mk_place(p, &tid, "P3").await,
        );

        let r1 = AddDayStopRequest {
            place_id: p1.clone(),
            start_time: Some("10:00".into()),
            duration_min: Some(60),
            travel_mode_to_next: Some(TravelMode::Bike),
            notes: Some("Keep".into()),
            ..Default::default()
        };
        let s1 = add_stop(p, &days[0], r1).await.unwrap();
        let s2 = add_stop(p, &days[0], s_req(&p2, None)).await.unwrap();
        let s3 = add_stop(p, &days[0], s_req(&p3, None)).await.unwrap();

        assert!(nf(patch_stop(p, "no", "{}").await));
        assert!(val(patch_stop(p, &s1.id, r#"{"start_time":"25:00"}"#).await));
        let pt = patch_stop(p, &s1.id, r#"{"duration_min":75}"#)
            .await
            .unwrap();
        assert!(pt.duration_min == Some(75) && pt.start_time.as_deref() == Some("10:00"));
        assert!(
            pt.travel_mode_to_next == Some(TravelMode::Bike) && pt.notes.as_deref() == Some("Keep")
        );

        let j_clr =
            r#"{"start_time":null,"duration_min":null,"travel_mode_to_next":null,"notes":null}"#;
        let clr = patch_stop(p, &s1.id, j_clr).await.unwrap();
        assert!(clr.start_time.is_none() && clr.duration_min.is_none());
        assert!(clr.travel_mode_to_next.is_none() && clr.notes.is_none());

        let re = reord(
            p,
            &days[0],
            vec![s3.id.clone(), s1.id.clone(), s2.id.clone()],
        )
        .await
        .unwrap();
        let exp = vec![(s3.id.clone(), 0), (s1.id.clone(), 1), (s2.id.clone(), 2)];
        assert_eq!(pos_of(&re.stops), exp);

        for bad in [
            vec![s3.id.clone(), s1.id.clone()],
            vec![s3.id.clone(), s3.id.clone(), s2.id.clone()],
            vec![s3.id.clone(), s1.id.clone(), "x".into()],
        ] {
            assert!(val(reord(p, &days[0], bad).await));
        }
        assert!(nf(reord(p, "no", vec![]).await));
        assert_eq!(pos_of(&list_days(p, &tid).await.unwrap()[0].stops), exp);

        assert!(nf(delete_stop(p, "no").await));
        delete_stop(p, &s1.id).await.unwrap();
        assert_eq!(
            pos_of(&list_days(p, &tid).await.unwrap()[0].stops),
            vec![(s3.id, 0), (s2.id, 1)]
        );
        assert!(place_service::get_place(p, &p1).await.is_ok());
        db.close().await;
    }

    #[tokio::test]
    async fn component_get_day_route_handles_empty_single_and_mode_overrides() {
        use crate::models::route::{GeoJsonLineString, RoutePoint, RoutedLeg};
        use crate::services::router::RouterProvider;

        struct EchoRouter;
        #[async_trait::async_trait]
        impl RouterProvider for EchoRouter {
            fn provider_name(&self) -> &'static str {
                "echo"
            }
            async fn route_leg(
                &self,
                f: RoutePoint,
                t: RoutePoint,
                m: TravelMode,
            ) -> Result<RoutedLeg, AppError> {
                Ok(RoutedLeg {
                    provider: format!("echo-{}", m.as_str()),
                    distance_m: 1000,
                    duration_s: 300,
                    geometry: GeoJsonLineString::new(vec![[f.lng, f.lat], [t.lng, t.lat]]),
                    is_estimate: false,
                })
            }
            async fn optimize_order(
                &self,
                _: &[RoutePoint],
                _: bool,
                _: TravelMode,
            ) -> Result<crate::models::route::OptimizeOrderResult, AppError> {
                Err(AppError::bad_gateway("echo optimize unused"))
            }
        }

        let db = TestDb::new().await;
        let p = db.pool();
        assert!(nf(get_day_route(p, &EchoRouter, "no", false).await));

        let (tid, days) = setup_trip(p, "Kyoto", Some(("2026-10-12", "2026-10-12"))).await;
        let empty = get_day_route(p, &EchoRouter, &days[0], false)
            .await
            .unwrap();
        assert_eq!(
            (
                empty.total_distance_meters,
                empty.total_duration_seconds,
                empty.legs.len()
            ),
            (0, 0, 0)
        );

        let (p1, p2, p3) = (
            mk_place(p, &tid, "P1").await,
            mk_place(p, &tid, "P2").await,
            mk_place(p, &tid, "P3").await,
        );
        let s1 = add_stop(p, &days[0], s_req(&p1, None)).await.unwrap();
        assert!(get_day_route(p, &EchoRouter, &days[0], true)
            .await
            .unwrap()
            .legs
            .is_empty());

        let mut r2 = s_req(&p2, None);
        r2.travel_mode_to_next = Some(TravelMode::Bike);
        let s2 = add_stop(p, &days[0], r2).await.unwrap();
        let s3 = add_stop(p, &days[0], s_req(&p3, None)).await.unwrap();
        patch_day(p, &days[0], r#"{"default_travel_mode":"drive"}"#)
            .await
            .unwrap();

        let rt = get_day_route(p, &EchoRouter, &days[0], false)
            .await
            .unwrap();
        assert_eq!(
            (
                rt.default_travel_mode,
                rt.total_distance_meters,
                rt.total_duration_seconds
            ),
            (TravelMode::Drive, 2000, 600)
        );
        let summary: Vec<_> = rt
            .legs
            .iter()
            .map(|l| (&*l.from_stop_id, &*l.to_stop_id, l.mode, &*l.provider))
            .collect();
        assert_eq!(
            summary,
            vec![
                (&*s1.id, &*s2.id, TravelMode::Drive, "echo-drive"),
                (&*s2.id, &*s3.id, TravelMode::Bike, "echo-bike")
            ]
        );
        db.close().await;
    }

    #[tokio::test]
    async fn component_optimize_day_short_circuits_previews_applies_and_guards_conflicts() {
        use crate::models::route::{GeoJsonLineString, OptimizeOrderResult, RoutePoint, RoutedLeg};
        use crate::services::router::RouterProvider;
        use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
        use std::sync::{Arc, Mutex};

        type Race = Option<(Arc<SqlitePool>, String, Vec<String>)>;
        struct OptStub(
            AtomicUsize,
            i64,
            i64,
            Mutex<Result<OptimizeOrderResult, String>>,
            Race,
        );
        #[async_trait::async_trait]
        impl RouterProvider for OptStub {
            fn provider_name(&self) -> &'static str {
                "opt-stub"
            }
            async fn route_leg(
                &self,
                f: RoutePoint,
                t: RoutePoint,
                _: TravelMode,
            ) -> Result<RoutedLeg, AppError> {
                self.0.fetch_add(1, SeqCst);
                let geometry = GeoJsonLineString::new(vec![[f.lng, f.lat], [t.lng, t.lat]]);
                Ok(RoutedLeg {
                    provider: "opt-stub".into(),
                    distance_m: self.1,
                    duration_s: self.2,
                    geometry,
                    is_estimate: false,
                })
            }
            async fn optimize_order(
                &self,
                _: &[RoutePoint],
                _: bool,
                _: TravelMode,
            ) -> Result<OptimizeOrderResult, AppError> {
                self.0.fetch_add(1, SeqCst);
                if let Some((pool, did, stop_ids)) = &self.4 {
                    reorder_stops(
                        pool,
                        did,
                        ReorderStopsRequest {
                            stop_ids: stop_ids.clone(),
                        },
                    )
                    .await
                    .unwrap();
                }
                self.3
                    .lock()
                    .unwrap()
                    .clone()
                    .map_err(AppError::bad_gateway)
            }
        }
        let mk = |lm, ls, idx: Vec<usize>, d, s, race| {
            let res = OptimizeOrderResult {
                ordered_indices: idx,
                distance_m: d,
                duration_s: s,
            };
            OptStub(AtomicUsize::new(0), lm, ls, Mutex::new(Ok(res)), race)
        };
        let mets = |r: &OptimizeDayResponse| {
            [
                r.current_distance_meters,
                r.optimized_distance_meters,
                r.saved_distance_meters,
                r.current_duration_seconds,
                r.optimized_duration_seconds,
                r.saved_duration_seconds,
            ]
        };

        let db = TestDb::new().await;
        let p = db.pool();
        let stub = mk(1000, 600, vec![0, 2, 1, 3], 2000, 1200, None);
        assert!(nf(optimize_day(p, &stub, "no", false, false).await));

        let (tid, days) = setup_trip(p, "Kyoto", Some(("2026-10-12", "2026-10-12"))).await;
        let did = &days[0];
        let mut sids = Vec::new();
        for n in 1..=4 {
            let r = optimize_day(p, &stub, did, true, false).await.unwrap();
            assert!(r.unchanged && !r.applied && mets(&r) == [0; 6] && stub.0.load(SeqCst) == 0);
            let pid = mk_place(p, &tid, &format!("P{n}")).await;
            sids.push(add_stop(p, did, s_req(&pid, None)).await.unwrap().id);
        }

        let prev = optimize_day(p, &stub, did, false, false).await.unwrap();
        let exp_ids = vec![
            sids[0].clone(),
            sids[2].clone(),
            sids[1].clone(),
            sids[3].clone(),
        ];
        assert!(
            !prev.applied
                && !prev.unchanged
                && prev.current_stop_ids == sids
                && prev.optimized_stop_ids == exp_ids
        );
        assert_eq!(mets(&prev), [3000, 2000, 1000, 1800, 1200, 600]);
        assert_eq!(
            pos_of(&list_days(p, &tid).await.unwrap()[0].stops),
            sids.iter()
                .enumerate()
                .map(|(i, id)| (id.clone(), i as i64))
                .collect::<Vec<_>>()
        );

        let neg = optimize_day(
            p,
            &mk(400, 200, vec![0, 2, 1, 3], 1500, 900, None),
            did,
            false,
            false,
        )
        .await
        .unwrap();
        assert_eq!(
            (neg.saved_distance_meters, neg.saved_duration_seconds),
            (-300, -300)
        );

        *stub.3.lock().unwrap() = Ok(OptimizeOrderResult {
            ordered_indices: vec![0, 1, 2, 3],
            distance_m: 2000,
            duration_s: 1200,
        });
        let same = optimize_day(p, &stub, did, true, false).await.unwrap();
        assert!(same.unchanged && !same.applied && same.saved_distance_meters == 0);

        *stub.3.lock().unwrap() = Err("valhalla down".into());
        assert!(matches!(
            optimize_day(p, &stub, did, true, false).await,
            Err(AppError::BadGateway(_))
        ));

        *stub.3.lock().unwrap() = Ok(OptimizeOrderResult {
            ordered_indices: vec![0, 2, 1, 3],
            distance_m: 2000,
            duration_s: 1200,
        });
        let applied = optimize_day(p, &stub, did, true, false).await.unwrap();
        let exp_pos: Vec<_> = exp_ids
            .iter()
            .enumerate()
            .map(|(i, id)| (id.clone(), i as i64))
            .collect();
        assert!(applied.applied && !applied.unchanged && pos_of(&applied.stops) == exp_pos);
        assert_eq!(pos_of(&list_days(p, &tid).await.unwrap()[0].stops), exp_pos);

        let swapped = vec![
            sids[2].clone(),
            sids[0].clone(),
            sids[1].clone(),
            sids[3].clone(),
        ];
        let race = mk(
            1000,
            600,
            vec![0, 2, 1, 3],
            1500,
            900,
            Some((Arc::new(p.clone()), did.clone(), swapped)),
        );
        let err = optimize_day(p, &race, did, true, false).await;
        assert!(matches!(err, Err(AppError::Conflict { ref code, .. }) if code == "STOPS_CHANGED"));
        db.close().await;
    }

    #[tokio::test]
    async fn component_hotel_anchoring_selection_route_and_optimize() {
        use crate::models::accommodation::CreateAccommodationRequest;
        use crate::models::route::{GeoJsonLineString, OptimizeOrderResult, RoutePoint, RoutedLeg};
        use crate::services::router::RouterProvider;
        use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
        use std::sync::Mutex;

        struct AnchorSpy {
            calls: AtomicUsize,
            seen_round_trip: Mutex<Option<(Vec<RoutePoint>, bool, TravelMode)>>,
            opt_res: Mutex<OptimizeOrderResult>,
        }
        #[async_trait::async_trait]
        impl RouterProvider for AnchorSpy {
            fn provider_name(&self) -> &'static str {
                "anchor-spy"
            }
            async fn route_leg(
                &self,
                f: RoutePoint,
                t: RoutePoint,
                _: TravelMode,
            ) -> Result<RoutedLeg, AppError> {
                self.calls.fetch_add(1, SeqCst);
                Ok(RoutedLeg {
                    provider: "anchor-spy".into(),
                    distance_m: 500,
                    duration_s: 200,
                    geometry: GeoJsonLineString::new(vec![[f.lng, f.lat], [t.lng, t.lat]]),
                    is_estimate: false,
                })
            }
            async fn optimize_order(
                &self,
                pts: &[RoutePoint],
                rt: bool,
                mode: TravelMode,
            ) -> Result<OptimizeOrderResult, AppError> {
                self.calls.fetch_add(1, SeqCst);
                *self.seen_round_trip.lock().unwrap() = Some((pts.to_vec(), rt, mode));
                Ok(self.opt_res.lock().unwrap().clone())
            }
        }

        let db = TestDb::new().await;
        let p = db.pool();
        let (tid, days) = setup_trip(p, "Kyoto", Some(("2026-10-12", "2026-10-14"))).await;
        let did = &days[1]; // 2026-10-13
        let spy = AnchorSpy {
            calls: AtomicUsize::new(0),
            seen_round_trip: Mutex::new(None),
            opt_res: Mutex::new(OptimizeOrderResult {
                ordered_indices: vec![0, 2, 1, 3],
                distance_m: 1200,
                duration_s: 480,
            }),
        };

        let mk_stay = |name: &str, ci: &str, co: &str, coords: Option<(f64, f64)>| {
            CreateAccommodationRequest {
                name: name.into(),
                lat: coords.map(|c| c.0),
                lng: coords.map(|c| c.1),
                check_in_date: ci.into(),
                check_out_date: co.into(),
                ..Default::default()
            }
        };
        let add_stay = |n, ci, co, c| {
            accommodation_service::create_accommodation(p, &tid, mk_stay(n, ci, co, c))
        };
        add_stay("Ungeo", "2026-10-12", "2026-10-14", None)
            .await
            .unwrap();
        let beta = add_stay("Beta", "2026-10-12", "2026-10-14", Some((35.01, 135.76)))
            .await
            .unwrap();
        add_stay("Alpha", "2026-10-13", "2026-10-14", Some((35.02, 135.77)))
            .await
            .unwrap();

        assert!(get_day_route(p, &spy, did, true)
            .await
            .unwrap()
            .legs
            .is_empty());
        let (p1, p2, p3) = (
            mk_place(p, &tid, "P1").await,
            mk_place(p, &tid, "P2").await,
            mk_place(p, &tid, "P3").await,
        );
        let s1 = add_stop(p, did, s_req(&p1, None)).await.unwrap();
        let r1 = get_day_route(p, &spy, did, true).await.unwrap();
        let r1_sum: Vec<_> = r1
            .legs
            .iter()
            .map(|l| (l.kind, &*l.from_stop_id, &*l.to_stop_id))
            .collect();
        assert_eq!(
            r1_sum,
            vec![
                (RouteLegKind::HotelStart, &*beta.id, &*s1.id),
                (RouteLegKind::HotelEnd, &*s1.id, &*beta.id)
            ]
        );

        let s2 = add_stop(p, did, s_req(&p2, None)).await.unwrap();
        assert!(
            optimize_day(p, &spy, did, true, true)
                .await
                .unwrap()
                .unchanged
        );
        let s3 = add_stop(p, did, s_req(&p3, None)).await.unwrap();
        assert!(
            optimize_day(p, &spy, did, false, false)
                .await
                .unwrap()
                .unchanged
        );
        assert!(spy.seen_round_trip.lock().unwrap().is_none());

        let opt = optimize_day(p, &spy, did, true, true).await.unwrap();
        let (seen_pts, seen_rt, _) = spy.seen_round_trip.lock().unwrap().clone().unwrap();
        assert!(seen_rt && seen_pts.len() == 4 && (seen_pts[0].lat - 35.01).abs() < 1e-6);
        assert_eq!(
            opt.current_stop_ids,
            vec![s1.id.clone(), s2.id.clone(), s3.id.clone()]
        );
        assert_eq!(
            opt.optimized_stop_ids,
            vec![s2.id.clone(), s1.id.clone(), s3.id.clone()]
        );
        assert!(opt.current_distance_meters == 2000 && opt.applied && !opt.unchanged);

        *spy.opt_res.lock().unwrap() = OptimizeOrderResult {
            ordered_indices: vec![1, 0, 2, 3],
            distance_m: 1000,
            duration_s: 400,
        };
        assert!(matches!(
            optimize_day(p, &spy, did, false, true).await,
            Err(AppError::BadGateway(_))
        ));
        db.close().await;
    }

    #[test]
    fn unit_select_hotel_anchor_and_route_plan() {
        let mk_stay = |id: &str, name: &str, ci: &str, coords: Option<(f64, f64)>| {
            let acc: Accommodation = serde_json::from_value(serde_json::json!({
                "id": id, "trip_id": "t1", "name": name,
                "lat": coords.map(|c| c.0), "lng": coords.map(|c| c.1),
                "check_in_date": ci, "check_out_date": "2026-10-20",
                "created_at": "t", "updated_at": "t"
            }))
            .unwrap();
            DayStayingAccommodation {
                accommodation: acc,
                is_check_in: false,
            }
        };
        assert_eq!(select_hotel_anchor(&[]).unwrap(), None);
        assert_eq!(
            select_hotel_anchor(&[mk_stay("a1", "NoCoords", "2026-10-12", None)]).unwrap(),
            None
        );
        // Unsorted input: picks earliest check_in_date, then name, then id (skipping ungeocoded).
        let stays = vec![
            mk_stay("h3", "Beta", "2026-10-12", Some((35.3, 135.3))),
            mk_stay("h2", "Alpha", "2026-10-12", Some((35.2, 135.2))),
            mk_stay("h1", "Alpha", "2026-10-12", Some((35.1, 135.1))),
            mk_stay("h0", "Ungeo", "2026-10-10", None),
        ];
        let picked = select_hotel_anchor(&stays).unwrap().unwrap();
        assert_eq!(picked.id, "h1");

        let mk_stop = |id: &str, lat: f64, mode: Option<TravelMode>| -> DayStop {
            serde_json::from_value(serde_json::json!({
                "id": id, "day_id": "d1", "place_id": id, "position": 0,
                "start_time": null, "duration_min": null, "travel_mode_to_next": mode, "notes": null,
                "place": {
                    "id": id, "trip_id": "t1", "name": id, "category": "activity",
                    "priority": "idea", "status": "shortlist", "lat": lat, "lng": 135.7,
                    "address": null, "neighborhood": null, "url": null, "estimated_duration_min": null,
                    "tags": [], "notes": null, "created_at": "t", "updated_at": "t"
                },
                "created_at": "t", "updated_at": "t"
            }))
            .unwrap()
        };
        let mut day = DayWithStops {
            id: "d1".into(),
            trip_id: "t1".into(),
            date: "2026-10-12".into(),
            day_number: 1,
            title: None,
            default_travel_mode: TravelMode::Drive,
            notes: None,
            stops: vec![],
            staying_accommodations: vec![],
            check_out_accommodations: vec![],
            transports: vec![],
            created_at: "t".into(),
            updated_at: "t".into(),
        };
        assert!(build_day_route_plan(&day, Some(&picked))
            .unwrap()
            .is_empty());

        day.stops = vec![
            mk_stop("s1", 35.01, Some(TravelMode::Bike)),
            mk_stop("s2", 35.02, Some(TravelMode::Transit)),
        ];
        let plan = build_day_route_plan(&day, Some(&picked)).unwrap();
        let summary: Vec<_> = plan
            .iter()
            .map(|l| (l.kind, &*l.from_id, &*l.to_id, l.mode))
            .collect();
        assert_eq!(
            summary,
            vec![
                (RouteLegKind::HotelStart, "h1", "s1", TravelMode::Drive),
                (RouteLegKind::Stop, "s1", "s2", TravelMode::Bike),
                (RouteLegKind::HotelEnd, "s2", "h1", TravelMode::Drive),
            ]
        );
    }
}
