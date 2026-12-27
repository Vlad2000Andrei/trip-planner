use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::time::Duration;

use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::SqlitePool;
use thiserror::Error;

pub const DEFAULT_BUSY_TIMEOUT_MS: u64 = 5_000;
pub const DEFAULT_MAX_CONNECTIONS: u32 = 5;

pub static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");

#[derive(Debug, Error)]
pub enum DbError {
    #[error("invalid SQLite database URL: {0}")]
    InvalidUrl(String),

    #[error("max_connections must be at least 1, got {0}")]
    InvalidMaxConnections(u32),

    #[error("failed to create SQLite parent directory {path}: {source}")]
    CreateDir {
        path: PathBuf,
        #[source]
        source: std::io::Error,
    },

    #[error("failed to connect to SQLite database: {0}")]
    Connect(#[source] sqlx::Error),

    #[error("failed to run SQLite migrations: {0}")]
    Migrate(#[from] sqlx::migrate::MigrateError),
}

pub fn sqlite_url_for_path(path: &Path) -> String {
    let normalized = path.to_string_lossy().replace('\\', "/");
    format!("sqlite://{normalized}")
}

pub fn extract_sqlite_parent_dir(database_url: &str) -> Result<Option<PathBuf>, DbError> {
    let rest = database_url
        .strip_prefix("sqlite:")
        .ok_or_else(|| DbError::InvalidUrl(database_url.to_owned()))?;
    let (raw_path, query) = match rest.split_once('?') {
        Some((p, q)) => (p, Some(q)),
        None => (rest, None),
    };
    let path_part = raw_path.strip_prefix("//").unwrap_or(raw_path);
    if path_part.is_empty() {
        return Err(DbError::InvalidUrl(database_url.to_owned()));
    }
    let is_memory_mode = query
        .map(|q| {
            q.split('&')
                .any(|pair| pair.eq_ignore_ascii_case("mode=memory"))
        })
        .unwrap_or(false);
    if path_part == ":memory:" || is_memory_mode {
        return Ok(None);
    }

    let fs_path = strip_windows_leading_slash(path_part);
    let parent = Path::new(fs_path).parent();
    match parent {
        Some(dir) if !dir.as_os_str().is_empty() => Ok(Some(dir.to_path_buf())),
        _ => Ok(None),
    }
}

fn strip_windows_leading_slash(path: &str) -> &str {
    let bytes = path.as_bytes();
    if bytes.len() >= 3 && bytes[0] == b'/' && bytes[1].is_ascii_alphabetic() && bytes[2] == b':' {
        &path[1..]
    } else {
        path
    }
}

pub fn build_connect_options(database_url: &str) -> Result<SqliteConnectOptions, DbError> {
    let _ = extract_sqlite_parent_dir(database_url)?;
    let options = SqliteConnectOptions::from_str(database_url)
        .map_err(|e| DbError::InvalidUrl(format!("{database_url}: {e}")))?
        .create_if_missing(true)
        .foreign_keys(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal)
        .busy_timeout(Duration::from_millis(DEFAULT_BUSY_TIMEOUT_MS));
    Ok(options)
}

pub async fn init_pool(database_url: &str) -> Result<SqlitePool, DbError> {
    init_pool_with_max_connections(database_url, DEFAULT_MAX_CONNECTIONS).await
}

pub async fn init_pool_with_max_connections(
    database_url: &str,
    max_connections: u32,
) -> Result<SqlitePool, DbError> {
    if max_connections == 0 {
        return Err(DbError::InvalidMaxConnections(0));
    }
    let options = build_connect_options(database_url)?;
    if let Some(parent) = extract_sqlite_parent_dir(database_url)? {
        std::fs::create_dir_all(&parent).map_err(|source| DbError::CreateDir {
            path: parent,
            source,
        })?;
    }
    let pool = SqlitePoolOptions::new()
        .max_connections(max_connections)
        .connect_with(options)
        .await
        .map_err(DbError::Connect)?;
    run_migrations(&pool).await?;
    Ok(pool)
}

pub async fn run_migrations(pool: &SqlitePool) -> Result<(), DbError> {
    MIGRATOR.run(pool).await?;
    Ok(())
}

#[cfg(any(test, feature = "test-helpers"))]
pub mod test_support {
    use std::path::{Path, PathBuf};

    use sqlx::SqlitePool;
    use tempfile::TempDir;

    use super::{init_pool, sqlite_url_for_path};

    pub struct TestDb {
        pub pool: SqlitePool,
        path: PathBuf,
        url: String,
        _temp_dir: TempDir,
    }

    impl TestDb {
        pub async fn new() -> Self {
            let temp_dir = TempDir::new().expect("failed to create temp dir for TestDb");
            let path = temp_dir.path().join("test.db");
            let url = sqlite_url_for_path(&path);
            let pool = init_pool(&url)
                .await
                .expect("failed to initialize migrated TestDb");
            Self {
                pool,
                path,
                url,
                _temp_dir: temp_dir,
            }
        }

        pub fn pool(&self) -> &SqlitePool {
            &self.pool
        }

        pub fn path(&self) -> &Path {
            &self.path
        }

        pub fn url(&self) -> &str {
            &self.url
        }

        pub async fn close(self) {
            self.pool.close().await;
        }
    }
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use sqlx::{Row, SqlitePool};
    use tempfile::TempDir;

    use super::test_support::TestDb;
    use super::*;

    const TS: &str = "2026-01-01T00:00:00Z";

    async fn insert_trip(pool: &SqlitePool, id: &str, start: Option<&str>, end: Option<&str>) {
        let sql = "INSERT INTO trips (id, title, start_date, end_date, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)";
        sqlx::query(sql)
            .bind(id)
            .bind(format!("Trip {id}"))
            .bind(start)
            .bind(end)
            .bind(TS)
            .execute(pool)
            .await
            .unwrap();
    }

    async fn insert_place(pool: &SqlitePool, id: &str, trip_id: &str) -> Result<(), sqlx::Error> {
        let sql = "INSERT INTO places (id, trip_id, name, category, lat, lng, created_at, updated_at) VALUES (?1, ?2, 'Spot', 'food', 35.67, 139.65, ?3, ?3)";
        sqlx::query(sql)
            .bind(id)
            .bind(trip_id)
            .bind(TS)
            .execute(pool)
            .await
            .map(|_| ())
    }

    async fn insert_day(
        pool: &SqlitePool,
        id: &str,
        trip_id: &str,
        date: &str,
    ) -> Result<(), sqlx::Error> {
        let sql = "INSERT INTO days (id, trip_id, date, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)";
        sqlx::query(sql)
            .bind(id)
            .bind(trip_id)
            .bind(date)
            .bind(TS)
            .execute(pool)
            .await
            .map(|_| ())
    }

    async fn exec_ts(pool: &SqlitePool, sql: &str) -> Result<(), sqlx::Error> {
        sqlx::query(sql).bind(TS).execute(pool).await.map(|_| ())
    }

    async fn table_count(pool: &SqlitePool, table: &str) -> i64 {
        let sql = format!("SELECT COUNT(*) FROM {table}");
        sqlx::query_scalar(&sql).fetch_one(pool).await.unwrap()
    }

    // --- Unit tests ---

    #[test]
    fn sqlite_url_for_path_normalizes_windows_separators() {
        let url = sqlite_url_for_path(Path::new(r"C:\tmp\trip\planner.db"));
        assert_eq!(url, "sqlite://C:/tmp/trip/planner.db");
    }

    #[test]
    fn extract_parent_dir_handles_valid_and_memory_urls() {
        let cases = [
            ("sqlite:///data/trip_planner.db", Some("/data")),
            ("sqlite://./nested/dir/app.db", Some("./nested/dir")),
            ("sqlite:rel/app.db", Some("rel")),
            ("sqlite:local.db", None),
            ("sqlite::memory:", None),
            ("sqlite://:memory:", None),
            ("sqlite::memory:?cache=shared", None),
            ("sqlite://:memory:?cache=shared", None),
            ("sqlite://nested/mem.db?mode=memory", None),
            ("sqlite:///var/lib/tp/app.db?mode=rwc", Some("/var/lib/tp")),
            ("sqlite://C:/temp/tp/app.db", Some("C:/temp/tp")),
            ("sqlite:///C:/temp/tp/app.db", Some("C:/temp/tp")),
        ];
        for (url, expected) in cases {
            let actual = extract_sqlite_parent_dir(url)
                .unwrap_or_else(|e| panic!("unexpected error for {url}: {e}"));
            assert_eq!(actual, expected.map(PathBuf::from), "url={url}");
        }
    }

    #[test]
    fn extract_parent_dir_rejects_invalid_urls() {
        let bad_urls = [
            "",
            "postgres://localhost/db",
            "sqlite:",
            "sqlite://",
            "sqlite://?mode=rwc",
        ];
        for bad in bad_urls {
            assert!(
                matches!(extract_sqlite_parent_dir(bad), Err(DbError::InvalidUrl(_))),
                "bad={bad:?}"
            );
        }
    }

    #[test]
    fn build_connect_options_accepts_memory_and_rejects_invalid_urls() {
        assert!(build_connect_options("sqlite::memory:").is_ok());
        assert!(build_connect_options("sqlite://:memory:?cache=shared").is_ok());
        for bad in ["postgres://localhost/db", "sqlite://"] {
            assert!(matches!(
                build_connect_options(bad),
                Err(DbError::InvalidUrl(_))
            ));
        }
    }

    // --- Component tests ---

    #[tokio::test]
    async fn init_pool_rejects_zero_max_connections_without_creating_dir() {
        let temp = TempDir::new().unwrap();
        let nested_dir = temp.path().join("should_not_exist");
        let db_path = nested_dir.join("app.db");
        let url = sqlite_url_for_path(&db_path);

        let err = init_pool_with_max_connections(&url, 0).await.unwrap_err();
        assert!(
            matches!(err, DbError::InvalidMaxConnections(0)),
            "got {err:?}"
        );
        assert!(!nested_dir.exists());
    }

    #[tokio::test]
    async fn init_pool_creates_parent_dir_and_enforces_pragmas_on_all_connections() {
        let temp = TempDir::new().unwrap();
        let db_path = temp.path().join("nested").join("deep").join("trip.db");
        let url = sqlite_url_for_path(&db_path);

        let pool = init_pool_with_max_connections(&url, 3).await.unwrap();
        assert!(db_path.parent().unwrap().exists());

        let (c1, c2, c3) =
            tokio::try_join!(pool.acquire(), pool.acquire(), pool.acquire()).unwrap();
        for mut conn in [c1, c2, c3] {
            let (fk, timeout): (i64, i64) = (
                sqlx::query_scalar("PRAGMA foreign_keys")
                    .fetch_one(&mut *conn)
                    .await
                    .unwrap(),
                sqlx::query_scalar("PRAGMA busy_timeout")
                    .fetch_one(&mut *conn)
                    .await
                    .unwrap(),
            );
            let mode: String = sqlx::query_scalar("PRAGMA journal_mode")
                .fetch_one(&mut *conn)
                .await
                .unwrap();
            assert_eq!(
                (fk, mode.to_lowercase().as_str(), timeout),
                (1, "wal", DEFAULT_BUSY_TIMEOUT_MS as i64)
            );
        }
        pool.close().await;
    }

    #[tokio::test]
    async fn migration_creates_all_tables_and_indexes() {
        let db = TestDb::new().await;
        let objects: Vec<(String, String)> =
            sqlx::query("SELECT type, name FROM sqlite_master WHERE type IN ('table', 'index')")
                .fetch_all(db.pool())
                .await
                .unwrap()
                .into_iter()
                .map(|r| (r.get(0), r.get(1)))
                .collect();

        let expected = [
            ("table", "trips"),
            ("table", "places"),
            ("table", "accommodations"),
            ("table", "transports"),
            ("table", "days"),
            ("table", "day_stops"),
            ("table", "route_cache"),
            ("table", "geocode_cache"),
            ("table", "_sqlx_migrations"),
            ("index", "idx_places_trip_category"),
            ("index", "idx_accommodations_trip_dates"),
            ("index", "idx_transports_trip_dep_date"),
            ("index", "idx_day_stops_day_position"),
            ("index", "idx_day_stops_place"),
        ];
        for (kind, name) in expected {
            assert!(
                objects.iter().any(|(t, n)| t == kind && n == name),
                "missing {kind} {name}"
            );
        }
        db.close().await;
    }

    #[tokio::test]
    async fn restart_migration_is_idempotent_and_preserves_data() {
        let temp = TempDir::new().unwrap();
        let url = sqlite_url_for_path(&temp.path().join("restart.db"));

        let pool = init_pool(&url).await.unwrap();
        insert_trip(&pool, "t1", Some("2026-06-01"), Some("2026-06-05")).await;
        pool.close().await;

        let reopened = init_pool(&url).await.unwrap();
        assert_eq!(table_count(&reopened, "trips").await, 1);
        assert_eq!(table_count(&reopened, "_sqlx_migrations").await, 1);
        reopened.close().await;
    }

    #[tokio::test]
    async fn check_constraints_enforce_enums_and_date_ordering() {
        let db = TestDb::new().await;
        let pool = db.pool();
        insert_trip(pool, "t1", Some("2026-06-01"), Some("2026-06-05")).await;

        let invalid_inserts = [
            "INSERT INTO trips (id, title, start_date, end_date, created_at, updated_at) VALUES ('bad-trip','Bad','2026-06-10','2026-06-05',?1,?1)",
            "INSERT INTO places (id, trip_id, name, category, lat, lng, created_at, updated_at) VALUES ('p1','t1','X','hotel',0,0,?1,?1)",
            "INSERT INTO places (id, trip_id, name, category, priority, lat, lng, created_at, updated_at) VALUES ('p2','t1','X','food','urgent',0,0,?1,?1)",
            "INSERT INTO places (id, trip_id, name, category, status, lat, lng, created_at, updated_at) VALUES ('p3','t1','X','food','done',0,0,?1,?1)",
            "INSERT INTO accommodations (id, trip_id, name, check_in_date, check_out_date, created_at, updated_at) VALUES ('a1','t1','Hotel','2026-06-05','2026-06-01',?1,?1)",
            "INSERT INTO transports (id, trip_id, mode, title, departure_date, created_at, updated_at) VALUES ('tr1','t1','rocket','Go','2026-06-01',?1,?1)",
            "INSERT INTO transports (id, trip_id, mode, title, departure_date, arrival_date, created_at, updated_at) VALUES ('tr2','t1','train','Go','2026-06-05','2026-06-02',?1,?1)",
            "INSERT INTO days (id, trip_id, date, default_travel_mode, created_at, updated_at) VALUES ('d-bad','t1','2026-06-01','teleport',?1,?1)",
        ];
        for sql in invalid_inserts {
            assert!(
                exec_ts(pool, sql).await.is_err(),
                "expected CHECK failure: {sql}"
            );
        }

        insert_place(pool, "p-ok", "t1").await.unwrap();
        insert_day(pool, "d-ok", "t1", "2026-06-01").await.unwrap();
        // NULL travel_mode_to_next is allowed; invalid enum is rejected
        exec_ts(pool, "INSERT INTO day_stops (id, day_id, place_id, position, travel_mode_to_next, created_at, updated_at) VALUES ('s-null','d-ok','p-ok',0,NULL,?1,?1)").await.unwrap();
        assert!(exec_ts(pool, "INSERT INTO day_stops (id, day_id, place_id, position, travel_mode_to_next, created_at, updated_at) VALUES ('s-bad','d-ok','p-ok',1,'swim',?1,?1)").await.is_err());

        db.close().await;
    }

    #[tokio::test]
    async fn days_enforce_unique_trip_date() {
        let db = TestDb::new().await;
        let pool = db.pool();
        insert_trip(pool, "t1", None, None).await;
        insert_trip(pool, "t2", None, None).await;
        insert_day(pool, "d1", "t1", "2026-07-01").await.unwrap();
        assert!(insert_day(pool, "d2", "t1", "2026-07-01").await.is_err());
        insert_day(pool, "d3", "t2", "2026-07-01").await.unwrap();
        db.close().await;
    }

    #[tokio::test]
    async fn foreign_keys_and_on_delete_cascade_work() {
        let db = TestDb::new().await;
        let pool = db.pool();
        assert!(insert_place(pool, "orphan", "missing-trip").await.is_err());

        insert_trip(pool, "t1", None, None).await;
        insert_place(pool, "p1", "t1").await.unwrap();
        insert_place(pool, "p2", "t1").await.unwrap();
        insert_day(pool, "d1", "t1", "2026-08-01").await.unwrap();
        for sql in [
            "INSERT INTO accommodations (id, trip_id, name, check_in_date, check_out_date, created_at, updated_at) VALUES ('a1','t1','Stay','2026-08-01','2026-08-03',?1,?1)",
            "INSERT INTO transports (id, trip_id, mode, title, departure_date, created_at, updated_at) VALUES ('tr1','t1','flight','Inbound','2026-08-01',?1,?1)",
            "INSERT INTO day_stops (id, day_id, place_id, position, created_at, updated_at) VALUES ('s1','d1','p1',0,?1,?1), ('s2','d1','p2',1,?1,?1)",
        ] {
            exec_ts(pool, sql).await.unwrap();
        }

        // Deleting a day_stop preserves the place; deleting a place cascades day_stops
        sqlx::query("DELETE FROM day_stops WHERE id = 's1'")
            .execute(pool)
            .await
            .unwrap();
        assert_eq!(table_count(pool, "places").await, 2);
        sqlx::query("DELETE FROM places WHERE id = 'p2'")
            .execute(pool)
            .await
            .unwrap();
        assert_eq!(table_count(pool, "day_stops").await, 0);

        // Deleting a trip cascades places, accommodations, transports, days, and day_stops
        exec_ts(pool, "INSERT INTO day_stops (id, day_id, place_id, position, created_at, updated_at) VALUES ('s3','d1','p1',0,?1,?1)").await.unwrap();
        sqlx::query("DELETE FROM trips WHERE id = 't1'")
            .execute(pool)
            .await
            .unwrap();
        let cascade_tables = [
            "places",
            "accommodations",
            "transports",
            "days",
            "day_stops",
        ];
        for table in cascade_tables {
            assert_eq!(table_count(pool, table).await, 0, "expected {table} empty");
        }
        db.close().await;
    }

    #[tokio::test]
    async fn tampered_migration_checksum_fails_startup() {
        let temp = TempDir::new().unwrap();
        let url = sqlite_url_for_path(&temp.path().join("tampered.db"));
        let pool = init_pool(&url).await.unwrap();
        let tamper = "UPDATE _sqlx_migrations SET checksum = X'deadbeef' WHERE version = 1";
        sqlx::query(tamper).execute(&pool).await.unwrap();
        pool.close().await;

        let err = init_pool(&url).await.unwrap_err();
        assert!(matches!(
            err,
            DbError::Migrate(sqlx::migrate::MigrateError::VersionMismatch(1))
        ));
    }

    #[tokio::test]
    async fn test_db_isolates_instances_and_cleans_up_on_close() {
        let db1 = TestDb::new().await;
        let db2 = TestDb::new().await;
        let dir1 = db1.path().parent().unwrap().to_path_buf();

        assert_ne!(db1.path(), db2.path());
        insert_trip(db1.pool(), "only-in-1", None, None).await;
        assert_eq!(table_count(db2.pool(), "trips").await, 0);

        db1.close().await;
        assert!(
            !dir1.exists(),
            "expected temp dir {dir1:?} to be removed after close"
        );
        db2.close().await;
    }
}
