---
name: develop-github-issue
description: >-
  Use this skill when picking up and implementing a GitHub Issue (#N) in
  trip-planner, enforcing dependency checks, strict test-first TDD, quality
  gates, documentation updates, and clean issue closure.
---

# Develop GitHub Issue (`#N`)

Implement one GitHub Issue at a time on a **feature branch** using careful planning, **agent peer review** (`peer-review` with **Gemini Hydrogen** or equivalent mid-tier model), strict **Red → Green → Refactor** TDD, thorough testing, and a **small Pull Request** merged into `main` only after code review approval (never push directly to `main`).

## Steps

1. **Inspect ticket, dependencies & branch:**
   - Run `gh issue view <N> -R Vlad2000Andrei/trip-planner`.
   - Confirm every issue under `Depends on` is closed (`gh issue view <dep> -R Vlad2000Andrei/trip-planner --json state`). If a blocker is still open, stop or work the blocker first.
   - Read the linked `FR-XX`, `RFC-XXXX`, and relevant `docs/` (`04-data-model-and-api.md`, `02-interfaces-and-ux.md`).
   - Branch off fresh `main`: `git checkout main && git pull --ff-only && git checkout -b <type>/issue-<N>-<short-slug>`.
2. **Plan carefully:**
   - Draft a concrete implementation and TDD plan covering exact files, edge cases, Unit/Component/Integration tests, and estimated diff size (**≤ 700 LOC target**, **< 1,000 LOC hard cap** excl. lockfiles).
3. **Peer Plan Review (Gate 1):**
   - Follow [`peer-review`](../peer-review/SKILL.md) (**Mode A**) with a separate **Gemini Hydrogen** agent (or equivalent mid-tier model, not top-of-the-line) and iterate until explicitly **`APPROVED`** before writing code.
4. **Strict TDD Implementation & Doc Sync:**
   - Stay inside the ticket's Acceptance Criteria (update `FR-XX`/`RFC-XXXX` or open follow-ups rather than silently drifting).
   - **Red:** Write failing tests **first** across Unit (`#[cfg(test)]` / `*.test.ts`), Component (ephemeral migrated SQLite / `*.test.tsx` + RTL + mocked MapLibre), and Integration (`backend/tests/*.rs` + `tower::ServiceExt` + `wiremock` / multi-component flows). Run and confirm expected failures.
   - **Green:** Write minimal production code to pass.
   - **Refactor:** Clean up while keeping all tests green.
   - Update `docs/05-roadmap-and-status.md` (`[x]` on `#N`) and any affected `docs/` (`04-data-model-and-api.md`, `02-interfaces-and-ux.md`, `03-architecture-and-stack.md`, FR/RFC status) in the same PR.
5. **Thorough Verification & Open Small PR:**
   - Run all applicable automated gates: `cargo test`, `cargo clippy --all-targets -- -D warnings`, `cargo fmt --check`, `npm test`, `npx tsc --noEmit`, `npm run build`.
   - Run runtime/smoke verification where applicable (booting the server, hitting endpoints, checking migrations, container smoke test, or browser verification).
   - Check diff size: `git fetch origin main && git diff --shortstat origin/main...HEAD -- ':!**/Cargo.lock' ':!**/package-lock.json'` (must be `< 1,000` lines, target `≤ 700`; split if oversized).
   - Push ONLY the feature branch (`git push -u origin <branch>`) and open a PR (`gh pr create -R Vlad2000Andrei/trip-planner --base main --head <branch>`) referencing `Closes #N`, linked FR/RFC, diff line count, and verification evidence.
6. **Fresh Peer Code Review (Gate 2):**
   - Follow [`peer-review`](../peer-review/SKILL.md) (**Mode B**) using a **brand-new** separate **Gemini Hydrogen** agent (or equivalent mid-tier model; never reuse the Plan Review agent).
   - Fix every valid finding (writing regression tests first for bugs), re-run tests, push to the feature branch, and iterate until explicitly **`APPROVED`** with zero unresolved blockers.
7. **Final Test Pass & Merge into `main`:**
   - Confirm the final commit passes every automated check cleanly, post a review & verification summary on the PR, and merge via `gh pr merge <pr> -R Vlad2000Andrei/trip-planner --squash --delete-branch` (closing `#N`).
   - Pull `main` and verify `gh issue view <N> -R Vlad2000Andrei/trip-planner --json state` reports `CLOSED`. **Never push directly to `main`.**

## Verification

- Plan Review thread and fresh Code Review thread both returned **`APPROVED`**.
- All tests, linters, type checks, and applicable runtime smoke checks exited `0` on the final commit.
- PR diff (excl. lockfiles) is `< 1,000` lines (target `≤ 700`).
- PR is merged into `main`, `#N` is `CLOSED`, and docs are up to date.
