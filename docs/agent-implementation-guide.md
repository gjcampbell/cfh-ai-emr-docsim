# Synthetic EMR Factory
## Agent Implementation Guide for a Patient-Centered, Vendor-Shaped Synthetic Clinical Record Platform

**Status:** proposed standalone project architecture and delivery plan  
**Primary consumer:** coding agents and the engineers supervising them  
**Initial output:** reproducible multi-document PDF chart bundles  
**Later outputs:** canonical JSON, FHIR, C-CDA, authorized vendor-specific structured exports, page images, scanned-document simulations, and DICOM-compatible synthetic imaging assets  
**Initial LLM adapter:** Codex CLI, behind a vendor-independent abstraction

---

# 1. Executive directive

Build a **synthetic clinical world simulator and document factory**, not an LLM prompt that writes plausible notes.

The platform must first construct a typed, temporal, internally consistent model of a patient, care episode, staff, encounters, orders, observations, medications, plans, communications, and workflow state. It must then deliberately introduce known mistakes through a versioned mutation system. Documents are produced from that state through document-family definitions and optional vendor profiles. PDF, FHIR, C-CDA, proprietary exports, and images are projections of the same source ledger.

The platform must always know:

1. What is clinically true in the simulated world.
2. What each staff member could observe or know at a point in time.
3. What should have been documented.
4. What was actually documented.
5. Which mistakes were intentional.
6. Which mistakes were later corrected, partially corrected, or left unresolved.
7. Which QA rules should detect each mistake.
8. Which exact artifacts and evidence spans manifest the mistake.

The first useful milestone is not “generate a PDF.” It is:

> Given one seed and one scenario specification, generate a reproducible valid patient-centered base chart packet containing a visit note, medication profile, active orders, and plan of care; then, only when explicitly requested, derive one immutable custom variant that manifests selected `MED-001`, `ORD-001`, and/or `POC-001` failures and emits an evidence-backed expected-findings ledger that a QA system can evaluate.

---

# 2. Project-context alignment

The supplied Careficient materials establish the immediate QA need:

- Cross-document comparison is central: referral to admission, assessment to care plan, visit note to medication profile, visit note to orders, discipline to discipline, recertification to prior trends, and closure documentation to the full record.
- The rule workbook represents rules as source, trigger, comparison target, expected condition, alert condition, severity, role, workflow action, and billing/survey/ADR impact.
- The record inventory includes home-health and hospice assessments, routine and PRN visits, therapy, social work, chaplain, IDG/IDT, orders, medications, care plans, recertification, discharge, death, and non-visit records.
- The existing AI-QA implementation plan already favors a modular monolith, provider abstractions, strict schemas, immutable artifacts, versioned run bundles, and Codex CLI as the first local AI adapter.

This project should reuse those engineering conventions where they are sound, but remain a **separate standalone repository** with its own domain model and release lifecycle.

The generator must be broader than the supplied post-acute rule list. Home health and hospice are the first vertical slice because they directly exercise the current QA rules, but the document catalog must be based on healthcare-industry document families and standards rather than one product’s forms.

---

# 3. Scope

## 3.1 In scope

The target platform must support:

- Longitudinal synthetic patient profiles.
- Multiple care settings and episodes.
- Simulated healthcare organizations, locations, practitioners, clinicians, aides, therapists, social workers, chaplains, coders, schedulers, billers, and other staff.
- Staff-specific knowledge, style, workload, diligence, and correction behavior.
- Industry document families and care-setting-specific document types.
- Versioned vendor profiles based on lawful, traceable evidence.
- Clean, erroneous, partially corrected, and fully corrected chart variants.
- Intentional cross-document inconsistencies and workflow omissions.
- Deterministic PDF generation.
- Canonical JSON and expected-QA output from the first release.
- Later FHIR, C-CDA, proprietary structured adapters, rasterized/scanned variants, and DICOM-related outputs.
- Batch generation, coverage planning, and evaluation reporting.
- Complete provenance, reproducibility, and auditability.

## 3.2 Explicit non-goals

The system must not:

- Diagnose or treat real patients.
- Generate content for direct clinical use.
- require production PHI.
- Treat LLM prose as ground truth.
- Claim exact vendor fidelity without evidence and authorization.
- Copy proprietary logos, screenshots, or trade dress by default.
- Invent proprietary file formats or imply vendor compatibility that has not been validated.
- Use a real chart as a template unless its use, de-identification, and licensing have been explicitly approved.
- Let an LLM silently create, remove, or repair mistakes outside the mistake ledger.
- Hide a planned error in prompt text that is not represented in structured artifacts.

---

# 4. Non-negotiable architectural principles

## 4.1 The patient world is the source of truth

The source of truth is a typed **case ledger**, not a PDF and not an LLM conversation.

A case ledger contains:

- Patient identity and demographics.
- Clinical conditions and trajectories.
- Allergies.
- Medication lifecycle.
- Orders and effective periods.
- Observations and assessments.
- Encounters and care transitions.
- Care plans, problems, goals, and interventions.
- Staff assignments and communications.
- Regulatory and workflow events.
- Document obligations.
- Intentional mistakes.
- Corrections and supersession relationships.

All generated artifacts must be traceable to this ledger.

## 4.2 Separate clinical reality from documentation reality

A robust simulator requires at least six layers of state:

```text
Clinical reality
    What is true about the simulated patient at a point in time

Observable reality
    What could be perceived or measured during a particular encounter

Actor knowledge
    What a particular staff member knows, has read, or has been told

Expected documentation
    What that actor should document under the scenario and workflow

Actual record state
    What was actually entered into notes, profiles, orders, plans, and forms

Rendered/exported artifact
    The PDF, image, FHIR resource, CDA document, or proprietary record emitted
```

Mistakes may occur between any adjacent layers. Examples:

- The patient started a medication, but the nurse did not know yet.
- The nurse knew, but omitted it from the note.
- The note mentioned it, but the medication profile was not updated.
- The order existed, but the rendered export omitted the order page.
- The care plan was corrected later, but an older PDF remained in the packet.

This layered model is required for realistic and explainable inconsistencies.

## 4.3 PDF is a projection

The PDF renderer consumes a validated `DocumentInstance` or `DocumentAst`. It must not be the place where clinical facts are invented.

## 4.4 Mistakes are typed mutations

Every intentional error must be represented by a typed `MistakeInstance` with:

- Mutation type.
- Target rule or QA concept.
- Actor or system cause.
- Introduction time.
- Affected record surfaces.
- Expected evidence.
- Intended severity.
- Expected correction path.
- Whether the error remains active at each point in time.

## 4.5 LLMs propose and realize; deterministic code governs

LLMs may propose a profile, realize narrative language, summarize research, or express a prescribed mistake naturally. Deterministic code must own:

- Identifiers.
- Dates and temporal relations.
- Numeric values.
- Medication dose/unit/route/frequency.
- Orders and effective periods.
- Document obligations.
- Referential integrity.
- Mutation selection.
- Expected QA results.
- Output schemas.
- Final validation.

## 4.6 Reproducibility is a product feature

The same:

- scenario specification,
- seed,
- catalog versions,
- vendor-profile version,
- prompt-template versions,
- provider/model configuration, and
- renderer version

must produce semantically identical ledgers and, where the provider supports deterministic output, byte-identical or normalized-equivalent outputs.

## 4.7 Vendor fidelity is evidence-gated

“Vendor-shaped” output must be governed by fidelity levels:

```text
Generic industry profile
    Standard healthcare document conventions; no vendor-specific claims

Vendor-inspired profile
    Publicly evidenced labels and structural patterns; no copied logos or proprietary assets

Vendor-compatible profile
    Validated against licensed/public export specifications or customer-authorized samples

Pixel-accurate replica
    Requires explicit legal approval and authorized reference artifacts
```

The default is generic or vendor-inspired, never an unqualified claim of identity.

---

# 5. Architectural position

Use a vendor-independent central engine with adapters around it.

```text
Scenario Specification
        │
        ▼
Scenario Compiler
        │
        ▼
Patient World + Episode Timeline
        │
        ├── Staff roster and actor knowledge snapshots
        ├── Document obligations
        └── Clean expected record state
        │
        ▼
Mistake Planner and Mutation Engine
        │
        ├── Actual record state
        ├── Correction trajectory
        └── Expected QA ledger
        │
        ▼
Document Composition Engine
        │
        ├── Industry document definitions
        └── Vendor profile
        │
        ▼
Output Providers
        ├── PDF
        ├── Canonical JSON
        ├── FHIR document bundle
        ├── C-CDA
        ├── Authorized proprietary export
        ├── Page images / scanned variants
        └── DICOM / imaging outputs
```

Start as a **modular monolith with worker processes**. Preserve bounded-context and provider boundaries as if they could later be separated, but do not introduce microservice deployment complexity before it is needed.

---

# 6. End-to-end generation pipeline

