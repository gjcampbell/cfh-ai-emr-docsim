# ADR 0004: Longitudinal quality obligations use the existing record-state pipeline

- Status: Accepted
- Date: 2026-07-16

## Decision

Represent Phase 2 allergy, authentication, interdisciplinary, timing, and transition controls as
typed `quality-obligation` facts on dedicated record surfaces. Scenario document obligations select
the longitudinal projections. The established mutation, correction, evidence, rendering, and bundle
contracts remain authoritative.

Local IDs `ALL-001`, `SIG-001`, `IDT-001`, `TMP-001`, and `DIS-001` are synthetic platform rule IDs.
They are not presented as copied or inferred proprietary rules.

## Consequences

- The verified four-document slice remains backward-compatible and exact.
- Cross-discipline knowledge asymmetry and temporal obligations are machine-checkable.
- All 21 post-acute document types can use one semantic AST and PDF provider.
- Generic lifecycle documents do not claim OASIS, HOPE, vendor, or clinical fidelity beyond their
  controlled fixture status.
- Phase 2 release remains blocked until qualified clinical and visual reviewers approve goldens.
