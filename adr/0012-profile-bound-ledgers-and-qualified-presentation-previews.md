# ADR 0012: Profile-bound ledgers and qualified presentation previews

## Status

Accepted.

This supersedes the candidate-generation rejection in ADR 0006 and the patient-world limitation in
ADR 0007 only for the controls and typed polytrauma implementation described below.

## Context

Generation Studio originally paired every saved patient-profile proposal with the nearest maintained
scenario. That made unsupported document obligations visible, but it could also expose an unrelated
patient archetype as a hidden clinical baseline and add a program-wide document packet that the
author never selected. Separately, public-evidence vendor-inspired presentation profiles could be
validated but not previewed through the only UI where their output could be inspected.

The industry catalog already owns complete definitions for 13 ambulatory, acute, surgical,
diagnostic, rehabilitation, and behavioral-health document types. Their standalone fixtures did not
connect those definitions to a patient ledger.

## Decision

A saved profile may drive generation only through a named typed clinical implementation. The first
such implementation is the working-age motor-vehicle polytrauma continuum. It supplies controlled
ledger facts for the 13 industry types and uses the existing ledger-backed chaplain composer. The
scenario includes exactly the profile-selected document set. A QA failure target is available only
when its comparison document is selected; an IDT care plan is not a universal home-health
dependency.

Generation Studio treats implementation binding as internal. Profile creation accepts a memorable
name and optional plain-language description. A schema-constrained Codex task authors a complete
canonical clinical definition: program, primary condition, demographics, document obligations,
medications, orders, care-plan problems, and dense assessment findings. The API validates clinical
quantity ranges, PRN consistency, program/document compatibility, uniqueness, and material
difference from existing definitions before assigning a content-derived internal archetype ID and
persisting the immediately usable profile. Patient profiles have no review/publication lifecycle.
Stable IDs and revisions remain internal persistence and traceability details, not authoring fields.

The authored definition becomes part of the immutable scenario snapshot and is materialized into
typed ledger facts before document composition. Later language-model and rendering stages cannot
replace it or invent clinical facts. The compiler checks that the content-derived identifier,
program, demographics, duration, and selected documents still match the embedded definition.

Generation Studio renders the scenario schema as synchronized Form and JSON views. Both edit the
same scenario value and both remain subject to server schema and compiler validation.

An evidence-backed `vendor-inspired` profile with
`allowedUse: synthetic-test-artifacts-only` may be selected for a clearly labeled synthetic preview
while its independent legal review remains pending. This does not grant publication, compatibility,
or pixel-accuracy status. `vendor-compatible` and `pixel-accurate` profiles still require approved
legal review and publication.

When public evidence does not establish printed colors or layout, a candidate uses one of a closed
set of application-owned synthetic comparison themes. The theme is hashed with the profile and shown
with an on-document disclosure that it is not evidence of vendor appearance. Evidence-backed vendor
properties and synthetic theme styling remain distinguishable in the applied presentation artifact.

## Consequences

- Profile document selections are authoritative; compiler release bundles no longer add unrelated
  supporting documents.
- Acute and ambulatory generated documents carry exact source fact IDs and validate against their
  catalog section/field contracts.
- Recurrent industry documents remain occurrence-addressable and immutable, although later
  occurrences reuse the latest eligible controlled section fact until a newer fact exists.
- The UI can inspect candidate presentation output before publication without weakening the
  evidence, watermark, unknown-property fallback, or compatibility-claim controls.
- Generic, banded, and sidebar comparison themes make profile selection visible without inventing a
  proprietary color, logo, or layout claim.
- Free-form patient requests can create new schema-bounded clinical pathways without exposing
  archetype configuration to the user. Exact primary-condition duplication and materially similar
  saved profiles are rejected; originality remains a constrained authoring goal, not a claim of
  clinical approval.
