---
name: peer-review
description: >-
  Use this skill to run an independent agent peer review in trip-planner using a
  separate Gemini Hydrogen agent (or equivalent mid-tier model, not top-of-the-line)
  — either Mode A (Plan Review before coding) or Mode B (fresh Code Review before merging a PR).
---

# Agent Peer Review (`Gemini Hydrogen` / Mid-Tier)

Run an unbiased peer review using a **separate reviewer agent** before writing code (**Mode A: Plan Review**) and again with a **brand-new** reviewer agent before merging any Pull Request (**Mode B: Code Review**).

## Core Rules

1. **Separate Mid-Tier Reviewer:** Always spawn a **separate reviewer agent** pinned to **Gemini Hydrogen** (`gemini-4-hydrogen-medium` or `gemini-4-hydrogen-high`) when available. If unavailable, use an **equivalent mid-tier model** (e.g., Claude Sonnet mid-tier) — **never** default to top-of-the-line flagship models (e.g., Neon / Opus) for routine review passes.
2. **Freshness (No Confirmation Bias):** **Mode B (Code Review) MUST spawn a brand-new reviewer agent.** Never reuse the Mode A Plan Review agent or thread.
3. **PowerShell-safe files:** When invoking `bb` CLI, write every prompt and reply to a temporary markdown file **outside the repository** and pass `--prompt-file` / `--message-file`. Never inline multi-line markdown with backticks on the CLI.

## Spawning Options

**Option 1 — Antigravity `swarm` (preferred when available):**
Check `swarm(action="models")` first to confirm `gemini-4-hydrogen-high` (or `-medium`) is available and has quota:
```text
# Mode A: Plan Review
swarm(action="add", name="plan-reviewer", model="gemini-4-hydrogen-high", workspace="inherit", brief="...")

# Mode B: Fresh Code Review (brand-new agent, never reuse plan-reviewer)
swarm(action="add", name="code-reviewer", model="gemini-4-hydrogen-high", workspace="inherit", brief="...")

# Clean up after APPROVED
swarm(action="kill", name="<reviewer-name>")
```

**Option 2 — BB CLI thread:**
```powershell
bb thread spawn --parent-self --project $env:BB_PROJECT_ID --environment $env:BB_ENVIRONMENT_ID `
  --model gemini-4-hydrogen-high --title "<Plan|Code> review: #<N>" --prompt-file <prompt.md>

# Continue back-and-forth until explicit APPROVED
bb thread tell <reviewer-thread-id> --message-file <reply.md>
```

## Mode A — Plan Review (Before Coding)

Share issue `#N`, linked `FR-XX` / `RFC-XXXX`, and the concrete implementation + TDD plan (files, edge cases, Unit/Component/Integration tests, and estimated LOC). Ask the reviewer to check:
- Alignment with `FR-XX`, `RFC-XXXX`, and `AGENTS.md` guardrails
- Missing edge cases, error handling, or migration/checksum safety issues
- Completeness of the Unit / Component / Integration TDD test plan
- PR size budget (**≤ 700 LOC target**, **< 1,000 LOC hard cap**, excl. lockfiles)

Revise the plan and reply until the reviewer explicitly responds **`APPROVED`**. Do **not** write implementation code before plan approval.

## Mode B — Code Review (Before Merging PR)

Spawn a **new** reviewer agent and share:
- PR number/URL, issue `#N`, linked `FR-XX` / `RFC-XXXX`
- Full diff command (`git diff origin/main...HEAD`) and summary of changed lines
- Complete test and runtime verification output
- *Tip for swarm reviewers without interactive shell approval:* export `git diff origin/main...HEAD`, `--shortstat`, `gh pr view`, and test output into a temporary markdown review packet **outside the repository** so the reviewer can inspect everything via `read_file`.

Ask for an adversarial review covering:
- Logic bugs, edge cases, error handling, and security/data-loss risks
- SQLite pragma/FK/migration immutability compliance
- TDD coverage across Unit, Component, and Integration layers (and thorough runtime/smoke testing evidence)
- Documentation sync (`docs/05-roadmap-and-status.md`, `04-data-model-and-api.md`, `02-interfaces-and-ux.md`) and PR size budget

For every valid finding: fix it (**write a failing regression test first** for any bug), re-run the full test suite and quality gates, push the fix to the feature branch, and reply to the reviewer. Repeat until the reviewer explicitly responds **`APPROVED`** with zero unresolved blockers.

## Deadlock Guardrail

If implementer and reviewer have not reached `APPROVED` after **3 back-and-forth rounds** due to genuine product or architectural ambiguity, pause and escalate the disagreement to the user instead of forcing a merge.