```text
scenario-validate
    ↓
catalog-resolve
    ↓
patient-profile-propose
    ↓
patient-profile-constrain-and-finalize
    ↓
episode-plan
    ↓
timeline-generate
    ↓
staff-roster-generate
    ↓
actor-knowledge-snapshot
    ↓
document-obligation-plan
    ↓
clean-record-materialize
    ↓
mistake-plan
    ↓
record-mutate
    ↓
correction-trajectory-materialize
    ↓
document-compose
    ↓
narrative-realize
    ↓
semantic-validate
    ↓
vendor-profile-apply
    ↓
render-pdf
    ↓
render-validate
    ↓
structured-export
    ↓
expected-qa-compose
    ↓
run-bundle-export
```

Every stage must be:

- independently executable;
- idempotent;
- resumable;
- schema validated;
- content hashed;
- versioned;
- inspectable;
- safe to retry; and
- represented by a `StageExecutionManifest`.

A failed stage must never overwrite a prior valid output.

---

# 7. Bounded contexts

## 7.1 Catalog and Terminology

Owns industry taxonomies, code systems, document definitions, clinical archetypes, and versioned reference data.

Core concepts:

- `DocumentFamily`
- `DocumentDefinition`
- `DocumentSectionDefinition`
- `ClinicalArchetype`
- `CareSettingDefinition`
- `WorkflowDefinition`
- `TerminologyConcept`
- `TerminologyBinding`
- `CatalogRelease`

Responsibilities:

- Maintain document-family taxonomy.
- Map document types to LOINC document ontology where possible.
- Maintain care-setting and workflow vocabulary.
- Manage terminology packages and licenses.
- Validate catalog references and effective dates.

## 7.2 Research Evidence

Owns source capture and synthesis for standards, vendor profiles, and regulatory forms.

Core concepts:

- `ResearchSource`
- `ResearchSnapshot`
- `EvidenceClaim`
- `EvidenceCitation`
- `ResearchTask`
- `ProfileEvidenceSet`

Responsibilities:

- Capture official public documentation and authorized artifacts.
- Record retrieval date, source URL, hash, and license/terms notes.
- Extract candidate facts through an LLM.
- Require evidence for every vendor-profile property.
- Mark unknowns rather than guessing.

## 7.3 Scenario Design

Owns the user-authored blueprint for a generation run.

Core concepts:

- `ScenarioSpecification`
- `ScenarioId`
- `GenerationSeed`
- `CoverageTarget`
- `OutputRequest`
- `VariationPlan`

Responsibilities:

- Validate requested care setting, document families, vendor profile, error mix, and outputs.
- Expand high-level requests into an executable generation plan.
- Calculate deterministic sub-seeds per stage and artifact.

## 7.4 Patient World

Owns the simulated patient and underlying clinical reality.

Core concepts:

- `SyntheticPatient`
- `DemographicProfile`
- `ConditionTrajectory`
- `AllergyState`
- `MedicationLifecycle`
- `FunctionalStatusTrajectory`
- `SymptomTrajectory`
- `SocialContext`
- `CaregiverContext`
- `ClinicalRealitySnapshot`

## 7.5 Episode and Timeline

Owns encounters, care transitions, events, effective periods, and obligations.

Core concepts:

- `CareEpisode`
- `Encounter`
- `ClinicalEvent`
- `WorkflowEvent`
- `TemporalPeriod`
- `DocumentObligation`
- `OrderObligation`
- `ReviewDeadline`

## 7.6 Staff Simulation

Owns actor personas, permissions, knowledge, style, and work conditions.

Core concepts:

- `StaffActor`
- `ActorRole`
- `ActorCapability`
- `ActorKnowledgeSnapshot`
- `DocumentationStyleProfile`
- `WorkloadProfile`
- `CorrectionBehaviorProfile`
- `CommunicationEvent`

## 7.7 Record State

Owns the clean expected record and the actual record after mutations.

Core concepts:

- `ExpectedRecordState`
- `ActualRecordState`
- `RecordFact`
- `RecordSurface`
- `SourceAuthority`
- `RecordVersion`
- `SupersessionRelationship`

Record surfaces include:

- Narrative notes.
- Medication profile.
- Allergy profile.
- Diagnosis profile.
- Active orders.
- Care plan.
- DME/supply profile.
- Scheduling/frequency.
- Assessment form.
- Signature and status fields.
- Interdisciplinary summary.

## 7.8 Mistakes and Corrections

Owns intentional defects and their lifecycle.

Core concepts:

- `MistakeDefinition`
- `MistakePlan`
- `MistakeInstance`
- `MutationOperator`
- `CorrectionPlan`
- `CorrectionEvent`
- `ExpectedQaFinding`

## 7.9 Document Composition

Owns semantic document instances before rendering.

Core concepts:

- `DocumentInstance`
- `DocumentAst`
- `DocumentSection`
- `DocumentField`
- `DocumentTable`
- `DocumentSignature`
- `DocumentStatus`
- `Addendum`
- `EvidenceAnchor`

## 7.10 Vendor Profiles

Owns product-specific naming, form structure, layout tokens, status vocabulary, and export mappings.

Core concepts:

- `VendorProfile`
- `VendorProfileVersion`
- `VendorDocumentProfile`
- `VendorFieldMapping`
- `VendorLayoutProfile`
- `VendorExportProfile`
- `FidelityLevel`
- `EvidenceConfidence`

## 7.11 Rendering

Owns PDF, page images, scanner simulation, and visual validation.

Core concepts:

- `RenderJob`
- `RenderProfile`
- `RenderedArtifact`
- `PageImage`
- `VisualValidationReport`
- `ScannerArtifactPlan`

## 7.12 Structured Export

Owns canonical JSON, FHIR, C-CDA, and authorized proprietary outputs.

Core concepts:

- `ExportJob`
- `ExportProfile`
- `ExportArtifact`
- `RoundTripValidationReport`

## 7.13 Evaluation and Run Bundles

Owns expected outputs, coverage, metrics, and complete run packaging.

Core concepts:

- `GenerationRun`
- `CoverageMatrix`
- `ValidationResult`
- `ExpectedQaLedger`
- `GenerationRunBundle`
- `RegressionComparison`

## 7.14 Provider Management

Owns implementation metadata and capabilities for LLM, research, storage, rendering, terminology, and export providers.

---

# 8. Canonical clinical model

Do not use FHIR resources directly as domain entities. FHIR is an important interchange target, but the simulator requires state distinctions and workflow causality that should remain platform-owned.

## 8.1 Core entities

The canonical model should include at least:

- Patient.
- Related person/caregiver.
- Organization, branch, facility, and location.
- Practitioner and staff actor.
- Coverage and benefit context.
- Referral.
- Episode of care.
- Encounter and visit.
- Condition/problem.
- Allergy/intolerance.
- Observation and assessment response.
- Medication concept.
- Medication request/order.
- Medication administration/use statement.
- Procedure and intervention.
- Service request.
- Clinical order.
- Care plan.
- Care-plan problem.
- Goal.
- Intervention.
- Task.
- Communication.
- Consent/election/directive.
- Device/DME/supply.
- Specimen, diagnostic report, and result.
- Imaging study and report.
- Document instance and document relationship.
- Signature/attestation.
- Claim/coding context when requested.

## 8.2 Required temporal fields

Every clinically meaningful object must support applicable forms of:

- Occurrence time.
- Encounter time.
- Authored time.
- Entered time.
- Signed time.
- Effective start.
- Effective end.
- Recorded time.
- Source-system update time.
- Correction time.
- Superseded time.
- Extraction/generation time.

## 8.3 Required epistemic fields

Each fact must support:

- `truthStatus`: true, false, uncertain, simulated-not-observable.
- `knowledgeStatus`: known, unknown, suspected, communicated, unread.
- `recordStatus`: documented, omitted, conflicting, stale, corrected, superseded.
- `authorityType`: order, profile, assessment, narrative, patient report, caregiver report, imported record, inference.
- `confidence`: deterministic, high, medium, low.
- `evidenceReferences`.

## 8.4 Numeric safety

Clinical numbers must be value objects with units and allowed ranges. Examples:

- `MedicationDose`
- `BodyWeight`
- `BloodPressure`
- `OxygenSaturation`
- `WoundMeasurement`
- `PpsScore`
- `FastStage`
- `NyhaClass`
- `PainScore`

Never represent a dose as an untyped string in the domain layer.

---

# 9. Healthcare document-family taxonomy

Use an industry taxonomy derived from standards and real workflows. LOINC’s document ontology is particularly useful because it classifies documents by subject matter, author role, setting, type of service, and kind of document. C-CDA supplies widely used structured document templates. FHIR `Composition`, document `Bundle`, and `DocumentReference` supply exchange representations.

## 9.1 Top-level families

### A. Identity, registration, and administrative

- Patient registration.
- Demographics.
- Coverage/insurance.
- Guarantor.
- Emergency contacts.
- Consent to treat.
- Privacy acknowledgement.
- Release of information.
- Advance directives.
- Code status.
- Hospice election/revocation.
- Patient rights.

### B. Referral, intake, triage, and access

