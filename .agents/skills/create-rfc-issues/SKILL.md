---
name: create-rfc-issues
description: >-
  Use this skill to turn an accepted Technical RFC's Ticket Breakdown in
  trip-planner into labeled, milestone-assigned Jira-style GitHub Issues on
  Vlad2000Andrei/trip-planner.
---

# Create RFC GitHub Issues

Convert an RFC's Ticket Breakdown into tracked, dependency-linked GitHub Issues ready for TDD execution.

## Prerequisite Gate

Confirm the target `docs/rfcs/RFC-XXXX-*.md` exists with both a **TDD Test Plan** and a **Ticket Breakdown** table. If missing, run `write-feature-rfc` first.

## Standard Taxonomy (`Vlad2000Andrei/trip-planner`)

- **Type:** `type:feature`, `type:task`, `type:chore`
- **Area:** `area:backend`, `area:frontend`, `area:db`, `area:infra`, `area:testing`, `area:mobile`
- **Priority:** `priority:p0` (critical path), `priority:p1` (important v1), `priority:p2` (polish)
- **Title format:** `[M<n>][Backend|Frontend|DB|Infra] <Actionable summary>`

## Steps

1. **Verify milestones & labels:** Check `gh api repos/Vlad2000Andrei/trip-planner/milestones` and `gh label list -R Vlad2000Andrei/trip-planner`. Create any missing milestone or label before creating issues.
2. **Prevent duplicates:** Query `gh issue list -R Vlad2000Andrei/trip-planner --state all --limit 200 --json number,title` and skip titles that already exist.
3. **Validate PR size budget & create in dependency order:** Confirm every ticket is estimated **≤ 700 LOC target (< 1,000 LOC hard cap, excl. lockfiles)** — if oversized, split in the RFC first. Create prerequisite tickets first so `Depends on #N` links resolve to real GitHub issue numbers.
4. **Windows/PowerShell safety rule:** Write each issue body to a temporary markdown file **outside the repository** (e.g., scratch directory) and invoke `gh issue create -R Vlad2000Andrei/trip-planner --body-file <path> ...`. Never inline multi-line markdown with backticks/quotes directly on PowerShell CLI.
5. **Mandatory issue body structure:**
   - **Traceability:** Functional Requirements path, RFC path, PR Size Budget (target ≤ 700 LOC, cap < 1,000 LOC, est. LOC), and `Depends on` issue numbers
   - **Scope:** Files/modules/endpoints/components covered
   - **Acceptance Criteria:** Concrete `- [ ]` checkboxes
   - **TDD Test Plan (Write Failing Tests First):** Unit, Component, and Integration test checklists
   - **Reminder:** Link to `AGENTS.md` TDD + Quality Gate + doc-sync rule
6. **Back-link exact issue numbers:** Replace `TBD` in the RFC's Ticket Breakdown table with `[#N](https://github.com/Vlad2000Andrei/trip-planner/issues/N)`, and add matching checklist entries under the right milestone in [`docs/05-roadmap-and-status.md`](../../../docs/05-roadmap-and-status.md). Commit these doc updates on a feature branch and open a small PR into `main` (**never push directly to `main`**).

## Verification

- Run `gh issue list -R Vlad2000Andrei/trip-planner --limit 50` and verify every created ticket is assigned to the right milestone, labels, and dependencies.
- Confirm no temporary body files were left inside the repository (`git status -u`).
- Next stage: pick up an unblocked issue with `develop-github-issue`.
