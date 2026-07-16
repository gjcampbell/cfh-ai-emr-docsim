# ADR 0008: Project structured standards from the controlled ledger

## Status

Accepted for the Phase 5 automated interoperability slice.

## Context

The platform must emit computable records without turning FHIR or C-CDA into its domain model.
Structured outputs must retain the same clinical state, document surface, synthetic controls, and
provenance as PDF and canonical JSON. Proprietary formats additionally require a versioned public,
licensed, or customer-authorized specification.

## Decision

Create a pure `structured-export` bounded context. It consumes `CaseLedger`, `VariantRecord`, and
`DocumentAst` and emits:

- a FHIR R4 document `Bundle` per document, with `Composition` first, contained references,
  `DocumentReference`, `Provenance`, and resource projections supported by the current ledger;
- selected C-CDA R2.1 Care Plan, Progress Note, Consultation Note, and History and Physical
  documents when a document type has an approved mapping;
- a normalized document-surface round trip and cross-surface validation report;
- explicit resource, document-template, external-validator, and proprietary-authorization gaps.

Every FHIR resource carries the repository synthetic security label. C-CDA contains an explicit
synthetic-data notice. Run bundles persist strict, enveloped JSON, raw C-CDA XML with a byte hash,
stage lineage, and a validation gate that also checks PDF-visible content against `DocumentAst`.

The configured targets are FHIR R4 and C-CDA R2.1. The repository validator is a strict controlled
profile over the emitted subset. It does not claim certification by the external HL7 FHIR validator
or the full C-CDA Schematron distribution; those remain explicit gaps.

Define a proprietary structured-export provider port and a strict authorization record. No
proprietary adapter is created or invoked until its adapter ID, product/version, fidelity level,
authority type, and source artifacts pass the authorization gate.

## Consequences

The ledger remains the source of truth, and standards stay replaceable adapters. Positive,
negative, and repaired variants can be exported without losing intentional record-state mistakes.
FHIR, emitted C-CDA, PDF, and AST discrepancies fail the run bundle. Resource types unsupported by
the current source model are reported rather than fabricated.

The first authorized vendor adapter and external HL7 validation cannot be completed from repository
authority alone. Adding either requires a versioned authority/toolchain artifact and a separate
reviewed change.

## Standards sources

- HL7 FHIR R4 Composition: https://hl7.org/fhir/R4/composition.html
- HL7 FHIR R4 DocumentReference: https://hl7.org/fhir/R4/documentreference.html
- HL7 C-CDA R2.1 publication: https://build.fhir.org/ig/HL7/CDA-ccda-2.1-sd/
- HL7 C-CDA Care Plan: https://build.fhir.org/ig/HL7/CDA-ccda-2.1-sd/StructureDefinition-CarePlan.html
- HL7 C-CDA Progress Note: https://build.fhir.org/ig/HL7/CDA-ccda-2.1-sd/StructureDefinition-ProgressNote.html
- HL7 C-CDA Consultation Note: https://build.fhir.org/ig/HL7/CDA-ccda-2.1-sd/StructureDefinition-ConsultationNote.html
