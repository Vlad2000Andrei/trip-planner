---
name: start-feature-requirements
description: >-
  Use this skill when starting a new feature, major enhancement, or user-facing
  behavior change in trip-planner, before drafting an RFC, creating GitHub
  issues, or writing any code.
---

# Start Feature Requirements (`FR-XX`)

Produce a clear, testable Functional Requirements specification under `docs/requirements/` before any technical design or coding begins.

## Prerequisite Gate

Do **not** skip straight to an RFC, GitHub Issues, or implementation. Product behavior, edge cases, and acceptance criteria must be captured here first.

## Steps

1. **Inspect existing specs:** Check `docs/requirements/` to determine the next sequential `FR-XX` ID (or pick the existing `FR-XX-*.md` file if revising an existing feature).
2. **Read context:** Read [`docs/01-vision-and-requirements.md`](../../../docs/01-vision-and-requirements.md) and [`docs/requirements/TEMPLATE.md`](../../../docs/requirements/TEMPLATE.md).
3. **Draft `docs/requirements/FR-XX-<slug>.md`:** Follow `TEMPLATE.md` and include every section:
   - Metadata table (`ID`, `Status`, `Target Milestone`, `Linked RFC` — mark `TBD` until an RFC exists)
   - Goal & User Value
   - User Stories
   - Numbered Functional Requirements (`FR-XX.1`, `FR-XX.2`, …) with observable, testable behavior
   - Validation & Edge Cases (invalid inputs, empty states, conflict guards, destructive actions)
   - Non-Functional Constraints (Pi footprint, caching, privacy, UX responsiveness)
   - Non-Goals (explicitly defer v2/unrelated scope)
   - Acceptance Criteria Checklist
4. **Resolve genuine product ambiguities:** Ask the user directly about unclear product behavior before finalizing the spec or advancing to an RFC.
5. **Register the spec:** Add or update the row in the Functional Requirements index table inside `docs/01-vision-and-requirements.md`.

## Verification & Handoff

- Confirm the file matches `docs/requirements/TEMPLATE.md` and every requirement has a unique `FR-XX.N` identifier.
- Confirm non-goals and validation edge cases are explicit—not left to implementation guesswork.
- Next stage: activate `write-feature-rfc` once the FR is accepted.
