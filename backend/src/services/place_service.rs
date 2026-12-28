use std::collections::HashMap;

use sqlx::{FromRow, QueryBuilder, Sqlite, SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::error::AppError;
use crate::models::place::{
    escape_like_pattern, CreatePlaceRequest, Place, PlaceCategory, PlaceFilter, PlacePriority,
    PlaceStatus, ScheduledDayRef, UpdatePlaceRequest, ValidatedPlaceFields,
};
use crate::services::now_iso_utc;

const PLACE_COLS: &str = "p.id, p.trip_id, p.name, p.category, p.priority, p.status, p.lat, p.lng, p.address, p.neighborhood, p.url, p.estimated_duration_min, p.tags, p.notes, p.created_at, p.updated_at";

#[derive(FromRow)]
struct PlaceRow {
    id: String,
    trip_id: String,
    name: String,
    category: String,
    priority: String,
    status: String,
    lat: f64,
    lng: f64,
    address: Option<String>,
    neighborhood: Option<String>,
    url: Option<String>,
    estimated_duration_min: Option<i64>,
    tags: String,
    notes: Option<String>,
    created_at: String,
    updated_at: String,
}

#[derive(FromRow)]
struct ScheduledDayRow {
    place_id: String,
    stop_id: String,
    day_id: String,
    date: String,
    day_number: i64,
}

fn into_place(row: PlaceRow, scheduled_days: Vec<ScheduledDayRef>) -> Result<Place, AppError> {
    let tags: Vec<String> = serde_json::from_str(&row.tags)
        .map_err(|e| AppError::internal(format!("corrupt places.tags: {e}")))?;
    Ok(Place {
        id: row.id,
        trip_id: row.trip_id,
        name: row.name,
        category: PlaceCategory::from_db_str(&row.category)?,
        priority: PlacePriority::from_db_str(&row.priority)?,
        status: PlaceStatus::from_db_str(&row.status)?,
        lat: row.lat,
        lng: row.lng,
        address: row.address,
        neighborhood: row.neighborhood,
        url: row.url,
        estimated_duration_min: row.estimated_duration_min,
        tags,
        notes: row.notes,
        scheduled_days,
        created_at: row.created_at,
        updated_at: row.updated_at,
    })
}

async fn ensure_trip_exists(conn: &mut SqliteConnection, trip_id: &str) -> Result<(), AppError> {
    if sqlx::query_scalar::<_, i64>("SELECT 1 FROM trips WHERE id = ?1")
        .bind(trip_id)
        .fetch_optional(conn)
        .await?
        .is_none()
    {
        return Err(AppError::not_found(format!("Trip {trip_id} not found")));
    }
    Ok(())
}

async fn fetch_place_row(conn: &mut SqliteConnection, id: &str) -> Result<PlaceRow, AppError> {
    let sql = format!("SELECT {PLACE_COLS} FROM places p WHERE p.id = ?1");
    sqlx::query_as::<_, PlaceRow>(&sql)
        .bind(id)
        .fetch_optional(conn)
        .await?
        .ok_or_else(|| AppError::not_found(format!("Place {id} not found")))
}

async fn fetch_scheduled_days_map(
    conn: &mut SqliteConnection,
    trip_id: &str,
    place_id: Option<&str>,
) -> Result<HashMap<String, Vec<ScheduledDayRef>>, AppError> {
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(
        "SELECT ds.place_id, ds.id AS stop_id, dn.id AS day_id, dn.date, dn.day_number \
         FROM day_stops ds \
         INNER JOIN (SELECT id, date, ROW_NUMBER() OVER (ORDER BY date ASC) AS day_number FROM days WHERE trip_id = ",
    );
    qb.push_bind(trip_id);
    qb.push(") dn ON dn.id = ds.day_id");
    if let Some(pid) = place_id {
        qb.push(" WHERE ds.place_id = ").push_bind(pid);
    }
    qb.push(" ORDER BY dn.date ASC, ds.position ASC, ds.id ASC");

    let mut map: HashMap<String, Vec<ScheduledDayRef>> = HashMap::new();
    for r in qb
        .build_query_as::<ScheduledDayRow>()
        .fetch_all(conn)
        .await?
    {
        map.entry(r.place_id).or_default().push(ScheduledDayRef {
            day_id: r.day_id,
            date: r.date,
            day_number: r.day_number,
            stop_id: r.stop_id,
        });
    }
    Ok(map)
}

async fn fetch_place(conn: &mut SqliteConnection, id: &str) -> Result<Place, AppError> {
    let row = fetch_place_row(conn, id).await?;
    let mut sched = fetch_scheduled_days_map(conn, &row.trip_id, Some(id)).await?;
    into_place(row, sched.remove(id).unwrap_or_default())
}

async fn write_place_row(
    conn: &mut SqliteConnection,
    sql: &str,
    id: &str,
    trip_id: Option<&str>,
    f: &ValidatedPlaceFields,
    now: &str,
) -> Result<(), AppError> {
    let tags_json =
        serde_json::to_string(&f.tags).map_err(|e| AppError::internal(e.to_string()))?;
    let mut q = sqlx::query(sql)
        .bind(id)
        .bind(&f.name)
        .bind(f.category.as_str())
        .bind(f.priority.as_str())
        .bind(f.status.as_str())
        .bind(f.lat)
        .bind(f.lng)
        .bind(&f.address)
        .bind(&f.neighborhood)
        .bind(&f.url)
        .bind(f.estimated_duration_min)
        .bind(tags_json)
        .bind(&f.notes)
        .bind(now);
    if let Some(tid) = trip_id {
        q = q.bind(tid);
    }
    q.execute(conn).await?;
    Ok(())
}

pub async fn list_places(
    pool: &SqlitePool,
    trip_id: &str,
    filter: PlaceFilter,
) -> Result<Vec<Place>, AppError> {
    let mut conn = pool.acquire().await?;
    ensure_trip_exists(&mut conn, trip_id).await?;

    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(format!(
        "SELECT {PLACE_COLS} FROM places p WHERE p.trip_id = "
    ));
    qb.push_bind(trip_id);
    if let Some(cat) = filter.category {
        qb.push(" AND p.category = ").push_bind(cat.as_str());
    }
    if let Some(prio) = filter.priority {
        qb.push(" AND p.priority = ").push_bind(prio.as_str());
    }
    if let Some(st) = filter.status {
        qb.push(" AND p.status = ").push_bind(st.as_str());
    }
    if let Some(unsched) = filter.unscheduled {
        let not = if unsched { "NOT " } else { "" };
        qb.push(format!(
            " AND {not}EXISTS (SELECT 1 FROM day_stops ds WHERE ds.place_id = p.id)"
        ));
    }
    if let Some(q) = filter.q.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let pat = format!("%{}%", escape_like_pattern(q));
        qb.push(" AND (");
        for (i, col) in ["p.name", "p.neighborhood", "p.address", "p.notes", "p.tags"]
            .into_iter()
            .enumerate()
        {
            if i > 0 {
                qb.push(" OR ");
            }
            qb.push(col)
                .push(" LIKE ")
                .push_bind(pat.clone())
                .push(" ESCAPE '\\'");
        }
        qb.push(")");
    }
    qb.push(" ORDER BY p.updated_at DESC, p.created_at DESC, p.id ASC");

    let rows = qb
        .build_query_as::<PlaceRow>()
        .fetch_all(&mut *conn)
        .await?;
    if rows.is_empty() {
        return Ok(Vec::new());
    }
    let mut sched_map = fetch_scheduled_days_map(&mut conn, trip_id, None).await?;
    rows.into_iter()
        .map(|row| {
            let sched = sched_map.remove(&row.id).unwrap_or_default();
            into_place(row, sched)
        })
        .collect()
}

