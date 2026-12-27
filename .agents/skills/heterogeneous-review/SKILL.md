---
name: heterogeneous-review
description: >-
  Use this skill to run an independent heterogeneous peer review in trip-planner
  using a different provider/model family via bb thread spawn — either Mode A
  (Plan Review before coding) or Mode B (fresh Code Review before merging a PR).
---

# Heterogeneous Agent Peer Review

Run an unbiased, cross-model peer review before writing code (**Mode A: Plan Review**) and again with a **brand-new** reviewer thread before merging any Pull Request (**Mode B: Code Review**).

## Core Rules

1. **Heterogeneity:** Pick a **different provider/model family** than the implementing agent (`bb provider list` / `bb provider models`). If only one provider is available, use a different model or a fresh independent thread and note why in the PR.
2. **Freshness (no anchored bias):** **Mode B (Code Review) MUST spawn a brand-new reviewer thread.** Never reuse the Mode A Plan Review thread.
3. **PowerShell-safe prompts:** Write every prompt and reply to a temporary markdown file **outside the repository** and pass `--prompt-file` / `--message-file` to `bb`. Never inline multi-line markdown with backticks on the CLI.

## BB Invocation Pattern

```powershell
# Spawn reviewer thread (Mode A or a brand-new thread for Mode B)
bb thread spawn --parent-self --project $env:BB_PROJECT_ID --environment $env:BB_ENVIRONMENT_ID `
  --provider <other-provider> --title "<Plan|Code> review: #<N>" --prompt-file <prompt.md>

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

Spawn a **new** heterogeneous reviewer thread and share:
- PR number/URL, issue `#N`, linked `FR-XX` / `RFC-XXXX`
- Full diff command (`git diff main...HEAD`) and summary of changed lines
- Complete test and runtime verification output

Ask for an adversarial review covering:
- Logic bugs, edge cases, error handling, and security/data-loss risks
- SQLite pragma/FK/migration immutability compliance
- TDD coverage across Unit, Component, and Integration layers (and thorough runtime/smoke testing evidence)
- Documentation sync (`docs/05-roadmap-and-status.md`, `04-data-model-and-api.md`, `02-interfaces-and-ux.md`) and PR size budget

For every valid finding: fix it (**write a failing regression test first** for any bug), re-run the full test suite and quality gates, push the fix to the feature branch, and reply to the reviewer. Repeat until the reviewer explicitly responds **`APPROVED`** with zero unresolved blockers.

## Deadlock Guardrail

If implementer and reviewer have not reached `APPROVED` after **3 back-and-forth rounds** due to genuine product or architectural ambiguity, pause and escalate the disagreement to the user instead of forcing a merge.