- Referral order.
- Referral packet.
- Intake assessment.
- Triage note.
- Transfer-center note.
- Preauthorization documentation.
- Preoperative intake.
- Home-health referral/F2F linkage.

### C. History and assessment

- History and physical.
- Comprehensive assessment.
- Nursing assessment.
- Problem-oriented assessment.
- Review of systems.
- Functional assessment.
- Cognitive assessment.
- Psychosocial assessment.
- Spiritual assessment.
- Nutrition assessment.
- Wound assessment.
- Fall-risk assessment.
- Pain assessment.
- OASIS.
- HOPE.
- Behavioral-health assessment.

### D. Encounter and progress documentation

- Ambulatory progress note.
- Inpatient progress note.
- ED note.
- Nursing visit note.
- Aide note.
- Therapy visit note.
- Social-work note.
- Chaplain note.
- Case-management note.
- Telephone/on-call/portal note.
- Critical-care note.
- Daily rounding note.

### E. Orders, plans, and instructions

- Physician order.
- Medication order.
- Treatment order.
- Lab/imaging order.
- Therapy order.
- DME/supply order.
- Plan of care.
- Care pathway.
- Nursing care plan.
- Discharge instructions.
- Patient education plan.

### F. Medication and allergy

- Medication profile.
- Medication reconciliation.
- Medication administration record.
- eMAR.
- Infusion record.
- Controlled-substance record.
- Pharmacy communication.
- Allergy profile.
- Adverse-reaction note.

### G. Laboratory and pathology

- Lab result report.
- Microbiology report.
- Pathology report.
- Cytology report.
- Molecular/genomic report.
- Blood-bank/transfusion record.
- Point-of-care test record.

### H. Imaging and diagnostics

- Radiology report.
- Cardiology diagnostic report.
- ECG interpretation.
- Echocardiography report.
- Pulmonary-function report.
- Sleep-study report.
- DICOM study/series/instance.
- Diagnostic image attachment.

### I. Procedures, surgery, and anesthesia

- Procedure note.
- Operative note.
- Preoperative assessment.
- Anesthesia evaluation.
- Anesthesia record.
- Post-anesthesia note.
- Implant/device record.
- Sedation record.
- Procedure consent.

### J. Consultation and care coordination

- Consultation note.
- Referral note.
- Care-coordination note.
- Multidisciplinary conference.
- IDG/IDT note.
- Handoff.
- Transfer summary.
- Utilization review.
- Case conference.

### K. Rehabilitation and therapy

- PT/OT/SLP evaluation.
- Therapy plan.
- Treatment note.
- Progress/reassessment.
- Discharge summary.
- Equipment recommendation.

### L. Maternal, newborn, and pediatric

- Prenatal record.
- Labor and delivery note.
- Delivery summary.
- Newborn assessment.
- Growth/development record.
- Immunization record.

### M. Behavioral health and substance-use treatment

- Psychiatric evaluation.
- Therapy note.
- Mental-status examination.
- Safety plan.
- Treatment plan.
- Group note.
- Substance-use assessment.

### N. Post-acute, long-term, and home-based care

- Home-health SOC/ROC/recertification/discharge.
- Hospice admission/HOPE/HUV/recertification/death/bereavement.
- SNF assessment and progress.
- Long-term-care MDS-related documentation.
- Personal-care/aide records.
- Visit-frequency and supervisory records.

### O. Transition, closure, and summary

- Discharge summary.
- Transfer summary.
- Death/pronouncement note.
- Autopsy report.
- Revocation/live-discharge record.
- Episode summary.
- CCD/continuity-of-care document.

### P. Coding, billing, quality, and compliance

- Coding summary.
- Charge capture.
- Utilization review.
- Medical-necessity review.
- Claim-support packet.
- QA review.
- Incident report.
- Infection surveillance.
- QAPI/PIP artifact.

### Q. Patient-generated and device-originated

- Patient questionnaire.
- Patient-reported outcome.
- Home-monitoring log.
- Device observation report.
- Portal message.
- Uploaded external document.

## 9.2 Document definition contract

Every document type requires a versioned definition containing:

- Stable document type ID.
- Family.
- Care settings.
- Program and specialty applicability.
- LOINC document code when available.
- C-CDA template mapping when available.
- FHIR composition type/category mapping.
- Allowed author roles.
- Triggering workflow events.
- Required and optional sections.
- Required and optional fields.
- Cardinality.
- Terminology bindings.
- Status lifecycle.
- Signature/cosign requirements.
- Amendment/addendum behavior.
- Document dependencies.
- Timing rules.
- Render variants.
- Structured export mappings.
- Positive, negative, incomplete, and edge-case fixtures.

A new document type is not complete until its definition, validator, renderer, sample fixture, and tests exist.

---

# 10. Vendor-profile research system

## 10.1 Research sources

Prefer, in order:

1. Official vendor API documentation.
2. Official EHI export format documentation.
3. Official help-center and training documentation.
4. Official public PDFs and videos.
5. Customer-authorized exports, screenshots, and training materials.
6. Standards and regulator-published forms.
7. Reputable secondary sources only for discovery or corroboration.

ONC’s EHI export requirement is a useful discovery mechanism because certified products that store EHI must publish accessible documentation describing their export format. The research agent should capture those public specifications rather than infer proprietary schemas.

## 10.2 Research workflow

```text
research-task-create
    ↓
official-source-discover
    ↓
source-download-or-snapshot
    ↓
hash-and-license-note
    ↓
structured-fact-extract
    ↓
evidence-link
    ↓
profile-proposal
    ↓
human-or-policy-review
    ↓
profile-publish
```

## 10.3 Vendor profile schema

A `VendorProfile` should include:

- Vendor and product.
- Product version or observed date.
- Care setting and module.
- Fidelity level.
- Evidence confidence.
- Allowed use and restrictions.
- Workflow vocabulary.
- Record/document labels.
- Navigation-derived groupings, if evidenced.
- Header and footer fields.
- Patient banner fields.
- Identifier formats.
- Date/time conventions.
- Status vocabulary.
- Signature and cosign presentation.
- Section order.
- Table and field labels.
- Page numbering behavior.
- Print/export behavior.
- Structured export mappings.
- Supported attachment formats.
- Known unknowns.
- Evidence citations per property.

## 10.4 Legal and fidelity controls

- Never bundle vendor logos by default.
- Never copy proprietary screenshots into generated records.
- Never scrape authenticated portals without authorization.
- Never claim compatibility based only on a visual mockup.
- Separate public evidence from interpretation.
- Require a profile review gate before using `vendor-compatible` or `pixel-accurate` labels.
- Watermark all outputs as synthetic.

## 10.5 Initial profile priority

Start with:

1. `generic-post-acute-v1` for home health and hospice.
2. `generic-ambulatory-v1`.
3. `generic-inpatient-v1`.
4. A Careficient-shaped profile built only from authorized/public project evidence.
5. One major acute/ambulatory vendor profile based on official public EHI/FHIR documentation.
6. One post-acute vendor profile based on official help/training material.

The existing competitive product research and visual-asset catalog can seed the evidence registry, but the new project must revalidate source availability and usage rights.

---

# 11. Scenario specification

The user-facing input should be declarative YAML or JSON.

```yaml
schemaVersion: "1.0"
scenarioId: "HH-MED-001-ORD-001-POC-001-001"
seed: 20260716001
purpose: "qa-evaluation"
dataClassification: "synthetic"

patient:
  archetype: "older-adult-heart-failure-post-hospital"
  ageRange: [76, 84]
  sexAtBirth: "female"
  complexity: "moderate"
  socialContext:
    livingArrangement: "home-with-adult-child"
    caregiverAvailability: "evenings-and-weekends"

episode:
  program: "home-health"
  careSetting: "home"
  startDate: "2026-06-01"
  durationDays: 35
  workflow:
    - referral
    - start-of-care
    - routine-rn-visits
    - therapy-evaluation
    - change-in-condition
    - recertification-or-discharge

staff:
  - actorId: "rn-case-manager"
    role: "registered-nurse"
    experienceLevel: "intermediate"
    workload: "high"
    documentationStyle: "concise"
    correctionBehavior: "responds-after-qa-query"
  - actorId: "ordering-provider"
    role: "physician"
    documentationStyle: "brief"

documents:
  vendorProfile: "generic-post-acute-v1"
  include:
    - referral-summary
    - start-of-care-assessment
    - medication-profile
    - active-orders
    - plan-of-care
    - rn-visit-note
    - qa-correction-addendum

mistakes:
  - targetRule: "MED-001"
    mutation: "omit-active-medication-from-profile"
    introducedAt: "2026-06-10T10:00:00-05:00"
    repair:
      mode: "profile-update-plus-addendum"
      afterHours: 30
  - targetRule: "ORD-001"
    mutation: "document-treatment-without-active-order"
  - targetRule: "POC-001"
    mutation: "omit-new-symptom-from-care-plan"

variants:
  - positive
  - matched-negative
  - repaired
  - incomplete-packet
  - historical-distractor

outputs:
  formats:
    - canonical-json
    - pdf
    - expected-qa-ledger
  pdf:
    watermark: "SYNTHETIC - NOT FOR CLINICAL USE"
```

