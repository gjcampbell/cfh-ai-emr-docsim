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

The language model may propose schema-valid scheduling and occurrence changes, but it cannot replace
the selected typed implementation or invent clinical facts. If no implementation matches a saved
profile, authoring fails explicitly instead of substituting a nearby patient.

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
- Other free-form patient profiles remain proposals until a typed implementation is added.
