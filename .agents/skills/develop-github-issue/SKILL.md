---
name: develop-github-issue
description: >-
  Use this skill when picking up and implementing a GitHub Issue (#N) in
  trip-planner, enforcing dependency checks, strict test-first TDD, quality
  gates, documentation updates, and clean issue closure.
---

# Develop GitHub Issue (`#N`)

Implement one GitHub Issue at a time on a **feature branch** using strict **Red → Green → Refactor** TDD, and deliver it as a **small Pull Request** into `main` (never push directly to `main`).

## Steps

1. **Inspect ticket, dependencies & create feature branch:**
   - Run `gh issue view <N> -R Vlad2000Andrei/trip-planner`.
   - Confirm every issue listed under `Depends on` is closed (`gh issue view <dep> --json state`). If a blocker is still open, report it or work the blocker first.
   - Read the linked `FR-XX`, `RFC-XXXX`, and relevant sections of `docs/04-data-model-and-api.md` / `docs/02-interfaces-and-ux.md`.
   - Branch off fresh `main`: `git checkout main && git pull --ff-only && git checkout -b <type>/issue-<N>-<short-slug>`.
2. **Enforce scope & PR size discipline:**
   - Stay inside the ticket's Acceptance Criteria.
   - If implementation reveals a required behavior, schema, or design change, update `FR-XX` / `RFC-XXXX` (or open a follow-up ticket) instead of silently drifting.
   - Keep the PR **≤ 700 changed lines** (hard cap **< 1,000 lines**, excluding `Cargo.lock` and `package-lock.json`). If it grows past budget, split into a follow-up issue/PR before opening review.
3. **Execute strict TDD (Red → Green → Refactor):**
   - **Red:** Write failing tests **first** for every layer listed in the ticket's TDD Test Plan:
     - *Unit:* `#[cfg(test)] mod tests` (Rust) / `*.test.ts` (Vitest)
     - *Component:* Ephemeral migrated SQLite tests (Rust) / `*.test.tsx` with RTL + mocked MapLibre (React)
     - *Integration:* `backend/tests/*.rs` with `tower::ServiceExt` & `wiremock` / multi-component flows against mocked `/api/v1`
     Run the test command and confirm the new tests fail for the right reason.
   - **Green:** Write the minimal production code needed to make all tests pass.
   - **Refactor:** Clean up duplication and structure while keeping every test green.
4. **Run Quality Gate & PR size check:**
   - Backend: `cargo test`, `cargo clippy --all-targets -- -D warnings`, `cargo fmt --check`
   - Frontend: `npm test`, `npx tsc --noEmit`, `npm run build`
   - Diff size: `git diff --shortstat main...HEAD -- ':!**/Cargo.lock' ':!**/package-lock.json'` (confirm < 1,000 lines, target ≤ 700).
5. **Sync docs, push feature branch & open Pull Request:**
   - Check off `[x]` on `#N` in `docs/05-roadmap-and-status.md`.
   - Update `docs/04-data-model-and-api.md` (if schema/API changed), `docs/02-interfaces-and-ux.md` (if UI changed), `docs/03-architecture-and-stack.md` (if ADR changed), and FR/RFC status when all linked tickets finish.
   - Commit on the feature branch, push ONLY the feature branch (`git push -u origin <branch>`), and open a Pull Request into `main` (`gh pr create --base main --head <branch> ...`) containing `Closes #N`, linked FR/RFC, diff line count, and Quality Gate results.
   - **Never push directly to `main`** and **do not merge without review** (merging the approved PR closes `#N`).

## Verification

- All test commands and linters exit `0`.
- `git diff --shortstat main...HEAD -- ':!**/Cargo.lock' ':!**/package-lock.json'` is `< 1,000` lines (ideally `≤ 700`).
- `gh pr view` confirms an `OPEN` Pull Request targeting `main` containing `Closes #N` and updated docs.
