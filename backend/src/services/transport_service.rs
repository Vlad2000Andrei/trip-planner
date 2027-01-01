use sqlx::{SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::error::AppError;
use crate::models::transport::{CreateTransportRequest, Transport, UpdateTransportRequest};
use crate::services::{now_iso_utc, place_service::ensure_trip_exists};

const COLS: &str = "id, trip_id, mode, title, carrier, reference_number, booking_ref, \
    departure_location, departure_lat, departure_lng, arrival_location, arrival_lat, arrival_lng, \
    departure_date, departure_time, arrival_date, arrival_time, notes, created_at, updated_at";

async fn fetch_one(conn: &mut SqliteConnection, id: &str) -> Result<Transport, AppError> {
    let sql = format!("SELECT {COLS} FROM transports WHERE id = ?1");
    sqlx::query_as::<_, Transport>(&sql)
        .bind(id)
        .fetch_optional(conn)
        .await?
        .ok_or_else(|| AppError::not_found(format!("Transport {id} not found")))
}

async fn write_row(
    conn: &mut SqliteConnection,
    sql: &str,
    id: &str,
    tid: Option<&str>,
    f: &CreateTransportRequest,
    now: &str,
) -> Result<(), AppError> {
    let mut q = sqlx::query(sql)
        .bind(id)
        .bind(f.mode.as_str())
        .bind(&f.title)
        .bind(&f.carrier)
        .bind(&f.reference_number)
        .bind(&f.booking_ref)
        .bind(&f.departure_location)
        .bind(f.departure_lat)
        .bind(f.departure_lng)
        .bind(&f.arrival_location)
        .bind(f.arrival_lat)
        .bind(f.arrival_lng)
        .bind(&f.departure_date)
        .bind(&f.departure_time)
        .bind(&f.arrival_date)
        .bind(&f.arrival_time)
        .bind(&f.notes)
        .bind(now);
    if let Some(t) = tid {
        q = q.bind(t);
    }
    q.execute(conn).await?;
    Ok(())
}

pub(crate) async fn fetch_trip_transports(
    conn: &mut SqliteConnection,
    tid: &str,
) -> Result<Vec<Transport>, AppError> {
    let sql = format!("SELECT {COLS} FROM transports WHERE trip_id = ?1 ORDER BY departure_date ASC, departure_time ASC, title ASC, id ASC");
    Ok(sqlx::query_as::<_, Transport>(&sql)
        .bind(tid)
        .fetch_all(conn)
        .await?)
}

pub async fn list_transports(pool: &SqlitePool, tid: &str) -> Result<Vec<Transport>, AppError> {
    let mut conn = pool.acquire().await?;
    ensure_trip_exists(&mut conn, tid).await?;
    fetch_trip_transports(&mut conn, tid).await
}

pub async fn create_transport(
    pool: &SqlitePool,
    tid: &str,
    req: CreateTransportRequest,
) -> Result<Transport, AppError> {
    let f = req.validate()?;
    let (id, now) = (Uuid::new_v4().to_string(), now_iso_utc());
    let mut tx = pool.begin().await?;
    ensure_trip_exists(&mut tx, tid).await?;
    let sql = "INSERT INTO transports (id, mode, title, carrier, reference_number, booking_ref, departure_location, departure_lat, departure_lng, arrival_location, arrival_lat, arrival_lng, departure_date, departure_time, arrival_date, arrival_time, notes, created_at, updated_at, trip_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?18, ?19)";
    write_row(&mut tx, sql, &id, Some(tid), &f, &now).await?;
    let created = fetch_one(&mut tx, &id).await?;
    tx.commit().await?;
    Ok(created)
}

pub async fn update_transport(
    pool: &SqlitePool,
    id: &str,
    req: UpdateTransportRequest,
) -> Result<Transport, AppError> {
    let mut tx = pool.begin().await?;
    let cur = fetch_one(&mut tx, id).await?;
    let f = req.merge_and_validate(&cur)?;
    let sql = "UPDATE transports SET mode = ?2, title = ?3, carrier = ?4, reference_number = ?5, booking_ref = ?6, departure_location = ?7, departure_lat = ?8, departure_lng = ?9, arrival_location = ?10, arrival_lat = ?11, arrival_lng = ?12, departure_date = ?13, departure_time = ?14, arrival_date = ?15, arrival_time = ?16, notes = ?17, updated_at = ?18 WHERE id = ?1";
    write_row(&mut tx, sql, id, None, &f, &now_iso_utc()).await?;
    let updated = fetch_one(&mut tx, id).await?;
    tx.commit().await?;
    Ok(updated)
}

pub async fn delete_transport(pool: &SqlitePool, id: &str) -> Result<(), AppError> {
    if sqlx::query("DELETE FROM transports WHERE id = ?1")
        .bind(id)
        .execute(pool)
        .await?
        .rows_affected()
        == 0
    {
        return Err(AppError::not_found(format!("Transport {id} not found")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_support::TestDb;
    use crate::models::transport::{TransportDayRole, TransportMode};
    use crate::models::trip::CreateTripRequest;
    use crate::services::{day_service, trip_service};

    fn nf<T>(r: Result<T, AppError>) -> bool {
        matches!(r, Err(AppError::NotFound(_)))
    }
    fn req(mode: &str, title: &str, dep_d: &str, dep_t: Option<&str>) -> CreateTransportRequest {
        let dt = dep_t.map_or("null".into(), |s| format!("\"{s}\""));
        serde_json::from_str(&format!(r#"{{"mode":"{mode}","title":"{title}","departure_date":"{dep_d}","departure_time":{dt}}}"#)).unwrap()
    }

    #[tokio::test]
    async fn component_transports_crud_ordering_patch_and_cascade() {
        let db = TestDb::new().await;
        let p = db.pool();
        assert!(nf(list_transports(p, "no").await) && nf(delete_transport(p, "no").await));
        assert!(
            nf(create_transport(p, "no", req("flight", "F", "2026-10-12", None)).await)
                && nf(update_transport(p, "no", UpdateTransportRequest::default()).await)
        );

        let trip = trip_service::create_trip(
            p,
            serde_json::from_str::<CreateTripRequest>(
                r#"{"title":"Kyoto","start_date":"2026-10-12","end_date":"2026-10-15"}"#,
            )
            .unwrap(),
        )
        .await
        .unwrap();
        assert!(list_transports(p, &trip.id).await.unwrap().is_empty());

        let j2 = r#"{"mode":"train","title":"  Nozomi 23  ","carrier":"  JR  ","reference_number":"  N23  ","booking_ref":"  PNR-1  ","departure_location":"  Tokyo  ","departure_lat":35.68,"departure_lng":139.76,"arrival_location":"  Kyoto  ","arrival_lat":34.98,"arrival_lng":135.75,"departure_date":"2026-10-14","departure_time":"10:30","arrival_date":"2026-10-14","arrival_time":"12:45","notes":"  Window  "}"#;
        let t2 = create_transport(p, &trip.id, serde_json::from_str(j2).unwrap())
            .await
            .unwrap();
        assert_eq!(
            (t2.mode, &*t2.title, t2.booking_ref.as_deref()),
            (TransportMode::Train, "Nozomi 23", Some("PNR-1"))
        );
        let t1 = create_transport(
            p,
            &trip.id,
            req("flight", "NH201", "2026-10-12", Some("08:00")),
        )
        .await
        .unwrap();
        let t0 = create_transport(p, &trip.id, req("taxi", "Airport Limo", "2026-10-12", None))
            .await
            .unwrap();
        let titles: Vec<_> = list_transports(p, &trip.id)
            .await
            .unwrap()
            .into_iter()
            .map(|t| t.title)
            .collect();
        assert_eq!(titles, ["Airport Limo", "NH201", "Nozomi 23"]);

        for (tid, bad) in [
            (&t2.id, r#"{"arrival_date":"2026-10-13"}"#),
            (&t2.id, r#"{"arrival_time":"09:00"}"#),
            (&t2.id, r#"{"departure_lat":null}"#),
            (&t1.id, r#"{"departure_lat":35.0}"#),
        ] {
            assert!(matches!(
                update_transport(p, tid, serde_json::from_str(bad).unwrap()).await,
                Err(AppError::Validation(_))
            ));
        }
        let patched = update_transport(p, &t2.id, serde_json::from_str(r#"{"departure_lat":null,"departure_lng":null,"booking_ref":null,"notes":" Updated "}"#).unwrap()).await.unwrap();
        assert!(
            patched.departure_lat.is_none()
                && patched.departure_lng.is_none()
                && patched.booking_ref.is_none()
                && patched.notes.as_deref() == Some("Updated")
        );

        delete_transport(p, &t0.id).await.unwrap();
        let days = day_service::list_days(p, &trip.id).await.unwrap();
        assert_eq!(
            (
                days.len(),
                &*days[0].transports[0].transport.id,
                days[0].transports[0].day_role,
                &*days[2].transports[0].transport.id,
                days[2].transports[0].day_role
            ),
            (
                4,
                &*t1.id,
                TransportDayRole::Departure,
                &*t2.id,
                TransportDayRole::SameDay
            )
        );

        trip_service::delete_trip(p, &trip.id).await.unwrap();
        assert!(nf(list_transports(p, &trip.id).await));
        db.close().await;
    }
}
