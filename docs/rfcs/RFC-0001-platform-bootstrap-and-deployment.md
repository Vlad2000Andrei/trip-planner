# RFC-0001 — Platform Bootstrap, Schema Migration & Pi Deployment

| Field | Value |
| --- | --- |
| **ID** | `RFC-0001` |
| **Status** | `Accepted` |
| **Target Milestone** | Milestone 1 |
| **Implements FRs** | [`FR-00`](../requirements/FR-00-platform-and-foundation.md) |
| **GitHub Milestone** | Milestone 1: Bootstrap & Deploy Skeleton |

## Context & Goals

Before implementing trip features, we need a clean, testable, single-container skeleton that satisfies all architectural guardrails in [`AGENTS.md`](../../AGENTS.md): Rust `axum` backend, Flyway-style `sqlx::migrate!` SQLite WAL migrations, generated OpenAPI 3.1 contract, React + TypeScript + Vite + Tailwind + MapLibre GL JS base map, full TDD harnesses, and ARM64 Docker Hub / WUD / Tailscale Serve deployment matching the Raspberry Pi 5 host.

## Detailed Technical Design

### Data Model / Migrations
- File: `backend/migrations/0001_initial_schema.sql` (immutable once applied; verified via SHA-384 checksum in `_sqlx_migrations`).
- Creates all 8 tables documented in [`docs/04-data-model-and-api.md`](../04-data-model-and-api.md):
  1. `trips`
  2. `places` (`CHECK` on `category`, `priority`, `status`; `FK trip_id ON DELETE CASCADE`; index `idx_places_trip_category`)
  3. `accommodations` (`FK trip_id ON DELETE CASCADE`; index `idx_accommodations_trip_dates`)
  4. `transports` (`CHECK` on `mode`; `FK trip_id ON DELETE CASCADE`; index `idx_transports_trip_dep_date`)
  5. `days` (`CHECK` on `default_travel_mode`; `UNIQUE(trip_id, date)`; `FK trip_id ON DELETE CASCADE`)
  6. `day_stops` (`CHECK` on `travel_mode_to_next`; `FK day_id ON DELETE CASCADE`; `FK place_id ON DELETE CASCADE`; indexes `idx_day_stops_day_position`, `idx_day_stops_place`)
  7. `route_cache`
  8. `geocode_cache`
- Connection pool options (`backend/src/db.rs`):
  - `SqliteConnectOptions::create_if_missing(true)` + parent directory creation (`std::fs::create_dir_all`).
  - `SqliteJournalMode::Wal`, `SqliteSynchronous::Normal`, `foreign_keys(true)`, `busy_timeout(Duration::from_secs(5))`.
  - Runs `sqlx::migrate!("./migrations").run(&pool).await?` before binding TCP.

### Backend Modules & API Contracts
- `backend/Cargo.toml`: `axum`, `tokio`, `tower-http` (`fs`, `trace`, `compression-gzip`), `serde`, `serde_json`, `sqlx` (`runtime-tokio`, `sqlite`, `migrate`), `reqwest`, `utoipa`, `utoipa-swagger-ui`, `tracing`, `tracing-subscriber`, `uuid`, `chrono`, `thiserror`. Dev-deps: `tower` (`util`), `http-body-util`, `wiremock`, `tempfile`.
- `backend/src/config.rs`: `AppConfig::from_env()` parsing `HOST`, `PORT` (`19094`), `DATABASE_URL`, `STATIC_DIR`, `PHOTON_BASE_URL`, `VALHALLA_BASE_URL`, `OSRM_BASE_URL`, returning typed `ConfigError` on invalid input.
- `backend/src/error.rs`: `AppError` enum (`Validation`, `NotFound`, `Conflict`, `BadGateway`, `ServiceUnavailable`, `Internal`) implementing `IntoResponse` with envelope `{ "error": { "code": "...", "message": "..." } }`. Logs internal details via `tracing::error!` without leaking SQL internals.
- `backend/src/app.rs`: `build_router(state: AppState) -> Router` extracted cleanly from `main.rs` so HTTP integration tests invoke the **real** router via `tower::ServiceExt::oneshot`.
  - `GET /api/v1/health` → `200 { "status": "ok", "database": "ok", "version": "..." }` or `503` error envelope.
  - `GET /api/openapi.json` → `utoipa` OpenAPI 3.1 spec.
  - `GET /api/docs` → Swagger UI bound to `/api/openapi.json`.
  - Unknown `/api/*` → explicit fallback returning `404` JSON `AppError::NotFound`.
  - When `STATIC_DIR` exists: `ServeDir` with `ServeFile::new(index.html)` SPA fallback (plus proper MIME handling for `.webmanifest`).
- `backend/src/main.rs`: Initialize `tracing`, parse `AppConfig`, init SQLite pool + run migrations, bind `TcpListener`, and serve with graceful shutdown (`Ctrl+C` / `SIGTERM`).

### Frontend Components & State
- `frontend/` scaffolded with Vite + React + TypeScript + Tailwind CSS + `lucide-react` + `maplibre-gl`.
- Test harness: `vitest`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom`, and `frontend/src/test/setup.ts` providing a clean reusable `maplibre-gl` mock.
- Components:
  - `App.tsx`: Full-viewport shell displaying header (`Trip Planner`), live backend health badge polling `/api/v1/health`, and `BaseMap`.
  - `components/BaseMap.tsx`: MapLibre GL JS wrapper loading OpenFreeMap liberty style (`https://tiles.openfreemap.org/styles/liberty`), navigation controls, resize handling, and error fallback if tiles fail to load.
  - `api/client.ts`: Minimal typed `fetch` wrapper decoding the unified `{ error: { code, message } }` envelope into `ApiError`.