## 11.1 Scenario compilation

The compiler must:

- Resolve all catalog versions.
- Reject incompatible document/care-setting combinations.
- Allocate deterministic sub-seeds.
- Generate an explicit document obligation list.
- Validate that requested mistakes can be manifested in the requested document set.
- Detect impossible or mutually cancelling mistake combinations.
- Produce a `CompiledScenarioPlan` before any LLM call.

---

# 12. Patient and episode generation

## 12.1 Clinical archetypes

Use curated archetypes to constrain plausible trajectories. Examples:

- Heart failure after hospitalization.
- COPD with oxygen dependence.
- Postoperative joint replacement.
- Diabetes with wound care.
- Stroke with rehabilitation.
- Advanced dementia in hospice.
- Metastatic cancer with symptom escalation.
- Chronic kidney disease with medication complexity.

Each archetype must include:

- Inclusion constraints.
- Common comorbidities.
- Typical medications and contraindications.
- Expected observation ranges.
- Plausible events.
- Care-setting suitability.
- Document obligations.
- Invalid combinations.
- Terminology bindings.
- Clinical-review status and source provenance.

## 12.2 Generation sequence

1. Generate a structured patient proposal.
2. Apply deterministic demographic and clinical constraints.
3. Resolve terminology concepts.
4. Generate a time-indexed disease trajectory.
5. Generate encounters and workflow events.
6. Generate orders, medications, assessments, care plans, and communications.
7. Validate the clean expected record.
8. Freeze the clean ledger before introducing mistakes.

## 12.3 LLM role

The LLM may propose variation within constraints, such as:

- Plausible occupation and social details.
- Narrative symptom descriptions.
- Patient and caregiver preferences.
- Natural-language clinician observations.
- Noncritical contextual detail.

The LLM may not assign a dose, date, lab value, code, or clinical status that conflicts with the deterministic plan.

---

# 13. Staff simulation

Realistic documentation errors arise from roles, workflow, information access, and workload—not only random corruption.

## 13.1 Staff actor profile

Each actor should have:

- Role and discipline.
- License/certification category where relevant.
- Specialty.
- Experience level.
- Assignment and shift.
- Workload.
- Documentation timeliness.
- Attention to detail.
- Familiarity with the patient.
- Preferred note length.
- Use of templates and copy-forward.
- Abbreviation style.
- Escalation behavior.
- Communication responsiveness.
- Correction behavior.
- System permissions.
- Accessible record surfaces.

Do not encode demographic stereotypes. Behavior parameters are scenario controls, not assumptions about real groups.

## 13.2 Actor knowledge snapshots

Before an actor creates a document, materialize exactly what they know:

```text
Observed during this encounter
Previously documented facts they have read
Orders visible to them
Messages received
Messages not yet read
Imported records available
Profiles visible
Pending changes
Information outside their permissions
```

The narrative composer receives the actor knowledge snapshot, not the omniscient patient world.

## 13.3 Two-step narrative generation

Recommended approach:

1. Deterministic code produces a structured clean document draft.
2. The LLM realizes that draft in the actor’s voice without changing facts.
3. The mutation engine applies planned structured changes.
4. An optional constrained LLM pass naturalizes the visible error while preserving all unaffected facts.
5. Semantic diff validation confirms only authorized changes occurred.

This is safer than asking an LLM to “write a realistic note with a few mistakes.”

---

# 14. Mistake and correction system

## 14.1 Mistake taxonomy

### Clinical content

- Omitted finding.
- Incorrect value.
- Incorrect unit.
- Wrong laterality or site.
- Missing severity or measurement.
- Contraindicated medication.
- Incorrect status.

### Medication and allergy

- Medication mentioned but absent from profile.
- Dose/route/frequency conflict.
- Discontinued medication still active.
- PRN effectiveness omitted.
- Side effect without follow-up.
- Allergy missing or conflicting.
- Duplicate therapy.
- Medication not taken without notification or plan.

### Orders and treatment

- Intervention without active order.
- Order exists but profile/plan not updated.
- Unsigned order past threshold.
- Discontinued order still followed.
- Frequency mismatch.
- Verbal-order read-back absent.

### Care-plan alignment

- New symptom absent from care plan.
- Wound/fall/infection/caregiver issue not addressed.
- Problem without goal.
- Goal without intervention.
- Intervention unsupported by assessment.
- Repeated lack of progress without revision.

### Cross-discipline consistency

- Functional-status contradiction.
- Intake/nutrition contradiction.
- Wound contradiction.
- Cognitive contradiction.
- Caregiver availability contradiction.
- Code-status conflict.

### Temporal and workflow

- Late entry.
- Backdated order.
- Future-dated signature.
- Stale copied-forward state.
- Addendum that does not supersede original content.
- Correction effective after the billed service.
- Missing required assessment or follow-up window.

### Documentation quality

- Generic templated language.
- Missing patient-specific support.
- Missing response to intervention.
- Unsupported “no change.”
- Copy/paste contradiction.
- Incomplete teaching response.
- Ambiguous abbreviations.

### Administrative and identity

- Wrong patient header.
- Duplicate document.
- Missing signature/cosign.
- Missing consent/election.
- Identifier mismatch.
- Incorrect encounter linkage.

### Artifact/export

- Missing page.
- Truncated field.
- Stale version included in packet.
- Structured data differs from rendered narrative.
- Scanned page unreadable.
- Attachment mislabeled.

## 14.2 Mutation operator contract

Each operator must declare:

- Supported source object types.
- Supported record surfaces.
- Preconditions.
- Exact transformation.
- Invariants that must remain true.
- Reversibility.
- Compatible correction operators.
- Expected QA mappings.
- Validation rules.

Example operators:

```text
OmitRecordFact
AlterRecordValue
ExpireRecordStateLate
CarryForwardStaleValue
CreateCrossSurfaceConflict
RemoveSignature
ChangeDocumentStatus
RemoveRequiredSection
DelayProfileReconciliation
LinkToWrongEncounter
InsertGenericNarrative
SuppressResponseToIntervention
RenderStaleVersion
```

## 14.3 Mistake instance

A mistake instance must record:

```text
mistakeId
mistakeDefinitionId
scenarioId
patientId
episodeId
actorId
causeType
introducedAt
activePeriod
targetRuleIds
affectedObjectIds
affectedDocumentIds
beforeState
afterState
expectedEvidence
expectedSeverity
expectedQaDisposition
correctionPlan
```

## 14.4 Correction trajectories

Support:

- No correction.
- Immediate correction before signing.
- Addendum.
- Profile update without note correction.
- Order entered after the service.
- Partial correction.
- Incorrect correction.
- Correction after QA query.
- Superseding document.
- Dismissal with rationale.

The expected QA ledger must account for time. A finding may be valid at one run time and resolved at another.

## 14.5 Error budget

A scenario should declare or derive:

- Count by severity.
- Count by document family.
- Count by actor.
- Count by QA rule.
- Detectability.
- Whether the packet includes sufficient comparison sources.
- Whether correction variants are required.

The planner must avoid accidental extra errors unless an exploratory mode explicitly permits them.

---

# 15. Document composition

## 15.1 Semantic document AST

A renderer-independent `DocumentAst` should support:

- Metadata/header.
- Patient banner.
- Sections.
- Fields.
- Repeating groups.
- Tables.
- Checkboxes/radio options.
- Narrative blocks.
- Signature blocks.
- Status badges.
- Addenda.
- Attachments.
- Evidence anchors.
- Page-break hints.
- Footer and confidentiality text.

## 15.2 Composition rules

The composer must:

- Pull only from actual record state for the document’s effective time.
- Respect actor knowledge and permissions.
- Preserve field/narrative distinctions.
- Record the source object for every populated field.
- Mark intentionally blank fields differently from unavailable fields.
- Preserve superseded and corrected versions as distinct objects.

## 15.3 Narrative contracts

Each narrative section receives a structured contract such as:

```json
{
  "sectionId": "assessment",
  "requiredFacts": ["SYM-001", "OBS-003"],
  "optionalFacts": ["SOC-009"],
  "forbiddenFacts": ["MED-SECRET-001"],
  "styleProfile": "rn-comprehensive-v2",
  "temporalCutoff": "2026-06-10T10:00:00-05:00",
  "mustNotInvent": true
}
```

The approved clinical statements determine narrative length; there is no independent word ceiling
that can reject otherwise-required content. The provider output schema retains a generous character
safety bound. After generation, extract facts from the narrative and compare them to the contract.
Reject unsupported additions and altered critical values.

---

# 16. PDF rendering

## 16.1 Recommended implementation

Use:

- TypeScript.
- React or a small JSX component system for document templates.
- Print-focused HTML/CSS.
- Playwright-controlled pinned Chromium for PDF output.
- Container-pinned fonts.
- Deterministic locale and timezone.

