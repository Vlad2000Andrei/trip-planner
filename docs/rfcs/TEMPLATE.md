# RFC-XXXX — <Title>

| Field | Value |
| --- | --- |
| **ID** | `RFC-XXXX` |
| **Status** | `Draft` / `Accepted` / `In Progress` / `Implemented` |
| **Target Milestone** | Milestone N |
| **Implements FRs** | [`FR-XX`](../requirements/FR-XX-slug.md) |
| **GitHub Milestone** | Milestone N: <Name> |

## Context & Goals

Briefly explain the context, the linked functional requirements, and the design goals this RFC must satisfy.

## Detailed Technical Design

### Data Model / Migrations
Tables, columns, constraints, indexes, and migration strategy (referencing `docs/04-data-model-and-api.md`).

### Backend Modules & API Contracts
Rust modules, traits, service boundaries, HTTP routes, request/response shapes, and query parameters.

### Frontend Components & State
React pages, components, hooks, state flow, and responsive/map interactions.

### Error Handling & Edge Cases
Status codes, JSON error envelopes, retry/fallback policies, and edge-case handling.

## Alternatives Considered & Trade-offs

| Option | Pros | Cons | Decision |
| --- | --- | --- | --- |
| Option A | … | … | Chosen / Rejected |

## TDD Test Plan (Write First)

### Unit Tests
- Backend (`#[cfg(test)] mod tests`) & Frontend (`*.test.ts`)

### Component Tests
- Backend (ephemeral migrated SQLite) & Frontend (`*.test.tsx` with RTL + mocked MapLibre)

### Integration Tests
- Backend (`backend/tests/*.rs` with `tower::ServiceExt` / `wiremock`) & Frontend (multi-component flows against mocked `/api/v1`)

## Ticket Breakdown

| Ticket | GitHub Issue | Area | Priority | Summary |
| --- | --- | --- | --- | --- |
| T1 | TBD | Backend | P0 | … |
