# HolaThere Implementation Plan

_Version: 0.1 | Status: Pending spec acceptance | Last Updated: 2026-10-17_

This file is the execution plan. It is not authorized for coding while `specs/specs.md` is **Draft**.

Atomic tasks, exact file lists, and wave briefs are written after a person accepts the spec. The traceability map in `specs/specs.md` §15 is the input to that plan. No task in this file may start before that acceptance.

## Why this file is incomplete on purpose

The spec is still a draft. Task briefs written against unconfirmed draft defaults (session length, introduction length, ban-lift evaluation) would freeze those defaults into code.

## Wave outline to fill after acceptance

| Wave | Name | Spec sections that feed it | Gate |
|------|------|----------------------------|------|
| 0 | Foundations | Contracts in `specs/contracts/` | Contracts reviewed, no feature code |
| 1 | Domain | §5 FR-001–FR-003, FR-013, §7 | Profile, guidelines, and CEFR module tests pass |
| 2 | Queue and call | §5 FR-004–FR-011 | One-to-one loop works on staging |
| 3 | Admin, iteration 1 | §5 FR-012 | Admin can approve a certificate and edit guidelines |
| 4 | Iteration 2 behaviour | §5 FR-014–FR-024 | Weight, report retention, blocks, friends, groups |
| 5 | Evaluation | §6, §8 | Scenario catalog passes |
| 6 | Production readiness | §11 | Staging deploy, CI, and the pre-release gate |

<!-- TODO: per-task briefs after spec status moves from Draft to Accepted. -->