This provides flexible forms, tables, page headers/footers, and vendor styling while keeping templates testable.

## 16.2 Rendering stages

```text
DocumentAst
    ↓
Vendor-aware view model
    ↓
HTML/CSS
    ↓
Chromium PDF
    ↓
PDF structural checks
    ↓
Page rasterization
    ↓
Visual checks and golden diff
```

## 16.3 PDF requirements

Each PDF should include:

- Synthetic watermark or footer.
- Stable document ID.
- Patient and episode tokens.
- Document status.
- Authored/signed dates as applicable.
- Page numbers.
- Generation metadata in the bundle manifest.

Do not hide synthetic status only in metadata.

## 16.4 Render validation

Automate:

- PDF opens and has expected page count.
- Text layer exists for native PDFs.
- Required labels are present.
- No unexpected blank pages.
- No content outside page bounds.
- No clipped table rows or signatures.
- Font substitution is detected.
- Header/footer consistency.
- Visual diff against golden templates.
- Text re-extraction matches required facts.

## 16.5 Scanned-document simulation

Later, add a separate provider that can:

- Rasterize pages.
- Apply controlled skew.
- Add compression.
- Add faint scanner bands, shadows, stamps, and handwriting.
- Introduce partial occlusion or clipped edges.
- Reassemble image-only PDFs.

Every transformation parameter must be logged. The base native PDF must remain available for ground truth.

---

# 17. Structured outputs

## 17.1 Canonical JSON

Canonical JSON is required from the first release. It should include:

- Case ledger.
- Expected record state.
- Actual record state.
- Staff knowledge snapshots.
- Mistake ledger.
- Document instances.
- Expected QA findings.
- Provenance and version envelope.

## 17.2 FHIR

Support FHIR through adapters:

- Patient.
- RelatedPerson.
- Practitioner/PractitionerRole.
- Organization/Location.
- EpisodeOfCare and Encounter.
- Condition.
- AllergyIntolerance.
- Observation.
- Medication, MedicationRequest, and MedicationStatement/Administration where applicable.
- ServiceRequest.
- CarePlan and Goal.
- Procedure.
- DiagnosticReport.
- ImagingStudy.
- Consent.
- Communication.
- DocumentReference.
- Composition and document Bundle.
- Provenance.

Use a configured target such as R4 for broad vendor compatibility and add R5 where needed. Do not force the internal model to match one FHIR version.

## 17.3 C-CDA

Implement C-CDA document templates for appropriate documents, beginning with:

- Continuity of Care Document.
- Discharge Summary.
- History and Physical.
- Progress Note.
- Consultation Note.
- Care Plan.
- Referral Note.
- Transfer Summary.

Validate generated XML against the selected implementation-guide version and template identifiers.

## 17.4 Proprietary structured outputs

A proprietary adapter may be implemented only when one of these is available:

- Public EHI export specification.
- Public API specification.
- Licensed SDK/specification.
- Customer-authorized export sample and data dictionary.

Each adapter must state the exact product/version and fidelity level. Unknown fields remain unknown; do not invent them.

## 17.5 Images and DICOM

For medical images:

- Keep image generation in a separate provider and validation path.
- Produce synthetic metadata and never reuse real identifiers.
- Support DICOM file and DICOMweb-compatible representations where justified.
- Link images to ImagingStudy, DiagnosticReport, DocumentReference, and the case ledger.
- Use a visible or metadata-level synthetic marker that survives export.
- Maintain modality-specific validators.

Generated medical images are test artifacts, not diagnostic images.

---

# 18. LLM abstraction

## 18.1 Core interface

Use a provider-independent abstraction similar to:

```text
LanguageModelProvider
  generateStructured(request)
  generateText(request)
  healthCheck()
  getCapabilities()
```

Prefer task-specific application ports over direct use of the generic provider:

```text
PatientProfileProposer
NarrativeRealizer
ResearchFactExtractor
VendorProfileSynthesizer
ErrorNaturalizer
```

Application code depends on these ports. Provider packages adapt them to Codex CLI or future systems.

## 18.2 Structured request

A request must include:

- Task type.
- Prompt-template ID/version.
- Input artifact references and hashes.
- JSON Schema for structured output.
- Model/provider configuration.
- Token/output limits.
- Seed or determinism request where supported.
- Network policy.
- Tool policy.
- Timeout and cancellation.
- Data classification.

## 18.3 Codex CLI provider

The first implementation should wrap `codex exec` as a child process.

Conceptual invocation:

```bash
codex exec - \
  --ephemeral \
  --ignore-user-config \
  --sandbox read-only \
  -c 'approval_policy="never"' \
  --output-schema /work/output.schema.json \
  --output-last-message /work/result.json
```

The prompt is passed through standard input. Clinical content must not appear in process arguments.

The provider must:

- Pin and record the supported Codex CLI version.
- Run in an isolated temporary Git repository/workspace.
- Use a read-only sandbox for generation.
- Disable unnecessary tools, rules, MCP servers, and network access.
- Enable web search only for explicit research tasks.
- Use `--output-schema` for every structured task.
- Validate the result again with the platform JSON Schema validator.
- Capture stdout/stderr separately.
- Classify failures.
- Enforce timeout, cancellation, concurrency, and cleanup.
- Record model, authentication mode, CLI version, prompt hash, schema hash, duration, and exit code.
- Never return fake empty success when unavailable.

Automated tests must use a deterministic recorded provider, not a live Codex invocation.

## 18.4 Research mode versus generation mode

Use separate policies:

```text
Generation mode
    No web access
    Read-only input bundle
    Strict output schema
    Deterministic/reproducible settings where possible

Research mode
    Explicit allowlist of official domains
    Source capture required
    Every extracted claim linked to a source snapshot
    No patient generation data in the same invocation
```

## 18.5 AI validation gates

Reject output when:

- JSON Schema fails.
- A required fact is omitted.
- A forbidden fact appears.
- A critical number changes.
- A negated fact becomes affirmative.
- Historical state becomes current.
- The actor references information outside the knowledge snapshot.
- The text introduces a new diagnosis, medication, order, or event.
- The output contains real-person identifiers or unapproved vendor assets.

---

# 19. Provider model

## 19.1 Provider categories

```text
LanguageModelProvider
WebResearchProvider
TerminologyProvider
ArtifactStore
RunRepository
WorkQueue
PdfRenderProvider
PageRasterizationProvider
ScannerSimulationProvider
StructuredExportProvider
DicomProvider
Clock
IdentifierGenerator
TelemetryProvider
SecretProvider
```

## 19.2 Provider rules

A provider may adapt technology. It may not:

- Modify the case ledger silently.
- Select or suppress mistakes.
- Change expected QA outcomes.
- Leak vendor-specific models into the domain.
- Mark a failed output as valid.
- invent unsupported structured fields.

## 19.3 Typed provider errors

Use errors such as:

```text
ProviderUnavailableError
ProviderConfigurationError
ProviderCapabilityError
ProviderTimeoutError
ProviderRateLimitError
ProviderResponseValidationError
ProviderExecutionError
ProviderIncompatibleVersionError
RenderValidationError
ExportConformanceError
ResearchEvidenceError
```

---

# 20. Engineering rules and repository design

## 20.1 Stack

Use:

- TypeScript.
- `pnpm` workspace.
- Nx for project graph, generators, affected builds, and boundary enforcement.
- Strict TypeScript.
- TSyringe constructor injection using abstract classes as tokens.
- JSON Schema with `additionalProperties: false` for serialized contracts.
- AJV or equivalent strict validation.
- PostgreSQL for service-mode state.
- MinIO for service-mode artifacts.
- Local filesystem providers for deterministic tests and simple CLI runs.
- PostgreSQL outbox/inbox for asynchronous work before adding a separate queue platform.
- OpenTelemetry.
- Playwright and pinned Chromium for PDF rendering.
- Docker Compose for local third-party infrastructure.

## 20.2 Repository shape

