use sqlx::{SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::error::AppError;
use crate::models::accommodation::{
    Accommodation, CreateAccommodationRequest, UpdateAccommodationRequest,
};
use crate::services::{now_iso_utc, place_service::ensure_trip_exists};

const COLS: &str = "id, trip_id, name, address, lat, lng, check_in_date, check_in_time, \
    check_out_date, check_out_time, booking_ref, url, notes, created_at, updated_at";

async fn fetch_one(conn: &mut SqliteConnection, id: &str) -> Result<Accommodation, AppError> {
    let sql = format!("SELECT {COLS} FROM accommodations WHERE id = ?1");
    sqlx::query_as::<_, Accommodation>(&sql)
        .bind(id)
        .fetch_optional(conn)
        .await?
        .ok_or_else(|| AppError::not_found(format!("Accommodation {id} not found")))
}

async fn write_row(
    conn: &mut SqliteConnection,
    sql: &str,
    id: &str,
    tid: Option<&str>,
    f: &CreateAccommodationRequest,
    now: &str,
) -> Result<(), AppError> {
    let mut q = sqlx::query(sql)
        .bind(id)
        .bind(&f.name)
        .bind(&f.address)
        .bind(f.lat)
        .bind(f.lng)
        .bind(&f.check_in_date)
        .bind(&f.check_in_time)
        .bind(&f.check_out_date)
        .bind(&f.check_out_time)
        .bind(&f.booking_ref)
        .bind(&f.url)
        .bind(&f.notes)
        .bind(now);
    if let Some(t) = tid {
        q = q.bind(t);
    }
    q.execute(conn).await?;
    Ok(())
}

pub(crate) async fn fetch_trip_accommodations(
    conn: &mut SqliteConnection,
    tid: &str,
) -> Result<Vec<Accommodation>, AppError> {
    let sql = format!("SELECT {COLS} FROM accommodations WHERE trip_id = ?1 ORDER BY check_in_date ASC, name ASC, id ASC");
    Ok(sqlx::query_as::<_, Accommodation>(&sql)
        .bind(tid)
        .fetch_all(conn)
        .await?)
}

pub async fn list_accommodations(
    pool: &SqlitePool,
    tid: &str,
) -> Result<Vec<Accommodation>, AppError> {
    let mut conn = pool.acquire().await?;
    ensure_trip_exists(&mut conn, tid).await?;
    fetch_trip_accommodations(&mut conn, tid).await
}

pub async fn create_accommodation(
    pool: &SqlitePool,
    tid: &str,
    req: CreateAccommodationRequest,
) -> Result<Accommodation, AppError> {
    let f = req.validate()?;
    let (id, now) = (Uuid::new_v4().to_string(), now_iso_utc());
    let mut tx = pool.begin().await?;
    ensure_trip_exists(&mut tx, tid).await?;
    let sql = "INSERT INTO accommodations (id, name, address, lat, lng, check_in_date, check_in_time, check_out_date, check_out_time, booking_ref, url, notes, created_at, updated_at, trip_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13, ?14)";
    write_row(&mut tx, sql, &id, Some(tid), &f, &now).await?;
    let created = fetch_one(&mut tx, &id).await?;
    tx.commit().await?;
    Ok(created)
}

pub async fn update_accommodation(
    pool: &SqlitePool,
    id: &str,
    req: UpdateAccommodationRequest,
) -> Result<Accommodation, AppError> {
    let mut tx = pool.begin().await?;
    let cur = fetch_one(&mut tx, id).await?;
    let f = req.merge_and_validate(&cur)?;
    let sql = "UPDATE accommodations SET name = ?2, address = ?3, lat = ?4, lng = ?5, check_in_date = ?6, check_in_time = ?7, check_out_date = ?8, check_out_time = ?9, booking_ref = ?10, url = ?11, notes = ?12, updated_at = ?13 WHERE id = ?1";
    write_row(&mut tx, sql, id, None, &f, &now_iso_utc()).await?;
    let updated = fetch_one(&mut tx, id).await?;
    tx.commit().await?;
    Ok(updated)
}

pub async fn delete_accommodation(pool: &SqlitePool, id: &str) -> Result<(), AppError> {
    if sqlx::query("DELETE FROM accommodations WHERE id = ?1")
        .bind(id)
        .execute(pool)
        .await?
        .rows_affected()
        == 0
    {
        return Err(AppError::not_found(format!("Accommodation {id} not found")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_support::TestDb;
    use crate::models::trip::CreateTripRequest;
    use crate::services::{day_service, trip_service};

    fn nf<T>(r: Result<T, AppError>) -> bool {
        matches!(r, Err(AppError::NotFound(_)))
    }
    fn req(name: &str, ci: &str, co: &str) -> CreateAccommodationRequest {
        let j = format!(r#"{{"name":"{name}","check_in_date":"{ci}","check_out_date":"{co}"}}"#);
        serde_json::from_str(&j).unwrap()
    }

    #[tokio::test]
    async fn component_accommodations_crud_ordering_patch_and_cascade() {
        let db = TestDb::new().await;
        let p = db.pool();
        let h = req("H", "2026-10-12", "2026-10-13");
        let d = UpdateAccommodationRequest::default();
        assert!(nf(list_accommodations(p, "no").await) && nf(delete_accommodation(p, "no").await));
        assert!(
            nf(create_accommodation(p, "no", h).await)
                && nf(update_accommodation(p, "no", d).await)
        );

        let tr_j = r#"{"title":"Kyoto","start_date":"2026-10-12","end_date":"2026-10-15"}"#;
        let trip =
            trip_service::create_trip(p, serde_json::from_str::<CreateTripRequest>(tr_j).unwrap())
                .await
                .unwrap();
        assert!(list_accommodations(p, &trip.id).await.unwrap().is_empty());

        let j2 = r#"{"name":"  Zebra Ryokan  ","address":"  Gion  ","lat":35.003,"lng":135.775,"check_in_date":"2026-10-14","check_in_time":"15:00","check_out_date":"2026-10-15","check_out_time":"10:00","booking_ref":"  Z-99  ","url":"https://ryokan.example","notes":"  Tatami  "}"#;
        let a2 = create_accommodation(p, &trip.id, serde_json::from_str(j2).unwrap())
            .await
            .unwrap();
        assert_eq!(
            (&*a2.name, a2.booking_ref.as_deref()),
            ("Zebra Ryokan", Some("Z-99"))
        );
        let a1 = create_accommodation(p, &trip.id, req("Alpha Inn", "2026-10-12", "2026-10-14"))
            .await
            .unwrap();
        let a0 = create_accommodation(
            p,
            &trip.id,
            req("Aardvark Hostel", "2026-10-12", "2026-10-13"),
        )
        .await
        .unwrap();
        let names: Vec<_> = list_accommodations(p, &trip.id)
            .await
            .unwrap()
            .into_iter()
            .map(|a| a.name)
            .collect();
        assert_eq!(names, ["Aardvark Hostel", "Alpha Inn", "Zebra Ryokan"]);

        for bad in [r#"{"check_out_date":"2026-10-11"}"#, r#"{"lat":35.0}"#] {
            let up: UpdateAccommodationRequest = serde_json::from_str(bad).unwrap();
            assert!(matches!(
                update_accommodation(p, &a1.id, up).await,
                Err(AppError::Validation(_))
            ));
        }
        let clr = r#"{"lat":null,"lng":null,"booking_ref":null,"url":null,"notes":" Updated "}"#;
        let patched = update_accommodation(p, &a2.id, serde_json::from_str(clr).unwrap())
            .await
            .unwrap();
        assert!(
            patched.lat.is_none()
                && patched.lng.is_none()
                && patched.booking_ref.is_none()
                && patched.url.is_none()
        );
        assert_eq!(patched.notes.as_deref(), Some("Updated"));

        delete_accommodation(p, &a0.id).await.unwrap();
        let days = day_service::list_days(p, &trip.id).await.unwrap();
        assert_eq!(
            (
                days.len(),
                &*days[0].staying_accommodations[0].accommodation.id
            ),
            (4, &*a1.id)
        );

        trip_service::delete_trip(p, &trip.id).await.unwrap();
        assert!(nf(list_accommodations(p, &trip.id).await));
        db.close().await;
    }
}