### Packaging & Raspberry Pi 5 Deployment
- `Dockerfile` (multi-stage):
  1. `node:22-alpine` builds `frontend/dist`.
  2. `lukemathwalker/cargo-chef` caches Rust dependencies and builds release binary for `linux/arm64` (bundled SQLite + embedded `migrations/`).
  3. `debian:bookworm-slim` installs `ca-certificates`, copies binary + `frontend/dist`, sets `PORT=19094`, `STATIC_DIR=/app/static`, `DATABASE_URL=sqlite:///data/trip_planner.db`, exposes `19094`, adds Docker `HEALTHCHECK` against `/api/v1/health`.
- `docker-compose.yml`: Local container smoke test mapping `19094:19094` and `./data:/data`.
- `deploy/run.sh`: Matches Pi `~/apps/` pattern (`docker pull vlad2000andrei/trip-planner:latest`, `--network host`, `--restart always`, `--env-file .env`, `-v ~/apps/trip_planner/data:/data`, `wud.watch=true`, `wud.watch.digest=true`, `sudo tailscale serve -bg --https=18083 localhost:19094`).

### Error Handling & Edge Cases
- Bad `PORT` / malformed URL fails fast at startup before touching the DB.
- Corrupted/modified migration checksum fails `sqlx::migrate!` at startup.
- Missing `STATIC_DIR` logs a warning and continues serving `/api/*`.
- `/api/nonexistent` never falls through to `index.html`.

## Alternatives Considered & Trade-offs

| Option | Pros | Cons | Decision |
| --- | --- | --- | --- |
| `sqlx::migrate!` | Built into `sqlx`, SHA-384 checksums, compile-time embedded SQL | Sequential `0001_name.sql` naming vs Flyway `V1__name.sql` | **Chosen** |
| `refinery` | Exact `V1__` Flyway naming | Extra migration crate & separate sync/async glue | Rejected |
| Separate FE & BE containers | Independent deploys | Two Tailscale ports, CORS setup, version drift risk on WUD updates | Rejected |
| Single container (API + SPA) | One port, zero CORS, atomic WUD updates, matches `home-master` | Full image rebuild for FE-only change (mitigated by Docker layer caching) | **Chosen** |

## TDD Test Plan (Write First)

### Unit Tests
- Backend: `config.rs` (defaults, valid overrides, invalid `PORT`, invalid URL), `error.rs` (HTTP status + JSON envelope mapping for every `AppError` variant, no SQL leak).
- Frontend: `api/client.test.ts` (success JSON parsing, unified error envelope parsing, network failure handling).

### Component Tests
- Backend (`db.rs`): Ephemeral temp-file SQLite DB verifying WAL mode, `foreign_keys = 1`, `busy_timeout = 5000`, idempotent re-run of `0001_initial_schema.sql`, all 8 tables created, `CHECK` constraints reject bad enums, `UNIQUE(trip_id, date)` enforced, `ON DELETE CASCADE` cascades properly, and modified migration checksum fails.
- Frontend: `BaseMap.test.tsx` (initializes MapLibre with OpenFreeMap style & navigation control, cleans up on unmount), `App.test.tsx` (shows healthy/degraded status badge based on mocked `/api/v1/health`).

### Integration Tests
- Backend (`backend/tests/health_and_openapi.rs`): `tower::ServiceExt::oneshot` against real `build_router()` + migrated temp SQLite verifying `GET /api/v1/health` (`200` healthy, `503` after pool closed), `GET /api/openapi.json` (`200`, valid JSON containing `/api/v1/health`), `GET /api/nonexistent` (`404` JSON), and SPA fallback serving `index.html` when `STATIC_DIR` points to a temp dir.

## Ticket Breakdown

| Ticket | GitHub Issue | Area | Priority | Est. LOC | Summary |
| --- | --- | --- | --- | --- | --- |
| T2 | [#2](https://github.com/Vlad2000Andrei/trip-planner/issues/2) | DB / Backend / Testing | P0 | ~500 | Create `0001_initial_schema.sql`, SQLite WAL/FK pool & DB test harness |
| T1 | [#1](https://github.com/Vlad2000Andrei/trip-planner/issues/1) | Backend / Testing | P0 | ~520 | Scaffold Rust Axum server, config, error envelope, OpenAPI & `/api/v1/health` (deps: `#2`) |
| T3 | [#3](https://github.com/Vlad2000Andrei/trip-planner/issues/3) | Frontend / Testing | P0 | ~480 | Scaffold React + TS + Vite + Tailwind + Vitest/RTL test harness |
| T4 | [#4](https://github.com/Vlad2000Andrei/trip-planner/issues/4) | Frontend | P0 | ~300 | Implement MapLibre GL JS base map component with OpenFreeMap tiles |
| T5 | [#5](https://github.com/Vlad2000Andrei/trip-planner/issues/5) | Infra | P0 | ~220 | Multi-stage ARM64 Dockerfile, docker-compose, Pi `deploy/run.sh` & Tailscale smoke deploy |
