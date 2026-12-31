# Agent Guidelines (`AGENTS.md`)

Welcome to **Trip Planner**. Read this handbook before planning or making changes in this repository.

## Required Reading

Before modifying architecture, database schemas, API routes, or major UI views, read the relevant documentation:

1. [`docs/01-vision-and-requirements.md`](docs/01-vision-and-requirements.md) — Goals, core user workflows, functional/non-functional requirements (`FR-1`–`FR-6`), and v1 vs. v2 scope.
2. [`docs/02-interfaces-and-ux.md`](docs/02-interfaces-and-ux.md) — Intended views, layout sketches, map behaviors, and mobile companion flows.
3. [`docs/03-architecture-and-stack.md`](docs/03-architecture-and-stack.md) — System architecture, stack rationale, geo/routing abstraction, testing stack, Raspberry Pi 5 hosting layout, and ADRs (`ADR-001`–`ADR-010`).
4. [`docs/04-data-model-and-api.md`](docs/04-data-model-and-api.md) — SQLite schema, migration policy, domain linking invariants, and `/api/v1` REST contract.
5. [`docs/05-roadmap-and-status.md`](docs/05-roadmap-and-status.md) — Current project status, milestone checklists, GitHub issue links, and confirmed setup decisions.
6. [`docs/requirements/`](docs/requirements/) — Detailed Functional Requirements specs (`FR-00`–`FR-05`) written before RFCs.
7. [`docs/rfcs/`](docs/rfcs/) — Technical RFCs (`RFC-0001`–`RFC-0005`) translating FRs into designs, TDD plans, and GitHub issue breakdowns.

## Mandatory Documentation Maintenance Rule

Keep documentation accurate as the codebase evolves. In the **same unit of work** as any meaningful change:

- **Feature implemented or milestone advanced:** Update checkboxes and status in `docs/05-roadmap-and-status.md` (and keep corresponding GitHub Issue / Milestone status in sync).
- **Functional behavior changed:** Update the relevant spec in `docs/requirements/FR-XX-*.md`.
- **Technical design changed:** Update the relevant RFC in `docs/rfcs/RFC-XXXX-*.md` (or draft a new RFC).
- **Schema or migration added/changed:** Update table specs, ER diagram, and linking rules in `docs/04-data-model-and-api.md`.
- **API endpoint added/changed:** Update the endpoint table and contract notes in `docs/04-data-model-and-api.md` (and keep `utoipa` annotations in sync once code exists).
- **UI view or interaction changed:** Update `docs/02-interfaces-and-ux.md`.
- **Architectural decision changed:** Update or add an ADR in `docs/03-architecture-and-stack.md`.

Do not leave docs stale after shipping code.

## Mandatory Feature Lifecycle ("No VibeCoding")

We never jump straight into coding. Every feature or significant change flows through four disciplined stages:

`Feature Idea → FR-XX → RFC-XXXX → Right-Sized Issues (#N) → Feature Branch + Plan → Peer Plan Review (Gemini Hydrogen / mid-tier) → TDD & Thorough Testing → Small PR (≤ 700 LOC) → Fresh Peer Code Review (new Gemini Hydrogen / mid-tier agent) → Final Test & Merge to main`

1. **Functional Requirements (`docs/requirements/FR-XX-*.md`):**  
   Start from [`docs/requirements/TEMPLATE.md`](docs/requirements/TEMPLATE.md). Define user stories, exact behavioral requirements (`FR-XX.1`, …), validation/edge cases, non-goals, and concrete acceptance criteria **before** designing the implementation.
2. **Technical RFC (`docs/rfcs/RFC-XXXX-*.md`):**  
   Start from [`docs/rfcs/TEMPLATE.md`](docs/rfcs/TEMPLATE.md). Translate accepted FRs into data model/migration changes, backend modules & API contracts, frontend components/state, trade-offs, a **TDD Test Plan** (unit / component / integration), and a right-sized **Ticket Breakdown** where every ticket fits comfortably inside a small PR.
3. **GitHub Issues (Jira-Style Tracking on `Vlad2000Andrei/trip-planner`):**  
   Create milestone-assigned, labeled GitHub Issues from the RFC's Ticket Breakdown (type, area, priority labels). Every ticket must link back to its FR & RFC, list dependencies (`Depends on #X`), state its PR size budget, and carry Acceptance Criteria + TDD Test Plan checklists. Back-link issue numbers (`#N`) into the RFC and `docs/05-roadmap-and-status.md`.
