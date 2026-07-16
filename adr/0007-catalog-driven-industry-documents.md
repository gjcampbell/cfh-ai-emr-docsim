# ADR 0007: Catalog-driven industry documents share one semantic AST and renderer

- Status: Accepted
- Date: 2026-07-16

## Decision

Represent industry expansion as a versioned 17-family taxonomy plus complete document definitions.
Each definition records care settings, programs, specialties, LOINC, candidate C-CDA and FHIR R4
mappings, authors, workflow triggers, sections, fields, cardinalities, terminology bindings, status,
signature and amendment rules, dependencies, timing, render variants, export states, and fixture IDs.

`DocumentAst.documentType` is a catalog-resolved stable string rather than a centrally enumerated
post-acute type. Scenario contracts remain intentionally limited to the controlled post-acute
patient world. New industry fixtures materialize directly from definitions and use the existing
semantic AST and PDF provider; they do not add clinical facts to the patient ledger.

LOINC and structured-export mappings are catalog metadata. A mapping marked
`mapped-not-yet-emitted` is not an export-conformance claim; FHIR R4 and C-CDA emission and
round-trip validation remain Phase 5 work.

## Consequences

- New document families no longer require patient-world or renderer-provider changes.
- Every Phase 4 type has positive, negative, incomplete, and amended edge fixtures.
- Definition validation is independent of JSON-schema validation and reports stable error codes.
- Coverage reports expose all matrix axes and missing families, exports, and profiles explicitly.
- Generic PDF fixtures claim only a generic industry presentation and remain synthetic-only,
  controlled examples rather than clinically approved forms.