```text
/
├── apps/
│   ├── generator-cli/
│   ├── generator-api/
│   ├── generator-worker/
│   ├── research-worker/
│   └── template-studio/          # post-MVP
│
├── packages/
│   ├── platform/
│   │   ├── domain-kernel/
│   │   ├── application-kernel/
│   │   ├── configuration/
│   │   ├── dependency-injection/
│   │   ├── contracts/
│   │   ├── observability/
│   │   └── testing/
│   │
│   ├── contexts/
│   │   ├── catalogs/
│   │   ├── research-evidence/
│   │   ├── scenarios/
│   │   ├── patient-world/
│   │   ├── episodes/
│   │   ├── staff-simulation/
│   │   ├── record-state/
│   │   ├── mistakes/
│   │   ├── document-composition/
│   │   ├── vendor-profiles/
│   │   ├── rendering/
│   │   ├── structured-export/
│   │   └── evaluation/
│   │
│   ├── provider-sdk/
│   │   ├── provider-contracts/
│   │   ├── provider-runtime/
│   │   ├── provider-conformance/
│   │   └── provider-testing/
│   │
│   ├── providers/
│   │   ├── ai-recorded/
│   │   ├── ai-codex-cli/
│   │   ├── research-http/
│   │   ├── terminology-local/
│   │   ├── artifact-store-filesystem/
│   │   ├── artifact-store-minio/
│   │   ├── persistence-postgres/
│   │   ├── render-playwright/
│   │   ├── rasterize-poppler/
│   │   ├── export-fhir/
│   │   ├── export-ccda/
│   │   └── export-dicom/
│   │
│   ├── document-families/
│   │   ├── common/
│   │   ├── ambulatory/
│   │   ├── inpatient/
│   │   ├── emergency/
│   │   ├── home-health/
│   │   ├── hospice/
│   │   ├── rehabilitation/
│   │   └── diagnostics/
│   │
│   ├── vendor-profiles/
│   │   ├── generic-post-acute/
│   │   ├── generic-ambulatory/
│   │   └── generic-inpatient/
│   │
│   └── evaluation/
│       ├── case-catalog/
│       ├── fixture-builder/
│       ├── coverage/
│       ├── scoring/
│       └── run-bundle/
│
├── catalogs/
│   ├── document-definitions/
│   ├── clinical-archetypes/
│   ├── care-settings/
│   ├── staff-profiles/
│   ├── mistake-definitions/
│   ├── terminology/
│   └── releases/
│
├── vendor-evidence/
│   ├── source/
│   ├── snapshots/
│   ├── extracted/
│   └── published-profiles/
│
├── schemas/
│   ├── artifacts/
│   ├── scenario/
│   ├── canonical/
│   ├── document-ast/
│   ├── vendor-profile/
│   ├── mistakes/
│   ├── expected-qa/
│   ├── provider/
│   └── configuration/
│
├── fixtures/
│   ├── cases/
│   ├── golden-pdfs/
│   ├── golden-images/
│   └── expected/
│
├── prompts/
│   ├── patient-profile/
│   ├── narrative-realization/
│   ├── research-extraction/
│   └── error-naturalization/
│
├── agent/
│   ├── architecture.graph.json
│   ├── repository.manifest.json
│   ├── current-capabilities.json
│   ├── conventions.yaml
│   ├── forbidden-dependencies.yaml
│   ├── task-template.yaml
│   └── generated/
│
├── adr/
├── deployments/
├── tools/
└── AGENTS.md
```

Do not create empty packages only to match this tree. Add a package when a working vertical slice requires it.

## 20.3 Dependency rules

Domain and application packages may not import:

- OpenAI or other AI SDKs.
- Codex CLI implementation details.
- Database clients.
- Storage SDKs.
- Playwright.
- PDF libraries.
- DICOM libraries.
- Web frameworks.
- Vendor SDKs.

Those imports belong only in provider/infrastructure packages.

## 20.4 Configuration

Use hierarchical, typed configuration rather than source-code constants.

Precedence:

1. Package defaults.
2. `appsettings.json`.
3. `appsettings.{Environment}.json`.
4. Local developer settings.
5. Mounted secret files.
6. Environment variables.
7. CLI arguments.
8. Tenant or workspace configuration.
9. Scenario run overrides where permitted.

Example environment variables:

```text
SYNTHETICEMR__AI__PROVIDER=codex-cli
SYNTHETICEMR__AI__CODEXCLI__MODEL=gpt-5.6
SYNTHETICEMR__RENDERING__PROVIDER=playwright
SYNTHETICEMR__OUTPUT__WATERMARKENABLED=true
SYNTHETICEMR__RESEARCH__NETWORKPOLICY=official-allowlist
```

Prompts are versioned assets, never inline string constants.

## 20.5 Dependency injection

Use decorator-based TSyringe registration owned by provider packages. Application entry points import a generated provider-module manifest and resolve only the application host.

---

# 21. Artifact envelopes, provenance, and run bundles

## 21.1 Common envelope

Every persisted top-level JSON artifact must include:

```text
schemaVersion
artifactId
artifactType
createdAt
contentHash
producer
producerVersion
sourceArtifactIds
configurationHash
scenarioId
generationSeed
catalogReleaseIds
```

## 21.2 Stage execution manifest

Each stage records:

- Stage ID and type.
- Implementation version.
- Input artifact IDs/hashes.
- Output artifact IDs/hashes.
- Configuration hash.
- Provider/model identity.
- Prompt-template version.
- Start/completion time.
- Attempts.
- Cache disposition.
- Status.
- Typed error.

## 21.3 Inference cache

Cache keys must include:

- Provider type and implementation version.
- Codex CLI version when applicable.
- Model identifier.
- Normalized settings.
- Prompt-template version and hash.
- Output-schema version and hash.
- Input artifact hashes.
- Relevant configuration hash.

Only successful, schema-valid, semantically valid outputs may be reused.

## 21.4 Self-contained generation bundle

```text
generation-run-{runId}/
  run-summary.md
  manifest.json
  scenario/
    source.yaml
    compiled-plan.json
  catalogs/
    catalog-lock.json
  patient-world/
    patient.json
    trajectories.json
    reality-snapshots.json
  episode/
    timeline.json
    encounters.json
    workflow-events.json
  staff/
    roster.json
    knowledge-snapshots.json
    communications.json
  record/
    expected-state.json
    actual-state.json
    versions.json
  mistakes/
    mistake-plan.json
    mistake-ledger.json
    corrections.json
  documents/
    ast/
    canonical/
    pdf/
    page-images/
  exports/
    canonical-json/
    fhir/
    ccda/
    proprietary/
    dicom/
  expected/
    qa-findings.json
    rule-results.json
  validation/
    semantic.json
    clinical.json
    temporal.json
    render.json
    export-conformance.json
    coverage.json
  research/
    vendor-profile-lock.json
    evidence-index.json
  manifests/
    stages.json
    providers.json
    prompts.json
    configuration.json
```

`run-summary.md` must be understandable without querying the database.

---

# 22. API and CLI

## 22.1 CLI first

Initial commands:

```text
pnpm synth scenario:validate <scenario>
pnpm synth generate <scenario>
pnpm synth resume <run-id>
pnpm synth validate <run-bundle>
pnpm synth inspect <run-bundle>
pnpm synth compare <run-a> <run-b>
pnpm synth catalog:lint
pnpm synth vendor:research <vendor-task>
pnpm synth vendor:validate <profile>
pnpm synth render:golden
pnpm agent:verify
```

## 22.2 Service API

```text
POST   /v1/scenarios/validate
POST   /v1/generation-runs
GET    /v1/generation-runs/{runId}
POST   /v1/generation-runs/{runId}/resume
GET    /v1/generation-runs/{runId}/bundle
GET    /v1/catalog/document-types
GET    /v1/catalog/archetypes
GET    /v1/vendor-profiles
POST   /v1/vendor-research-tasks
GET    /v1/vendor-research-tasks/{taskId}
POST   /v1/validation-runs
GET    /v1/coverage
```

Generation should be asynchronous and idempotent.

---

# 23. Validation and evaluation

## 23.1 Validation layers

### Schema validation

Every serialized artifact must validate strictly.

### Referential validation

- Every document points to valid patient, episode, encounter, author, and source objects.
- Every correction points to the record it corrects.
- Every expected QA finding points to existing evidence.

### Temporal validation

- Orders are not active before their effective time.
- Notes do not reference future events unless explicitly planned.
- Actor knowledge does not include unread/future information.
- Corrections and addenda have valid ordering.

### Clinical constraint validation

- Doses and units are valid for the selected medication definition.
- Observation values are within scenario-approved ranges.
- Conditions and procedures are compatible with age/sex/care setting where relevant.
- Allergies and medications follow planned safety constraints.
- Disease trajectories are coherent.

### Mistake precision validation

- Every planned mistake is visible in the intended record surface.
- No unplanned critical mistakes are introduced.
- Matched-negative variants differ only in the intended repair.
- Correction variants resolve or partially resolve exactly the specified issue.

### Narrative semantic validation

- Required facts appear.
- Forbidden facts do not appear.
- Critical values are exact.
- Negation and temporality are preserved.
- Actor voice does not alter clinical meaning.

### Render validation

- Layout is readable.
- Content is not clipped.
- Required fields are visible.
- PDF text and canonical data agree except where the mistake plan intentionally creates a discrepancy.

### Export conformance

- FHIR validates against target profiles.
- CDA validates against the target implementation guide.
- Proprietary export matches the authorized data dictionary.
- DICOM validates against selected IODs and transfer syntax rules.

## 23.2 Evaluation case model

A controlled case must define:

- Canonical truth.
- Expected record state.
- Actual record state.
- Planned mistakes.
- Forbidden inventions.
- Expected documents.
- Required evidence anchors.
- Expected QA findings.
- Expected source completeness.
- Expected output hashes or normalized signatures where appropriate.

## 23.3 Matched variants

For each QA-targeted scenario, produce:

1. Positive finding.
2. Matched negative.
3. Repair/addendum.
4. Incomplete packet.
5. Historical distractor.
6. Source-authority conflict.
7. Other-patient distractor.
8. Temporal-boundary case.
9. Duplicate/stale-version case where relevant.

## 23.4 Metrics

### Patient and episode realism

- Constraint pass rate.
- Clinical-review acceptance rate.
- Unintended contradiction rate.
- Timeline plausibility rate.

### Document generation

- Required-section coverage.
- Required-field coverage.
- Unsupported-fact rate.
- Numeric exact-match rate.
- Negation accuracy.
- Temporal accuracy.
- Actor-knowledge leakage rate.

### Mistakes

- Planned-mistake manifestation precision/recall.
- Unplanned-mistake rate.
- Corrected-state accuracy.
- Expected-QA mapping accuracy.

### Vendor fidelity

- Section-order agreement.
- Field-label agreement.
- Status-vocabulary agreement.
- Layout-token agreement.
- Evidence coverage and confidence.

### Rendering

- Render success rate.
- Visual regression rate.
- Clipping/overflow rate.
- Text-extraction parity.

### Diversity

- Duplicate narrative rate.
- Patient-profile diversity.
- Document-layout diversity.
- Error-distribution coverage.

### Operations

- Latency by stage.
- Cache hit rate.
- Provider failure rate.
- Retry count.
- Token/cost telemetry.
- Reproducibility across repeated runs.

## 23.5 Coverage matrix

Track coverage across:

```text
Care setting × document family × document type × vendor profile × actor role × mistake type × severity × correction state × output format
```

The platform must expose holes rather than imply broad coverage.

---

# 24. Security, privacy, and synthetic-data controls

## 24.1 Synthetic-only default

- No production record ingestion in the default product.
- Fixtures must be explicitly marked `synthetic`.
- Use synthetic identifier namespaces.
- Use reserved example domains and safe phone-number patterns.
- Do not emit valid-looking production credentials or secrets.
- Avoid real provider NPIs unless explicitly sourced as public organization metadata and approved; synthetic staff should normally use non-production identifiers.
- Run outputs through PII/PHI detectors as a guardrail against accidental inclusion from prompts or research inputs.

## 24.2 Watermarking

Every output should contain:

- Visible “SYNTHETIC - NOT FOR CLINICAL USE” marking.
- Machine-readable synthetic marker in metadata or manifest.
- Bundle-level provenance.

## 24.3 Research isolation

Vendor research sources must never be mixed into patient-generation prompts except through reviewed profile data. Downloaded source documents remain in a separate evidence store.

## 24.4 Terminology licensing

Track licenses and redistribution rights for:

- SNOMED CT.
- LOINC.
- RxNorm.
- ICD-10-CM/PCS.
- HCPCS.
- CPT and other proprietary code sets.

Do not commit or redistribute restricted terminology files without authorization.

## 24.5 Trademark and trade-dress controls

- Use vendor names only as profile metadata where lawful.
- Do not use logos or proprietary art without permission.
- Make fidelity claims explicit and qualified.
- Maintain a legal-review status in each vendor profile.

---

# 25. Agent-first maintenance guidance

## 25.1 Repository property, not prompting convention

Every package must include `agent.package.json` containing:

- Purpose.
- Bounded context.
- Owned aggregates.
- Public entry points.
- Events published/consumed.
- Allowed and forbidden dependencies.
- Configuration sections.
- Schemas owned.
- Providers implemented.
- Test commands.
- Known decisions and limitations.

## 25.2 Standard agent workflow

For every task, the coding agent must:

1. Read `AGENTS.md`.
2. Read `agent/repository.manifest.json`.
3. Read the relevant package manifest and ADRs.
4. Identify the bounded context that owns the change.
5. Add or update contract/schema first when the behavior changes.
6. Add a controlled fixture or failing test.
7. Implement the smallest complete change.
8. Run affected tests.
9. Run `pnpm agent:verify`.
10. Generate or update a run bundle when clinical behavior changes.
11. Update capability metadata and documentation.
12. Never manually edit generated artifacts.

## 25.3 Required agent commands

`pnpm agent:verify` should run:

- Formatting.
- Type checking.
- Package-boundary checks.
- Circular-dependency detection.
- Schema validation.
- Generated-file freshness checks.
- Catalog linting.
- Prompt-manifest validation.
- Unit and application tests for affected packages.
- Provider conformance tests.
- Golden render tests where affected.
- Architecture tests.
- Synthetic-data guardrails.

## 25.4 Forbidden agent behavior

The coding agent must not:

- Add a `utils` or `helpers` dumping ground.
- Import provider implementations into domain packages.
- Add inline prompts.
- Add configuration magic numbers.
- Change a rule, document definition, or vendor profile without provenance.
- Create test fixtures from real patient data.
- update a golden PDF without reviewing the semantic and visual diff.
- repair an expected finding by weakening validation.
- silently broaden an LLM’s permissions.
- add vendor logos or copied screenshots.
- bypass schemas because an LLM output is “close enough.”

## 25.5 Task template

Every agent task should state:

```text
Goal
Owning bounded context
Contracts affected
Catalog/profile versions affected
Fixtures to add or update
Expected semantic change
Expected rendered change
Expected QA change
Security/privacy considerations
Verification commands
Definition of done
```

---

# 26. Local development

A new developer or agent should run:

```bash
pnpm install
pnpm dev
```

`pnpm dev` is the UI-first local workflow: it initializes ignored development secrets, starts the
Compose services, waits for Generation Studio, and opens it. Use `pnpm cli:dev` only when developing
the CLI command surface directly.

Default services:

- PostgreSQL.
- MinIO.
- OpenTelemetry Collector.
- Trace viewer.
- Optional terminology service.
- Pinned Chromium image or browser dependency.

The default test profile uses:

- Filesystem artifact store.
- In-memory or local persistence.
- Recorded LLM provider.
- Deterministic clock and identifier generator.
- No cloud credentials.
- No paid model calls.

The interactive generation profile may use Codex CLI when explicitly configured.

---

# 27. Delivery plan

## Phase 0 — Foundations and controlled truth

**Goal:** establish the case-ledger, strict contracts, agent guardrails, and first controlled scenario family.

Deliverables:

- Monorepo and architecture boundaries.
- Configuration system.
- Common artifact envelopes.
- Scenario schema and compiler skeleton.
- Canonical patient/episode/medication/order/care-plan model.
- Document-family and mistake-definition schemas.
- Recorded LLM provider.
- Codex CLI provider spike and health check.
- Generic post-acute render profile skeleton.
- `MED-001` controlled case ledger with a valid base and explicitly requested targeted variants.
- Run-bundle schema.

Exit criteria:

- `pnpm agent:verify` passes.
- The controlled ledger validates without LLM access.
- Identical seed and inputs reproduce stable semantic hashes.
- No real identifiers are present.
- Codex CLI can return schema-valid structured output through the abstraction.

## Phase 1 — First useful PDF chart packet

**Goal:** generate a reproducible four-document packet that directly supports the current QA spike.

Documents:

- RN visit note.
- Medication profile.
- Active orders.
- Plan of care.

Mistakes:

- `MED-001`.
- `ORD-001`.
- `POC-001`.

Deliverables:

- Patient world and episode planner.
- Staff actor and knowledge snapshot.
- Expected and actual record states.
- Mutation engine.
- Document AST and composer.
- Playwright PDF provider.
- Expected QA ledger.
- Valid immutable base generation and immutable, base-linked custom targeted-variant generation.
- JSON/Markdown run bundle.

Exit criteria:

- Base and requested variants contain the expected documents and evidence.
- Only explicitly selected mistakes differ from the base.
- Every finding maps to exact objects and document evidence.
- PDFs pass structural and visual validation.
- Recorded and Codex providers can be swapped without domain changes.

## Phase 2 — Full post-acute episode sets

**Goal:** produce realistic longitudinal home-health and hospice chart sets.

Add:

- Referral/intake.
- SOC/admission.
- OASIS-E2 or HOPE timepoints through versioned definitions.
- Routine and PRN visits.
- Therapy/MSW/chaplain/aide notes.
- Orders and medication changes.
- IDG/IDT.
- Recertification.
- Discharge/death/bereavement.
- Correction and addendum trajectories.

Exit criteria:

- At least two complete episode archetypes per program.
- At least eight QA-rule families manifested and controlled.
- Cross-discipline and temporal mistakes are represented.
- Clinical review confirms plausibility of controlled fixtures.

## Phase 3 — Vendor-profile evidence and fidelity

**Goal:** implement the research evidence pipeline and initial vendor-shaped profiles.

Deliverables:

- Research source capture.
- Vendor profile schema and profile lockfiles.
- Property-level evidence mapping.
- Generic plus initial vendor-inspired profiles.
- Layout and field-order conformance tests.
- Legal/fidelity review states.

Exit criteria:

- No vendor-specific property lacks an evidence reference or explicit “unknown.”
- Profiles can be versioned and revalidated when sources change.
- No copied logos or unlicensed assets are required.

