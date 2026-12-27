---
name: write-feature-rfc
description: >-
  Use this skill to translate an accepted Functional Requirements spec (FR-XX)
  in trip-planner into an implementation-ready Technical RFC under docs/rfcs/,
  before creating GitHub issues or writing code.
---

# Write Feature RFC (`RFC-XXXX`)

Translate accepted Functional Requirements into a concrete technical design, TDD test plan, and ticket breakdown.

## Prerequisite Gate

Confirm the target `docs/requirements/FR-XX-*.md` already exists and is accepted. If it is missing, stop and run `start-feature-requirements` first.

## Steps

1. **Read authoritative context:** Read the target `FR-XX`, [`docs/03-architecture-and-stack.md`](../../../docs/03-architecture-and-stack.md), [`docs/04-data-model-and-api.md`](../../../docs/04-data-model-and-api.md), [`AGENTS.md`](../../../AGENTS.md), and [`docs/rfcs/TEMPLATE.md`](../../../docs/rfcs/TEMPLATE.md).
2. **Assign the next ID:** Check `docs/rfcs/` and choose the next sequential `RFC-XXXX` number.
3. **Verify architectural guardrails:** Confirm the design respects `AGENTS.md`:
   - Rust backend (`axum`, `tokio`, `sqlx`, `utoipa`) — no Node/Python backend services.
   - SQLite WAL + `PRAGMA foreign_keys = ON` + immutable sequential `sqlx::migrate!` SQL migrations.
   - React + TypeScript + Vite + Tailwind + MapLibre GL JS served as static assets from the Rust binary.
   - Zero-key geo defaults behind `Geocoder` / `Router` traits with SQLite caching.
   - Single multi-stage ARM64 Docker image on Pi 5 (`vlad2000andrei/trip-planner:latest` + WUD + Tailscale Serve `:18083` → `19094`).
4. **Author `docs/rfcs/RFC-XXXX-<slug>.md`:** Follow `TEMPLATE.md` and specify:
   - Metadata table (`ID`, `Status`, `Target Milestone`, `Implements FRs`, `GitHub Milestone`)
   - Data Model / Migrations (explicitly state if no migration is needed, or name the next numbered SQL file)
   - Backend Modules & API Contracts (exact module paths, traits, endpoints, query params, error codes, `utoipa` updates)
   - Frontend Components & State (pages, components, hooks, MapLibre interactions)
   - Error Handling & Edge Cases
   - Alternatives Considered & Trade-offs table
   - **TDD Test Plan (Write First):** Separate Unit, Component, and Integration test lists
   - **Ticket Breakdown table:** Right-sized tickets (`T#`, `TBD` issue link, Area, Priority, `Est. LOC`, Summary). **Every ticket must fit inside a single small PR (≤ 700 LOC target, < 1,000 LOC hard cap, including TDD tests and excluding lockfiles)** — split combined backend service+routes or multi-panel UI slices before finalizing the RFC.
5. **Cross-link docs:** Update the `Linked RFC` field in `FR-XX` and the table in `docs/01-vision-and-requirements.md`. Add a new ADR in `docs/03-architecture-and-stack.md` if an architectural decision changed.

## Verification & Handoff

- Verify every `FR-XX.N` requirement maps to concrete design details, tests, and at least one ticket.
- Confirm any schema change never modifies an already-applied migration.
- Next stage: activate `create-rfc-issues` to turn the Ticket Breakdown into GitHub Issues.
