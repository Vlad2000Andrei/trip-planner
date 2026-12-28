use std::collections::HashMap;

use chrono::{NaiveDate, SecondsFormat, Utc};
use sqlx::{FromRow, SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::error::AppError;
use crate::models::trip::{
    derive_trip_status, plan_day_sync, validate_trip_fields, CreateTripRequest, ExistingDay,
    TripSummary, UpdateTripRequest, ValidatedTripFields,
};

const TRIP_SUMMARY_SELECT: &str = "
SELECT t.id, t.title, t.description, t.start_date, t.end_date,
    t.center_lat, t.center_lng, t.default_zoom, t.created_at, t.updated_at,
    COALESCE(d.cnt, 0) AS day_count, COALESCE(p.cnt, 0) AS place_count,
    COALESCE(a.cnt, 0) AS accommodation_count, COALESCE(tr.cnt, 0) AS transport_count
FROM trips t
LEFT JOIN (SELECT trip_id, COUNT(*) AS cnt FROM days GROUP BY trip_id) d ON d.trip_id = t.id
LEFT JOIN (SELECT trip_id, COUNT(*) AS cnt FROM places GROUP BY trip_id) p ON p.trip_id = t.id
LEFT JOIN (SELECT trip_id, COUNT(*) AS cnt FROM accommodations GROUP BY trip_id) a ON a.trip_id = t.id
LEFT JOIN (SELECT trip_id, COUNT(*) AS cnt FROM transports GROUP BY trip_id) tr ON tr.trip_id = t.id";

#[derive(FromRow)]
struct TripSummaryRow {
    id: String,
    title: String,
    description: Option<String>,
    start_date: Option<String>,
    end_date: Option<String>,
    center_lat: Option<f64>,
    center_lng: Option<f64>,
    default_zoom: f64,
    created_at: String,
    updated_at: String,
    day_count: i64,
    place_count: i64,
    accommodation_count: i64,
    transport_count: i64,
}

fn now_iso_utc() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn parse_db_date(raw: Option<&str>, col: &str) -> Result<Option<NaiveDate>, AppError> {
    raw.map(|s| {
        NaiveDate::parse_from_str(s, "%Y-%m-%d")
            .map_err(|e| AppError::internal(format!("corrupt {col} {s:?}: {e}")))
    })
    .transpose()
}

fn to_summary(r: TripSummaryRow, today: NaiveDate) -> Result<TripSummary, AppError> {
    let ps = parse_db_date(r.start_date.as_deref(), "trips.start_date")?;
    let pe = parse_db_date(r.end_date.as_deref(), "trips.end_date")?;
    Ok(TripSummary {
        id: r.id,
        title: r.title,
        description: r.description,
        start_date: r.start_date,
        end_date: r.end_date,
        center_lat: r.center_lat,
        center_lng: r.center_lng,
        default_zoom: r.default_zoom,
        status: derive_trip_status(ps, pe, today),
        day_count: r.day_count,
        place_count: r.place_count,
        accommodation_count: r.accommodation_count,
        transport_count: r.transport_count,
        created_at: r.created_at,
        updated_at: r.updated_at,
    })
}

async fn fetch_summary(
    conn: &mut SqliteConnection,
    id: &str,
    today: NaiveDate,
) -> Result<TripSummary, AppError> {
    let sql = format!("{TRIP_SUMMARY_SELECT} WHERE t.id = ?1");
    let row = sqlx::query_as::<_, TripSummaryRow>(&sql)
        .bind(id)
        .fetch_optional(conn)
        .await?;
    to_summary(
        row.ok_or_else(|| AppError::not_found(format!("Trip {id} not found")))?,
        today,
    )
}

async fn write_trip_row(
    conn: &mut SqliteConnection,
    sql: &str,
    id: &str,
    f: &ValidatedTripFields,
    now: &str,
) -> Result<(), AppError> {
    let (s_str, e_str) = f.date_range.map_or((None, None), |(s, e)| {
        (
            Some(s.format("%Y-%m-%d").to_string()),
            Some(e.format("%Y-%m-%d").to_string()),
        )
    });
    let (lat, lng) = f.center.unzip();
    sqlx::query(sql)
        .bind(id)
        .bind(&f.title)
        .bind(&f.description)
        .bind(&s_str)
        .bind(&e_str)
        .bind(lat)
        .bind(lng)
        .bind(f.default_zoom)
        .bind(now)
        .execute(conn)
        .await?;
    Ok(())
}

async fn insert_days(
    conn: &mut SqliteConnection,
    trip_id: &str,
    dates: &[NaiveDate],
    now: &str,
) -> Result<(), AppError> {
    let sql = "INSERT INTO days (id, trip_id, date, default_travel_mode, created_at, updated_at) VALUES (?1, ?2, ?3, 'walk', ?4, ?4)";
    for date in dates {
        let (day_id, date_str) = (
            Uuid::new_v4().to_string(),
            date.format("%Y-%m-%d").to_string(),
        );
        sqlx::query(sql)
            .bind(day_id)
            .bind(trip_id)
            .bind(date_str)
            .bind(now)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

async fn sync_days(
    conn: &mut SqliteConnection,
    trip_id: &str,
    new_range: Option<(NaiveDate, NaiveDate)>,
    force: bool,
    now: &str,
) -> Result<(), AppError> {
    let day_rows: Vec<(String, String)> =
        sqlx::query_as("SELECT id, date FROM days WHERE trip_id = ?1 ORDER BY date ASC")
            .bind(trip_id)
            .fetch_all(&mut *conn)
            .await?;
    let mut existing = Vec::with_capacity(day_rows.len());
    for (id, date_str) in day_rows {
        let date = parse_db_date(Some(&date_str), "days.date")?
            .ok_or_else(|| AppError::internal("missing days.date"))?;
        existing.push(ExistingDay { id, date });
    }
    let stop_sql = "SELECT ds.day_id, COUNT(*) FROM day_stops ds INNER JOIN days d ON d.id = ds.day_id WHERE d.trip_id = ?1 GROUP BY ds.day_id";
    let stop_counts: HashMap<String, i64> = sqlx::query_as::<_, (String, i64)>(stop_sql)
        .bind(trip_id)
        .fetch_all(&mut *conn)
        .await?
        .into_iter()
        .collect();

    let plan = plan_day_sync(&existing, &stop_counts, new_range);
    if !plan.conflicting_days.is_empty() && !force {
        return Err(AppError::conflict_with_details(
            "DAY_HAS_STOPS",
            "Date change would drop days that still have scheduled stops",
            serde_json::json!({ "affected_days": plan.conflicting_days }),
        ));
    }
    let mut del_ids: Vec<String> = plan.to_delete_empty.into_iter().map(|d| d.id).collect();
    if force {
        del_ids.extend(plan.conflicting_days.into_iter().map(|c| c.day_id));
    }
    for day_id in del_ids {
        sqlx::query("DELETE FROM days WHERE id = ?1")
            .bind(day_id)
            .execute(&mut *conn)
            .await?;
    }
    insert_days(conn, trip_id, &plan.to_create, now).await
}

pub async fn list_trips(pool: &SqlitePool) -> Result<Vec<TripSummary>, AppError> {
    list_trips_as_of(pool, Utc::now().date_naive()).await
}

pub async fn list_trips_as_of(
    pool: &SqlitePool,
    today: NaiveDate,
) -> Result<Vec<TripSummary>, AppError> {
    let sql =
        format!("{TRIP_SUMMARY_SELECT} ORDER BY t.updated_at DESC, t.created_at DESC, t.id ASC");
    sqlx::query_as::<_, TripSummaryRow>(&sql)
        .fetch_all(pool)
        .await?
        .into_iter()
        .map(|r| to_summary(r, today))
        .collect()
}

pub async fn get_trip(pool: &SqlitePool, id: &str) -> Result<TripSummary, AppError> {
    get_trip_as_of(pool, id, Utc::now().date_naive()).await
}

pub async fn get_trip_as_of(
    pool: &SqlitePool,
    id: &str,
    today: NaiveDate,
) -> Result<TripSummary, AppError> {
    let mut conn = pool.acquire().await?;
    fetch_summary(&mut conn, id, today).await
}

pub async fn create_trip(
    pool: &SqlitePool,
    req: CreateTripRequest,
) -> Result<TripSummary, AppError> {
    let f = validate_trip_fields(
        &req.title,
        req.description,
        req.start_date.as_deref(),
        req.end_date.as_deref(),
        req.center_lat,
        req.center_lng,
        req.default_zoom,
    )?;
    let (id, now) = (Uuid::new_v4().to_string(), now_iso_utc());
    let mut tx = pool.begin().await?;
    let sql = "INSERT INTO trips (id, title, description, start_date, end_date, center_lat, center_lng, default_zoom, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)";
    write_trip_row(&mut tx, sql, &id, &f, &now).await?;
    if let Some(range) = f.date_range {
        insert_days(
            &mut tx,
            &id,
            &plan_day_sync(&[], &HashMap::new(), Some(range)).to_create,
            &now,
        )
        .await?;
    }
    let summary = fetch_summary(&mut tx, &id, Utc::now().date_naive()).await?;
    tx.commit().await?;
    Ok(summary)
}

pub async fn update_trip(
    pool: &SqlitePool,
    id: &str,
    req: UpdateTripRequest,
    force: bool,
) -> Result<TripSummary, AppError> {
    let today = Utc::now().date_naive();
    let mut tx = pool.begin().await?;
    let cur = fetch_summary(&mut tx, id, today).await?;
    let cur_range = match (
        parse_db_date(cur.start_date.as_deref(), "trips.start_date")?,
        parse_db_date(cur.end_date.as_deref(), "trips.end_date")?,
    ) {
        (Some(s), Some(e)) => Some((s, e)),
        _ => None,
    };

    let (start_s, end_s) = (
        req.start_date.unwrap_or(cur.start_date),
        req.end_date.unwrap_or(cur.end_date),
    );
    let f = validate_trip_fields(
        req.title.as_deref().unwrap_or(&cur.title),
        req.description.unwrap_or(cur.description),
        start_s.as_deref(),
        end_s.as_deref(),
        req.center_lat.unwrap_or(cur.center_lat),
        req.center_lng.unwrap_or(cur.center_lng),
        req.default_zoom.or(Some(cur.default_zoom)),
    )?;

    let now = now_iso_utc();
    if f.date_range != cur_range {
        sync_days(&mut tx, id, f.date_range, force, &now).await?;
    }
    let sql = "UPDATE trips SET title = ?2, description = ?3, start_date = ?4, end_date = ?5, center_lat = ?6, center_lng = ?7, default_zoom = ?8, updated_at = ?9 WHERE id = ?1";
    write_trip_row(&mut tx, sql, id, &f, &now).await?;
    let summary = fetch_summary(&mut tx, id, today).await?;
    tx.commit().await?;
    Ok(summary)
}

pub async fn delete_trip(pool: &SqlitePool, id: &str) -> Result<(), AppError> {
    if sqlx::query("DELETE FROM trips WHERE id = ?1")
        .bind(id)
        .execute(pool)
        .await?
        .rows_affected()
        == 0
    {
        return Err(AppError::not_found(format!("Trip {id} not found")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_support::TestDb;
    use crate::models::trip::{ConflictingDay, TripStatus};

    const TS: &str = "2026-01-01T00:00:00Z";
    fn d(s: &str) -> NaiveDate {
        NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
    }
    fn req(t: &str, s: Option<&str>, e: Option<&str>) -> CreateTripRequest {
        CreateTripRequest {
            title: t.into(),
            start_date: s.map(str::to_owned),
            end_date: e.map(str::to_owned),
            ..Default::default()
        }
    }
    async fn set_dates(
        p: &SqlitePool,
        id: &str,
        dates: Option<(&str, &str)>,
        force: bool,
    ) -> Result<TripSummary, AppError> {
        let (start_date, end_date) = match dates {
            Some((s, e)) => (Some(Some(s.to_owned())), Some(Some(e.to_owned()))),
            None => (Some(None), Some(None)),
        };
        let req = UpdateTripRequest {
            start_date,
            end_date,
            ..Default::default()
        };
        update_trip(p, id, req, force).await
    }
    async fn exec(p: &SqlitePool, sql: &str, a: &str, b: &str) {
        sqlx::query(sql)
            .bind(a)
            .bind(b)
            .bind(TS)
            .execute(p)
            .await
            .unwrap();
    }
    async fn seed_place(p: &SqlitePool, id: &str, tid: &str) {
        let sql = "INSERT INTO places (id, trip_id, name, category, lat, lng, created_at, updated_at) VALUES (?1, ?2, 'S', 'food', 35.0, 135.0, ?3, ?3)";
        exec(p, sql, id, tid).await;
    }
    async fn seed_stop(p: &SqlitePool, id: &str, did: &str, pid: &str) {
        let sql = format!("INSERT INTO day_stops (id, day_id, place_id, position, created_at, updated_at) VALUES ('{id}', ?1, ?2, 0, ?3, ?3)");
        exec(p, &sql, did, pid).await;
    }
    async fn seed_stay_and_tr(p: &SqlitePool, tid: &str) {
        let acc = "INSERT INTO accommodations (id, trip_id, name, check_in_date, check_out_date, created_at, updated_at) VALUES (?1, ?2, 'H', '2026-06-10', '2026-06-12', ?3, ?3)";
        let tr = "INSERT INTO transports (id, trip_id, mode, title, departure_date, created_at, updated_at) VALUES (?1, ?2, 'flight', 'NRT', '2026-06-10', ?3, ?3)";
        exec(p, acc, "a1", tid).await;
        exec(p, tr, "tr1", tid).await;
    }
    async fn days_of(
        p: &SqlitePool,
        tid: &str,
    ) -> Vec<(String, String, Option<String>, Option<String>, String)> {
        let sql = "SELECT id, date, title, notes, default_travel_mode FROM days WHERE trip_id = ?1 ORDER BY date ASC";
        sqlx::query_as(sql).bind(tid).fetch_all(p).await.unwrap()
    }
    async fn count(p: &SqlitePool, t: &str) -> i64 {
        sqlx::query_scalar(&format!("SELECT COUNT(*) FROM {t}"))
            .fetch_one(p)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn create_list_and_get_trips_with_counts_and_statuses() {
        let db = TestDb::new().await;
        let p = db.pool();
        let bad = create_trip(p, req("  ", Some("2026-06-01"), Some("2026-06-02"))).await;
        assert!(matches!(bad, Err(AppError::Validation(_))));
        assert_eq!(count(p, "trips").await, 0);
        assert!(matches!(
            get_trip(p, "missing").await,
            Err(AppError::NotFound(_))
        ));

        let d_req = CreateTripRequest {
            title: "  Sicily  ".into(),
            description: Some("  ".into()),
            ..Default::default()
        };
        let draft = create_trip(p, d_req).await.unwrap();
        assert_eq!(draft.title, "Sicily");
        assert!(draft.description.is_none() && draft.status == TripStatus::Draft);
        assert!(draft.day_count == 0 && draft.default_zoom == 12.0);

        let up = create_trip(p, req("Tokyo", Some("2026-06-10"), Some("2026-06-12")))
            .await
            .unwrap();
        let past = create_trip(p, req("Rome", Some("2026-05-01"), Some("2026-05-02")))
            .await
            .unwrap();
        let dates: Vec<String> = days_of(p, &up.id).await.into_iter().map(|r| r.1).collect();
        assert_eq!(dates, ["2026-06-10", "2026-06-11", "2026-06-12"]);

        seed_place(p, "p1", &up.id).await;
        seed_place(p, "p2", &up.id).await;
        seed_stay_and_tr(p, &up.id).await;

        let f = get_trip_as_of(p, &up.id, d("2026-06-12")).await.unwrap();
        assert!(f.status == TripStatus::Upcoming && f.day_count == 3 && f.place_count == 2);
        assert!(f.accommodation_count == 1 && f.transport_count == 1);
        let all = list_trips_as_of(p, d("2026-06-12")).await.unwrap();
        assert_eq!(all.len(), 3);
        assert!(all[0].id == past.id && all[0].status == TripStatus::Past);
        assert!(all[1].id == up.id && all[2].id == draft.id);
        db.close().await;
    }

    #[tokio::test]
    async fn update_trip_syncs_days_rolls_back_409_and_forces_without_deleting_places() {
        let db = TestDb::new().await;
        let p = db.pool();
        let c_req = CreateTripRequest {
            center_lat: Some(34.69),
            center_lng: Some(135.50),
            ..req("Osaka", Some("2026-07-01"), Some("2026-07-03"))
        };
        let trip = create_trip(p, c_req).await.unwrap();
        let days = days_of(p, &trip.id).await;
        let (d1, d2, d3) = (days[0].0.clone(), days[1].0.clone(), days[2].0.clone());

        sqlx::query("UPDATE days SET title = 'Food', notes = 'Cash', default_travel_mode = 'transit' WHERE id = ?1").bind(&d2).execute(p).await.unwrap();
        seed_place(p, "p1", &trip.id).await;
        seed_place(p, "p2", &trip.id).await;
        seed_stop(p, "s1", &d2, "p1").await;
        seed_stop(p, "s2", &d3, "p2").await;

        let ren_req = UpdateTripRequest {
            title: Some("Osaka & Nara".into()),
            center_lat: Some(None),
            center_lng: Some(None),
            ..Default::default()
        };
        let ren = update_trip(p, &trip.id, ren_req, false).await.unwrap();
        assert!(
            ren.title == "Osaka & Nara"
                && ren.center_lat.is_none()
                && ren.center_lng.is_none()
                && ren.day_count == 3
        );
        let bad_p = UpdateTripRequest {
            start_date: Some(Some("2026-07-10".into())),
            ..Default::default()
        };
        assert!(matches!(
            update_trip(p, &trip.id, bad_p, false).await,
            Err(AppError::Validation(_))
        ));

        assert_eq!(
            set_dates(p, &trip.id, Some(("2026-07-01", "2026-07-04")), false)
                .await
                .unwrap()
                .day_count,
            4
        );
        let ext = days_of(p, &trip.id).await;
        assert!(ext[0].0 == d1 && ext[1].0 == d2);
        assert!(
            ext[1].2.as_deref() == Some("Food")
                && ext[1].3.as_deref() == Some("Cash")
                && ext[1].4 == "transit"
        );
        assert_eq!(
            set_dates(p, &trip.id, Some(("2026-07-01", "2026-07-03")), false)
                .await
                .unwrap()
                .day_count,
            3
        );

        let err = set_dates(p, &trip.id, Some(("2026-07-02", "2026-07-02")), false)
            .await
            .unwrap_err();
        let AppError::Conflict {
            code,
            details: Some(det),
            ..
        } = err
        else {
            panic!("expected 409")
        };
        assert_eq!(code, "DAY_HAS_STOPS");
        let aff: Vec<ConflictingDay> =
            serde_json::from_value(det["affected_days"].clone()).unwrap();
        assert_eq!(aff.len(), 1);
        assert!(aff[0].day_id == d3 && aff[0].date == "2026-07-03" && aff[0].stop_count == 1);

        let same = get_trip(p, &trip.id).await.unwrap();
        assert!(
            same.start_date.as_deref() == Some("2026-07-01")
                && same.end_date.as_deref() == Some("2026-07-03")
        );
        assert!(count(p, "days").await == 3 && count(p, "day_stops").await == 2);

        let forced = set_dates(p, &trip.id, Some(("2026-07-02", "2026-07-02")), true)
            .await
            .unwrap();
        assert!(
            forced.day_count == 1
                && forced.place_count == 2
                && days_of(p, &trip.id).await[0].0 == d2
        );
        assert!(count(p, "day_stops").await == 1 && count(p, "places").await == 2);

        assert!(matches!(
            set_dates(p, &trip.id, None, false).await,
            Err(AppError::Conflict { .. })
        ));
        let clr = set_dates(p, &trip.id, None, true).await.unwrap();
        assert!(
            clr.status == TripStatus::Draft && clr.day_count == 0 && count(p, "places").await == 2
        );
        db.close().await;
    }

    #[tokio::test]
    async fn delete_trip_cascades_children_and_returns_404_when_missing() {
        let db = TestDb::new().await;
        let p = db.pool();
        assert!(matches!(
            delete_trip(p, "missing").await,
            Err(AppError::NotFound(_))
        ));

        let trip = create_trip(p, req("Cascade", Some("2026-08-01"), Some("2026-08-02")))
            .await
            .unwrap();
        let did = days_of(p, &trip.id).await[0].0.clone();
        seed_place(p, "p1", &trip.id).await;
        seed_stop(p, "s1", &did, "p1").await;
        seed_stay_and_tr(p, &trip.id).await;

        delete_trip(p, &trip.id).await.unwrap();
        let tables = [
            "trips",
            "days",
            "day_stops",
            "places",
            "accommodations",
            "transports",
        ];
        for tbl in tables {
            assert_eq!(count(p, tbl).await, 0, "expected {tbl} empty");
        }
        db.close().await;
    }
}