## Phase 4 — Industry document expansion

**Goal:** extend beyond post-acute care.

Priorities:

1. Ambulatory primary care.
2. Acute inpatient and ED.
3. Surgery/procedure.
4. Diagnostics and imaging reports.
5. Rehabilitation.
6. Behavioral health.

Exit criteria:

- Industry taxonomy and coverage matrix are operational.
- New document families do not require changes to patient-world or rendering contracts.

## Phase 5 — Structured interoperability

**Goal:** emit computable records from the same ledger.

Deliverables:

- FHIR R4 document bundles and resources.
- C-CDA selected templates.
- Round-trip validation.
- First authorized vendor export adapter.

Exit criteria:

- PDF and structured outputs agree except for explicitly planned record-surface discrepancies.
- Export validators pass.

## Phase 6 — Images and degraded artifacts

**Goal:** support page images, scanner artifacts, and synthetic medical imaging.

Deliverables:

- Rasterized page output.
- Scanner simulation provider.
- Handwriting/stamp overlay provider.
- DICOM provider and metadata model.
- Image-specific synthetic labeling and validators.

Exit criteria:

- Native and degraded artifacts retain a common provenance chain.
- QA tests can distinguish OCR/document-intelligence failures from clinical-record mistakes.

## Phase 7 — Scale and productization

Add:

- Batch campaign planning.
- Coverage dashboards.
- Template studio.
- Multi-tenant controls if required.
- Performance and recovery testing.
- Artifact retention policies.
- Secure hosted deployment.
- Human review workflow for new archetypes, profiles, and goldens.

---

# 28. First implementation backlog

1. Create repository, Nx graph, strict TS config, and package-boundary tests.
2. Add `AGENTS.md`, package manifests, capability manifest, and task template.
3. Implement hierarchical configuration.
4. Implement strict artifact envelope and schema registry.
5. Define scenario specification and compiled plan schemas.
6. Define deterministic seed derivation.
7. Define canonical identifier, time, quantity, dose, and evidence value objects.
8. Define patient, episode, encounter, condition, allergy, medication, order, observation, care plan, and document objects.
9. Define expected versus actual record-state model.
10. Define actor profile and actor knowledge snapshot.
11. Define document-family and document-definition schemas.
12. Define mistake-definition, mutation-operator, and correction schemas.
13. Import Careficient QA rule IDs and acceptance mappings as a generator target catalog, preserving source provenance.
14. Create `MED-001`, `ORD-001`, and `POC-001` mistake definitions.
15. Create a controlled base patient archetype.
16. Create a valid base scenario and an explicit request contract for custom targeted variants.
17. Implement recorded LLM provider.
18. Implement generic language-model abstraction and provider conformance suite.
19. Implement Codex CLI provider with structured output, isolation, timeout, and telemetry.
20. Implement clean patient-world and episode generation for the controlled case.
21. Implement staff roster and knowledge snapshots.
22. Implement clean expected record materialization.
23. Implement mutation engine and mistake ledger.
24. Implement expected QA ledger composition.
25. Define `DocumentAst`.
26. Implement four initial document definitions.
27. Implement generic post-acute components and print CSS.
28. Implement Playwright PDF provider.
29. Implement PDF structural and visual validation.
30. Implement self-contained run-bundle exporter.
31. Implement semantic diff between clean and actual record state.
32. Implement narrative contract and recorded narrative realization.
33. Add Codex narrative realization behind an opt-in profile.
34. Implement forbidden-invention validation.
35. Add inference cache and stage manifests.
36. Add resumable orchestration.
37. Add CLI commands.
38. Add PostgreSQL/MinIO service providers after the local vertical slice passes.
39. Add home-health and hospice document catalogs.
40. Add vendor research evidence pipeline.
41. Add FHIR adapter.
42. Add C-CDA adapter.
43. Add scanner simulation.
44. Add DICOM workstream only after document and structured outputs are stable.

---

# 29. Architectural decisions to record immediately

Create ADRs for:

- Patient-world ledger as source of truth.
- Separation of clinical reality, actor knowledge, expected documentation, and actual record.
- PDFs as projections.
- Typed mistake mutation system.
- Matched variants as the primary QA evaluation method.
- Internal canonical model rather than FHIR-as-domain.
- LOINC document ontology and C-CDA/FHIR as taxonomy/interchange inputs.
- Modular monolith before microservices.
- TypeScript/pnpm/Nx/TSyringe.
- Strict JSON Schemas and immutable artifact envelopes.
- Codex CLI as first LLM provider, recorded provider for tests.
- No network access during generation.
- Evidence-gated vendor profiles and fidelity levels.
- No logos or pixel-accurate claims without approval.
- Playwright/Chromium PDF rendering.
- Stage-level idempotency and inference caching.
- Self-contained generation run bundles.
- Synthetic-only default and visible watermarking.
- Terminology licensing registry.
- Proprietary exports only from authorized specifications.
- DICOM/images as a separate provider workstream.

---

# 30. Definitions of done

## 30.1 First vertical slice

Complete when:

- One scenario seed creates one stable patient-centered chart bundle.
- The bundle contains visit note, medication profile, active orders, and plan of care PDFs.
- The same source ledger produces canonical JSON and expected QA findings.
- `MED-001`, `ORD-001`, and `POC-001` are manifested deliberately.
- A valid immutable base exists, and explicitly requested immutable custom variants apply only their selected failures.
- Every mistake has a typed ledger entry and exact evidence.
- No unplanned critical mistake appears.
- PDFs pass text, structure, and visual checks.
- LLM provider can be replaced without rule, mutation, or renderer changes.
- Codex CLI works for interactive generation.
- Default tests are offline and deterministic.
- The full run is exportable and reviewable without a database.

## 30.2 Platform MVP

Complete when:

- Full home-health and hospice episode sets are supported.
- The document catalog is industry-based and versioned.
- At least eight QA-rule families have controlled scenario families.
- Staff knowledge and cross-discipline information asymmetry are modeled.
- Generic and at least two evidence-backed vendor-inspired profiles exist.
- Canonical JSON, PDF, FHIR, and selected C-CDA outputs are available.
- All outputs share provenance and expected-QA mappings.
- Batch generation and coverage reports work.
- Clinical and visual review gates exist for new goldens.

## 30.3 Target invariants

At all stages:

- No LLM output is accepted as ground truth without validation.
- No mistake exists only in prompt text.
- No document renderer invents clinical state.
- No vendor-specific data leaks into core domain contracts.
- No proprietary schema is invented.
- No production PHI is required.
- Every output is visibly and machine-readably synthetic.
- Every artifact, prompt, profile, catalog, and provider version is traceable.
- Uncertainty is represented explicitly rather than hidden.

---

# 31. Recommended first scenario family

Use a home-health patient discharged after hospitalization for heart failure with a new PRN medication and worsening dyspnea.

The controlled sequence:

1. Hospital discharge summary lists the medication.
2. SOC assessment and initial medication reconciliation are created.
3. The medication is omitted from the active medication profile in the positive variant.
4. A later RN note documents administration/teaching.
5. The note documents worsening dyspnea.
6. Dyspnea is omitted from the active care plan in the positive variant.
7. A treatment/intervention is documented without an active order in the positive variant.
8. The repaired variant adds the order, updates the medication profile, updates the care plan, and adds an addendum at a controlled time.
9. The incomplete variant omits the authoritative profile or order source and must be expected to yield insufficient evidence rather than a confident finding.

This family directly exercises the supplied QA acceptance criteria while proving the broader architecture.

---

# 32. External standards and implementation references

The implementation agent should maintain a versioned research lock rather than relying on the links below forever. Initial references:

- HL7 FHIR specification and document model: https://hl7.org/fhir/
- HL7 C-CDA implementation guide: https://hl7.org/cda/us/ccda/
- LOINC Document Ontology: https://loinc.org/document-ontology/
- ONC EHI export test method and requirements: https://healthit.gov/test-method/electronic-health-information-export/
- CMS OASIS manuals and data sets: https://www.cms.gov/medicare/quality/home-health/oasis-user-manuals
- CMS HOPE resources: https://www.cms.gov/medicare/quality/hospice/hope
- DICOM current standard: https://www.dicomstandard.org/current
- OpenAI Codex non-interactive mode: https://developers.openai.com/codex/non-interactive-mode
- OpenAI Codex CLI command reference: https://developers.openai.com/codex/developer-commands

---

# 33. Final implementation guidance to the coding agent

Do not start by making a beautiful note template. Start by proving that the platform can explain every fact and every error in one four-document chart packet.

The correct build order is:

1. Strict ledgers and schemas.
2. Controlled patient truth.
3. Expected versus actual record state.
4. Typed mistakes and corrections.
5. Expected QA ledger.
6. Semantic document AST.
7. PDF rendering.
8. LLM narrative realization.
9. Vendor styling.
10. Broader document families and structured exports.

When a generated document looks realistic but the platform cannot say exactly why each value is present, who knew it, whether it was correct, and which QA rule should fire, the implementation is not complete.
