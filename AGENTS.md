# Agent Guidelines (`AGENTS.md`)

Welcome to **Trip Planner**. Read this handbook before planning or making changes in this repository.

## Required Reading

Before modifying architecture, database schemas, API routes, or major UI views, read the relevant documentation:

1. [`docs/01-vision-and-requirements.md`](docs/01-vision-and-requirements.md) — Goals, core user workflows, functional/non-functional requirements (`FR-1`–`FR-6`), and v1 vs. v2 scope.
2. [`docs/02-interfaces-and-ux.md`](docs/02-interfaces-and-ux.md) — Intended views, layout sketches, map behaviors, and mobile companion flows.
3. [`docs/03-architecture-and-stack.md`](docs/03-architecture-and-stack.md) — System architecture, stack rationale, geo/routing abstraction, testing stack, Raspberry Pi 5 hosting layout, and ADRs (`ADR-001`–`ADR-007`).
4. [`docs/04-data-model-and-api.md`](docs/04-data-model-and-api.md) — SQLite schema, migration policy, domain linking invariants, and `/api/v1` REST contract.
5. [`docs/05-roadmap-and-status.md`](docs/05-roadmap-and-status.md) — Current project status, milestone checklists, and confirmed setup decisions.

## Mandatory Documentation Maintenance Rule

Keep documentation accurate as the codebase evolves. In the **same unit of work** as any meaningful change:

- **Feature implemented or milestone advanced:** Update checkboxes and status in `docs/05-roadmap-and-status.md`.
- **Schema or migration added/changed:** Update table specs, ER diagram, and linking rules in `docs/04-data-model-and-api.md`.
- **API endpoint added/changed:** Update the endpoint table and contract notes in `docs/04-data-model-and-api.md` (and keep `utoipa` annotations in sync once code exists).
- **UI view or interaction changed:** Update `docs/02-interfaces-and-ux.md`.
- **Architectural decision changed:** Update or add an ADR in `docs/03-architecture-and-stack.md`.

Do not leave docs stale after shipping code.

## Mandatory Development Workflow: Test-Driven Development (TDD)

All application work follows strict **Test-Driven Development (TDD)** so rapid iteration never introduces regressions:

### Red → Green → Refactor (Tests First, Always)
- For every new feature, domain model/struct, service, API endpoint, UI component, or bug fix:
  1. **Red:** Write failing test(s) **first**, covering expected behavior and key edge cases. Run them and verify they fail for the right reason.
  2. **Green:** Write the minimal production code needed to make those tests pass.
  3. **Refactor:** Clean up duplication and structure while keeping every test green.
- **Do not** write implementation code first and backfill tests afterward.

### Three Required Test Layers & High Coverage
1. **Unit Tests (every struct, service, helper, and module):**
   - *Backend (Rust):* Co-located `#[cfg(test)] mod tests` testing every domain model/struct, validation helper, date-sync algorithm, cache key generator, DTO/error mapping, and service logic using mocked `Geocoder` / `Router` traits (fast, deterministic, offline).
   - *Frontend (TypeScript):* Vitest unit tests (`*.test.ts`) for every pure utility, formatter, geo/distance helper, API adapter, and custom hook.
2. **Component Tests (isolated backend repositories/services & React UI components):**
   - *Backend (Rust):* Repository and service component tests running against real ephemeral SQLite databases initialized via `sqlx::migrate!`, covering SQL queries, `CHECK` constraints, `ON DELETE CASCADE`, WAL/FK pragmas, and cache hit/miss behavior.
   - *Frontend (React):* Vitest + React Testing Library (`@testing-library/react`, `@testing-library/user-event`) component tests (`*.test.tsx`) for every interactive UI component (Trip cards, Shortlist filters/actions, Day timeline & stop controls, Logistics forms, Map filter bar with MapLibre cleanly mocked), asserting user-visible behavior.
3. **Integration Tests (end-to-end API & multi-component user flows):**
   - *Backend (`backend/tests/*.rs`):* Full HTTP integration tests exercising the real `axum::Router` against fresh migrated SQLite databases (`tower::ServiceExt::oneshot` or ephemeral `TcpListener`), validating HTTP status codes, JSON error envelopes, OpenAPI spec generation, multi-step domain flows (e.g., create trip → auto-synced days → create place → schedule onto day → reorder → remove stop without deleting place), and mocked upstream geo/routing endpoints (`wiremock`) including caching and Valhalla → OSRM fallback.
   - *Frontend:* Multi-component integration tests verifying end-to-end interactive flows against mocked `/api/v1` responses (e.g., adding a shortlist item and slotting it onto a day updates both Shortlists and Day Planner views).

### Quality Gate (Definition of Done)
Every unit of work must pass all checks before being considered complete (once code exists):
- Backend: `cargo test`, `cargo clippy --all-targets -- -D warnings`, `cargo fmt --check`
- Frontend: `npm test`, `npx tsc --noEmit`
- Documentation: relevant `docs/` files updated in the same unit of work

## Core Technical Guardrails

1. **Backend language:** Rust (`axum`, `tokio`, `tower-http`, `serde`, `reqwest`, `sqlx`, `utoipa`). Do **not** introduce Node.js or Python backend services.
2. **Database & migrations:** SQLite in WAL mode with `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`, and `PRAGMA busy_timeout = 5000` enforced on every connection.
   - All schema changes **must** be written as sequential, versioned SQL files in `backend/migrations/` (e.g., `0001_initial_schema.sql`) and executed automatically on startup via `sqlx::migrate!`.
   - **Never edit or rename an already-applied migration**—`sqlx` verifies SHA-384 checksums in `_sqlx_migrations` just like Flyway. Always add a new numbered migration instead.
3. **Frontend stack:** React + TypeScript + Vite + Tailwind CSS + MapLibre GL JS (+ `@dnd-kit` for drag-and-drop). The frontend compiles to static assets served directly by the Rust backend.
4. **Zero-key geo/map stack by default:** Maps, search, and routing must work out of the box without paid API keys:
   - Tiles: OpenFreeMap vector tiles rendered with MapLibre GL JS.
   - Geocoding & routing: Photon + Valhalla (with OSRM fallback), always proxied and cached in SQLite through the Rust backend behind clean `Geocoder` and `Router` traits so optional paid providers can be plugged in later without rewriting callers.
5. **Single-container Raspberry Pi 5 target:**
   - Package as a single multi-stage ARM64 (`aarch64`) Docker image published to **Docker Hub** (`vlad2000andrei/trip-planner:latest`), containing both the Rust binary and compiled frontend static bundle, and auto-updated on the Pi via **WUD (What's Up Docker)**.
   - Target host layout follows `~/apps/trip_planner/` on the Pi: `--network host`, `--restart always`, `--env-file .env`, bind-mounted data volume (`~/apps/trip_planner/data:/data`), WUD update labels (`wud.watch=true`, `wud.watch.digest=true`), exposed via Tailscale Serve (`:18083` → `localhost:19094`, verified free on the Pi).
6. **Current phase:** No application code exists yet. Do not scaffold code files until requested.