pub async fn get_place(pool: &SqlitePool, id: &str) -> Result<Place, AppError> {
    let mut conn = pool.acquire().await?;
    fetch_place(&mut conn, id).await
}

pub async fn create_place(
    pool: &SqlitePool,
    trip_id: &str,
    req: CreatePlaceRequest,
) -> Result<Place, AppError> {
    let f = req.validate()?;
    let (id, now) = (Uuid::new_v4().to_string(), now_iso_utc());
    let mut tx = pool.begin().await?;
    ensure_trip_exists(&mut tx, trip_id).await?;
    let sql = "INSERT INTO places (id, name, category, priority, status, lat, lng, address, neighborhood, url, estimated_duration_min, tags, notes, created_at, updated_at, trip_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14, ?15)";
    write_place_row(&mut tx, sql, &id, Some(trip_id), &f, &now).await?;
    let place = into_place(fetch_place_row(&mut tx, &id).await?, Vec::new())?;
    tx.commit().await?;
    Ok(place)
}

pub async fn update_place(
    pool: &SqlitePool,
    id: &str,
    req: UpdatePlaceRequest,
) -> Result<Place, AppError> {
    let mut tx = pool.begin().await?;
    let cur = into_place(fetch_place_row(&mut tx, id).await?, Vec::new())?;
    let f = req.merge_and_validate(&cur)?;
    let now = now_iso_utc();
    let sql = "UPDATE places SET name = ?2, category = ?3, priority = ?4, status = ?5, lat = ?6, lng = ?7, address = ?8, neighborhood = ?9, url = ?10, estimated_duration_min = ?11, tags = ?12, notes = ?13, updated_at = ?14 WHERE id = ?1";
    write_place_row(&mut tx, sql, id, None, &f, &now).await?;
    let place = fetch_place(&mut tx, id).await?;
    tx.commit().await?;
    Ok(place)
}

