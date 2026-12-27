use trip_planner_backend::db::test_support::TestDb;

#[tokio::test]
async fn external_integration_test_can_use_test_db_harness() {
    let db = TestDb::new().await;
    assert!(db.path().exists());
    assert!(db.url().starts_with("sqlite://"));

    let trip_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM trips")
        .fetch_one(db.pool())
        .await
        .expect("trips table should be migrated");
    assert_eq!(trip_count, 0);

    db.close().await;
}
