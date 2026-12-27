# FR-00 — Platform, Database, Testing & Deployment Foundation

| Field | Value |
| --- | --- |
| **ID** | `FR-00` |
| **Status** | `Accepted` |
| **Target Milestone** | Milestone 1 |
| **Linked RFC** | [`RFC-0001`](../rfcs/RFC-0001-platform-bootstrap-and-deployment.md) |

## Goal & User Value

Establish a production-ready, observable, testable, and deployable skeleton before adding product features. The system must boot cleanly on a developer workstation and on the home Raspberry Pi 5 (`aarch64`) as a single container, auto-migrate SQLite with Flyway-style checksum verification, expose live OpenAPI documentation, render a working free MapLibre base map, and provide automated TDD test harnesses on both backend and frontend.

## User Stories

- As an operator, I want the server to read runtime configuration from environment variables with safe defaults so that local dev and Raspberry Pi deployment work identically without code changes.
- As an operator, I want schema migrations to execute automatically on startup with checksum verification so that database drift fails loudly instead of silently corrupting data.
- As an operator, I want a health endpoint that confirms both process liveness and database readiness so that Docker/monitoring can verify service health.
- As a developer, I want both backend and frontend TDD harnesses ready from commit 1 so that every feature ticket starts with failing tests before implementation.
- As a traveler, I want the app to load a fast, free vector map over Tailscale HTTPS (`:18083`) without needing API keys or billing accounts.

## Functional Requirements

- **`FR-00.1` — Environment Configuration:** Support loading runtime settings from environment variables with sensible defaults:
  - `PORT` (default `19094`)
  - `HOST` (default `0.0.0.0`)
  - `DATABASE_URL` (default `sqlite:///data/trip_planner.db` in container; configurable local path in dev/tests)
  - `STATIC_DIR` (optional path to built frontend bundle)
  - `PHOTON_BASE_URL` (default `https://photon.komoot.io`)
  - `VALHALLA_BASE_URL` (default `https://valhalla1.openstreetmap.de`)
  - `OSRM_BASE_URL` (default `https://router.project-osrm.org`)
  - `RUST_LOG` (tracing filter level, default `info`)
  - Invalid values (e.g., non-numeric `PORT`, invalid URL) must fail startup with a clear error message.
- **`FR-00.2` — SQLite Initialization & Connection Pragmas:** Automatically create the parent directory for file-backed SQLite databases if missing. Enforce on **every** pooled connection:
  - `PRAGMA foreign_keys = ON;`
  - `PRAGMA journal_mode = WAL;`
  - `PRAGMA busy_timeout = 5000;`
- **`FR-00.3` — Flyway-Style Versioned Migrations (`sqlx::migrate!`):** Embed sequential numbered SQL migrations from `backend/migrations/` into the compiled binary and run them automatically **before** binding the HTTP listener. Initial migration `0001_initial_schema.sql` must create all 8 logical tables (`trips`, `places`, `accommodations`, `transports`, `days`, `day_stops`, `route_cache`, `geocode_cache`) with all `CHECK` constraints, `UNIQUE(trip_id, date)`, `ON DELETE CASCADE` foreign keys, and documented indexes. Modifying an already-applied migration must fail startup checksum validation against `_sqlx_migrations`.
- **`FR-00.4` — Health Endpoint:** Expose `GET /api/v1/health` returning HTTP `200` JSON (`{ "status": "ok", "database": "ok", "version": "<crate_version>" }`) after executing a lightweight DB query (`SELECT 1`). If the database query fails, return HTTP `503` with the unified error envelope.
- **`FR-00.5` — Unified JSON Error Envelope:** All API errors return JSON shaped as `{ "error": { "code": "<MACHINE_CODE>", "message": "<human readable message>" } }` with appropriate HTTP status codes (`400`, `404`, `409`, `502`, `503`, `500`), never leaking internal SQL errors or stack traces to callers.
- **`FR-00.6` — OpenAPI Spec & Docs:** Automatically generate OpenAPI 3.1 documentation via `utoipa` from Rust DTOs and serve `GET /api/openapi.json` (plus interactive Swagger UI at `GET /api/docs`).
- **`FR-00.7` — Static SPA Serving & API 404 Isolation:** When `STATIC_DIR` is configured and exists, serve compiled frontend assets with `index.html` fallback for client-side routes. Unknown paths under `/api/*` must **always** return HTTP `404` JSON with the unified error envelope (never HTML).
- **`FR-00.8` — Base Map Rendering:** The frontend shell must render a full-viewport **MapLibre GL JS** map backed by free **OpenFreeMap** vector tiles (no API key required) with zoom/pan controls and a live backend health indicator.
- **`FR-00.9` — TDD Test Harnesses:**
  - *Backend:* Reusable helper creating fresh ephemeral migrated SQLite DBs + `axum::Router` builder testable via `tower::ServiceExt::oneshot`, plus `wiremock` dev-dependency ready for upstream geo/routing tests.
  - *Frontend:* `Vitest` + `@testing-library/react` + `@testing-library/user-event` + `jsdom` configured with a clean MapLibre GL JS mock so UI components run deterministically in Node.