pub async fn delete_place(pool: &SqlitePool, id: &str) -> Result<(), AppError> {
    if sqlx::query("DELETE FROM places WHERE id = ?1")
        .bind(id)
        .execute(pool)
        .await?
        .rows_affected()
        == 0
    {
        return Err(AppError::not_found(format!("Place {id} not found")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_support::TestDb;
    use crate::models::place::{PlaceCategory, PlacePriority, PlaceStatus, ScheduledDayRef};
    use crate::models::trip::CreateTripRequest;
    use crate::services::trip_service;

    fn req(name: &str, category: PlaceCategory) -> CreatePlaceRequest {
        CreatePlaceRequest {
            name: name.into(),
            category,
            priority: None,
            status: None,
            lat: 35.004,
            lng: 135.764,
            address: None,
            neighborhood: None,
            url: None,
            estimated_duration_min: None,
            tags: vec![],
            notes: None,
        }
    }

    async fn setup_trip(p: &SqlitePool) -> (String, Vec<String>) {
        let tr = CreateTripRequest {
            title: "Kyoto".into(),
            start_date: Some("2026-10-12".into()),
            end_date: Some("2026-10-14".into()),
            ..Default::default()
        };
        let trip = trip_service::create_trip(p, tr).await.unwrap();
        let q = "SELECT id FROM days WHERE trip_id = ?1 ORDER BY date ASC";
        let days = sqlx::query_scalar(q)
            .bind(&trip.id)
            .fetch_all(p)
            .await
            .unwrap();
        (trip.id, days)
    }

    async fn seed_stop(p: &SqlitePool, sid: &str, did: &str, pid: &str, pos: i64) {
        let sql = "INSERT INTO day_stops (id, day_id, place_id, position, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')";
        sqlx::query(sql)
            .bind(sid)
            .bind(did)
            .bind(pid)
            .bind(pos)
            .execute(p)
            .await
            .unwrap();
    }

    async fn add<F: FnOnce(&mut CreatePlaceRequest)>(
        p: &SqlitePool,
        tid: &str,
        name: &str,
        cat: PlaceCategory,
        edit: F,
    ) -> Place {
        let mut r = req(name, cat);
        edit(&mut r);
        create_place(p, tid, r).await.unwrap()
    }

    async fn list_f(p: &SqlitePool, tid: &str, f: PlaceFilter) -> Vec<Place> {
        list_places(p, tid, f).await.unwrap()
    }

    async fn list_q(p: &SqlitePool, tid: &str, q: &str) -> Vec<Place> {
        let f = PlaceFilter {
            q: Some(q.into()),
            ..Default::default()
        };
        list_f(p, tid, f).await
    }

    async fn list_u(p: &SqlitePool, tid: &str, u: bool) -> Vec<Place> {
        let f = PlaceFilter {
            unscheduled: Some(u),
            ..Default::default()
        };
        list_f(p, tid, f).await
    }

    async fn cnt(p: &SqlitePool, sql: &str, arg: Option<&str>) -> i64 {
        let q = sqlx::query_scalar::<_, i64>(sql);
        match arg {
            Some(v) => q.bind(v).fetch_one(p).await.unwrap(),
            None => q.fetch_one(p).await.unwrap(),
        }
    }

    fn is_nf<T: std::fmt::Debug>(r: Result<T, AppError>) -> bool {
        matches!(r, Err(AppError::NotFound(_)))
    }
    fn is_val<T: std::fmt::Debug>(r: Result<T, AppError>) -> bool {
        matches!(r, Err(AppError::Validation(_)))
    }

    #[tokio::test]
    async fn component_create_get_and_validation_errors() {
        let db = TestDb::new().await;
        let p = db.pool();
        assert!(is_nf(
            create_place(p, "no", req("S", PlaceCategory::Food)).await
        ));
        assert!(is_nf(get_place(p, "no").await));

        let (tid, _) = setup_trip(p).await;
        let mut bad_u = req("B", PlaceCategory::Food);
        bad_u.url = Some("ftp://bad.example".into());
        let mut bad_d = req("B", PlaceCategory::Food);
        bad_d.estimated_duration_min = Some(0);
        assert!(is_val(create_place(p, &tid, bad_u).await));
        assert!(is_val(create_place(p, &tid, bad_d).await));

        let c = add(
            p,
            &tid,
            "  Weekenders Coffee  ",
            PlaceCategory::Coffee,
            |r| {
                r.priority = Some(PlacePriority::MustDo);
                r.lat = 35.006;
                r.lng = 135.762;
                r.address = Some("  Tominokoji  ".into());
                r.neighborhood = Some("   ".into());
                r.url = Some("https://weekenderscoffee.com".into());
                r.estimated_duration_min = Some(30);
                r.tags = vec!["Cash-Only".into(), "cash-only".into(), "  morning ".into()];
                r.notes = Some("  Courtyard  ".into());
            },
        )
        .await;

        assert!(c.trip_id == tid && c.name == "Weekenders Coffee");
        assert!(c.category == PlaceCategory::Coffee && c.priority == PlacePriority::MustDo);
        assert!(c.status == PlaceStatus::Shortlist && c.neighborhood.is_none());
        assert!(c.address.as_deref() == Some("Tominokoji") && c.estimated_duration_min == Some(30));
        assert!(c.url.as_deref() == Some("https://weekenderscoffee.com"));
        assert!(c.tags == ["Cash-Only", "morning"] && c.notes.as_deref() == Some("Courtyard"));
        assert!(c.scheduled_days.is_empty());
        assert_eq!(get_place(p, &c.id).await.unwrap(), c);
        db.close().await;
    }

    #[tokio::test]
    async fn component_list_filters_and_scheduled_days_projection() {
        let db = TestDb::new().await;
        let p = db.pool();
        assert!(is_nf(list_places(p, "no", PlaceFilter::default()).await));

        let (tid, days) = setup_trip(p).await;
        assert!(list_f(p, &tid, PlaceFilter::default()).await.is_empty());

        let nishiki = add(p, &tid, "Nishiki Market", PlaceCategory::Food, |r| {
            r.priority = Some(PlacePriority::MustDo);
            r.neighborhood = Some("Nakagyo".into());
            r.tags = vec!["covered".into(), "100%_local".into()];
            r.notes = Some("Try matcha".into());
        })
        .await;
        let bar = add(p, &tid, "L'Escamoteur", PlaceCategory::Drinks, |r| {
            r.priority = Some(PlacePriority::Backup);
            r.status = Some(PlaceStatus::Visited);
            r.address = Some("Pontocho Alley".into());
        })
        .await;
        let shrine = add(p, &tid, "Fushimi Inari", PlaceCategory::Activity, |r| {
            r.priority = Some(PlacePriority::MustDo);
        })
        .await;

        seed_stop(p, "stop-d3", &days[2], &nishiki.id, 0).await;
        seed_stop(p, "stop-d1", &days[0], &nishiki.id, 1).await;

        let all = list_q(p, &tid, "   ").await;
        assert_eq!(all.len(), 3);

        let (other_tid, _) = setup_trip(p).await;
        add(p, &other_tid, "Other", PlaceCategory::Food, |_| {}).await;
        assert_eq!(list_f(p, &tid, PlaceFilter::default()).await.len(), 3);

        let sref = |did: &String, date: &str, day_number: i64, sid: &str| ScheduledDayRef {
            day_id: did.clone(),
            date: date.into(),
            day_number,
            stop_id: sid.into(),
        };
        let exp = vec![
            sref(&days[0], "2026-10-12", 1, "stop-d1"),
            sref(&days[2], "2026-10-14", 3, "stop-d3"),
        ];
        let listed = all.iter().find(|x| x.id == nishiki.id).unwrap();
        assert_eq!(listed.scheduled_days, exp);
        assert_eq!(get_place(p, &nishiki.id).await.unwrap().scheduled_days, exp);

        let u = list_u(p, &tid, true).await;
        assert!(u.len() == 2 && u.iter().all(|x| x.id != nishiki.id));
        let s = list_u(p, &tid, false).await;
        assert!(s.len() == 1 && s[0].id == nishiki.id);

        let combo_f = PlaceFilter {
            category: Some(PlaceCategory::Activity),
            priority: Some(PlacePriority::MustDo),
            status: Some(PlaceStatus::Shortlist),
            unscheduled: Some(true),
            q: Some("  fushimi ".into()),
        };
        let combo = list_f(p, &tid, combo_f).await;
        assert!(combo.len() == 1 && combo[0].id == shrine.id);

        assert_eq!(list_q(p, &tid, "pontocho").await[0].id, bar.id);
        for q_hit in ["nakagyo", "matcha", "100%_"] {
            let hits = list_q(p, &tid, q_hit).await;
            assert!(hits.len() == 1 && hits[0].id == nishiki.id, "q={q_hit}");
        }

        let del_sql = "DELETE FROM day_stops WHERE place_id = ?1";
        sqlx::query(del_sql)
            .bind(&nishiki.id)
            .execute(p)
            .await
            .unwrap();
        assert!(get_place(p, &nishiki.id)
            .await
            .unwrap()
            .scheduled_days
            .is_empty());
        assert_eq!(list_u(p, &tid, true).await.len(), 3);
        db.close().await;
    }

    #[tokio::test]
    async fn component_partial_patch_and_cascade_delete() {
        let db = TestDb::new().await;
        let p = db.pool();
        assert!(is_nf(
            update_place(p, "no", UpdatePlaceRequest::default()).await
        ));
        assert!(is_nf(delete_place(p, "no").await));

        let (tid, days) = setup_trip(p).await;
        let place = add(p, &tid, "Gion Ramen", PlaceCategory::Food, |r| {
            r.address = Some("123 Main".into());
            r.neighborhood = Some("Gion".into());
            r.url = Some("https://gion.example".into());
            r.estimated_duration_min = Some(60);
            r.tags = vec!["dinner".into()];
            r.notes = Some("Reserve".into());
        })
        .await;
        seed_stop(p, "stop-1", &days[1], &place.id, 0).await;

        let bad_lat = UpdatePlaceRequest {
            lat: Some(95.0),
            ..Default::default()
        };
        assert!(is_val(update_place(p, &place.id, bad_lat).await));

        let patch = UpdatePlaceRequest {
            status: Some(PlaceStatus::Visited),
            lat: Some(35.003),
            url: Some(None),
            estimated_duration_min: Some(None),
            notes: Some(None),
            tags: Some(vec!["Ramen".into(), "ramen".into(), "late".into()]),
            ..Default::default()
        };
        let pt = update_place(p, &place.id, patch).await.unwrap();
        assert!(pt.name == "Gion Ramen" && pt.status == PlaceStatus::Visited);
        assert!(
            pt.lat == 35.003 && pt.lng == place.lng && pt.address.as_deref() == Some("123 Main")
        );
        assert!(pt.url.is_none() && pt.estimated_duration_min.is_none() && pt.notes.is_none());
        assert!(pt.tags == ["Ramen", "late"] && pt.scheduled_days.len() == 1);
        assert_eq!(pt.scheduled_days[0].day_number, 2);

        delete_place(p, &place.id).await.unwrap();
        assert!(is_nf(get_place(p, &place.id).await));
        assert_eq!(cnt(p, "SELECT COUNT(*) FROM day_stops", None).await, 0);
        assert_eq!(
            cnt(
                p,
                "SELECT COUNT(*) FROM days WHERE trip_id = ?1",
                Some(&tid)
            )
            .await,
            3
        );

        let p2 = add(p, &tid, "Temp", PlaceCategory::Other, |_| {}).await;
        let bad_tags = "UPDATE places SET tags = '{bad-json' WHERE id = ?1";
        sqlx::query(bad_tags).bind(&p2.id).execute(p).await.unwrap();
        assert!(matches!(
            get_place(p, &p2.id).await,
            Err(AppError::Internal(_))
        ));

        trip_service::delete_trip(p, &tid).await.unwrap();
        assert!(is_nf(get_place(p, &p2.id).await));
        db.close().await;
    }
}