4. **Feature Branch, Peer-Reviewed Plan, TDD & Small PR Merge:**  
   Pick up one GitHub Issue at a time on a dedicated branch, plan carefully, pass **Peer Plan Review**, implement strictly test-first with thorough testing, open a small PR, pass a **fresh Peer Code Review**, re-test, and merge into `main`.

### Autonomous Agent Development & Peer Review
- **Reviewer Model Tier:** Spawn a separate **Gemini Hydrogen** agent (`gemini-4-hydrogen-medium` / `gemini-4-hydrogen-high`) when available, or an equivalent mid-tier model (e.g., Claude Sonnet mid-tier) — **not** the top-of-the-line flagship model (e.g., Neon / Opus).
- **Plan Review (Gate 1):** Before writing code, agree on the final plan (`APPROVED`) with the reviewer agent.
- **Fresh Code Review (Gate 2):** After TDD implementation, thorough testing, and opening the small PR, spawn a **brand-new** reviewer agent (never reuse the Plan Review agent) to review the PR diff, tests, and docs. Go back-and-forth resolving every valid finding (regression tests first), re-run tests, and iterate until `APPROVED`.
- **Thorough Testing & Merge:** Merge the PR into `main` only after all automated checks, runtime smoke checks, and the fresh reviewer approve. Escalate to the user only on unresolved deadlock (3 rounds) or explicit hold.

### Branching & Small Pull Request Policy
- **Never push directly to `main`.** Always branch off fresh `main` (`<type>/issue-<N>-<short-slug>`), open a Pull Request into `main` referencing `Closes #N`, and merge only via PR after thorough testing and fresh peer code review approval.
- **Strict PR Size Limit:** Every PR must stay **< 1,000 changed lines** (hard cap) and **≤ 700 changed lines** (target), measured excluding auto-generated lockfiles (`Cargo.lock`, `package-lock.json`).
- **One Issue = One Small PR:** Size every ticket during RFC authoring to fit ≤ 700 LOC (including unit, component, and integration tests); if a branch grows past budget, split into follow-up tickets rather than shipping an oversized PR.

### Working with GitHub Issues
- **Check dependencies first:** Before starting `#N`, verify every issue in `Depends on #X` is closed.
- **One ticket at a time:** Stay strictly within the ticket's Acceptance Criteria. If requirements or technical design must change, update `FR-XX` / `RFC-XXXX` (or open a follow-up issue) rather than silently widening scope.
- **PRs & closure:** Reference `#N` in commits and `Closes #N` in the PR description (merging the reviewed PR closes `#N`), and update `docs/05-roadmap-and-status.md` and affected `docs/` in the same PR.

### Repository Workflow Skills (`.agents/skills/`)

Follow the matching repository skill at each stage (automatically discoverable by agents in `.agents/skills/`):

| Skill | Use When |
| --- | --- |
| [`start-feature-requirements`](.agents/skills/start-feature-requirements/SKILL.md) | Starting a new feature or changing user-facing behavior (writes `FR-XX`) |
| [`write-feature-rfc`](.agents/skills/write-feature-rfc/SKILL.md) | Translating an accepted `FR-XX` into a technical design and TDD plan (`RFC-XXXX`) |
| [`create-rfc-issues`](.agents/skills/create-rfc-issues/SKILL.md) | Breaking an RFC's Ticket Breakdown into labeled, milestone-assigned GitHub Issues |
| [`develop-github-issue`](.agents/skills/develop-github-issue/SKILL.md) | Picking up `#N`, planning, getting plan review, TDD + thorough testing, small PR, fresh code review, and merge |
| [`peer-review`](.agents/skills/peer-review/SKILL.md) | Running Plan Review (Mode A) or fresh Code Review (Mode B) with a separate **Gemini Hydrogen** (or equivalent mid-tier) agent |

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
- PR Size: `git diff --shortstat main...HEAD -- ':!**/Cargo.lock' ':!**/package-lock.json'` (target ≤ 700 lines, hard cap < 1,000 lines)
- Documentation: relevant `docs/` files updated in the same PR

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
6. **Current phase:** Milestone 1 is complete (`#1`–`#5`). Milestone 2 is in progress (`#6` Trip models/service, `#23` Trips CRUD REST endpoints, `#7` Geocoder/Photon cache/`/api/v1/geo/search`, `#8` Place models/validation/`place_service`, `#24` Places/Shortlists REST endpoints, `#9` Trips API client/router/`TripsHome`, `#25` Create/Edit Trip modal with Photon search & `409` date-shrink guard, `#10` Desktop split-screen Trip Workspace shell & Places API client, and `#26` Shortlists panel & Place add/edit modal with Photon search complete). Next active ticket is `#27` in `docs/05-roadmap-and-status.md`.