- **`FR-00.10` — Single-Container ARM64 Packaging & Pi Deployment:** Build a single multi-stage `linux/arm64` Docker image published to Docker Hub (`vlad2000andrei/trip-planner:latest`), containing the compiled Rust binary and frontend `dist/`. Provide `docker-compose.yml` for local testing and `deploy/run.sh` matching `~/apps/` conventions (`--network host`, `--restart always`, `--env-file .env`, `~/apps/trip_planner/data:/data`, `wud.watch=true`, `wud.watch.digest=true`, `sudo tailscale serve -bg --https=18083 localhost:19094`).

## Validation & Edge Cases

- Non-numeric `PORT` or invalid `DATABASE_URL` prevents startup cleanly with exit code non-zero and descriptive stderr output.
- Starting twice against the same persistent SQLite DB is idempotent (migrations already applied, zero errors).
- Unknown `/api/v1/does-not-exist` returns `404` JSON even when SPA fallback is enabled.
- Missing `STATIC_DIR` in backend-only dev mode logs a warning and still serves `/api/*` normally.
- Container restart preserves existing SQLite data in `/data`.

## Non-Functional Constraints

- Idle container memory target: ~10–25 MB RAM on Raspberry Pi 5.
- Container image target size: ~35–50 MB (`debian:bookworm-slim` or equivalent minimal runtime with `ca-certificates`).
- Quality gate must pass on every commit: `cargo test`, `cargo clippy --all-targets -- -D warnings`, `cargo fmt --check`, `npm test`, `npx tsc --noEmit`.

## Non-Goals

- Product CRUD endpoints (Trips, Places, Days, Logistics) — covered in `FR-01`–`FR-04`.
- Built-in user authentication — deferred while restricted to the private Tailscale tailnet (`ADR-006`).
- Offline service-worker caching — deferred to v2.

## Acceptance Criteria Checklist

- [ ] `GET /api/v1/health` returns `200` with DB readiness check and `503` if DB is unavailable.
- [ ] All 8 SQLite tables exist with enforced `CHECK` constraints, `UNIQUE(trip_id, date)`, `ON DELETE CASCADE`, WAL mode, and foreign keys enabled.
- [ ] Modifying an applied migration checksum triggers a startup failure.
- [ ] `GET /api/openapi.json` returns valid OpenAPI 3.1 JSON containing `/api/v1/health`.
- [ ] Unknown `/api/*` routes return `404` JSON, while SPA routes serve `index.html`.
- [ ] Frontend renders an interactive MapLibre + OpenFreeMap base map with zero API keys.
- [ ] Backend and frontend TDD test suites run and pass locally (`cargo test`, `npm test`).
- [ ] Single multi-stage ARM64 Docker image builds and passes smoke test on local Docker and Raspberry Pi Tailscale Serve (`:18083` → `localhost:19094`).
