# AI QA source rules and document-generation coverage

**SYNTHETIC - NOT FOR CLINICAL USE**

This crosswalk records how the controlled repository uses the review concepts described in:

- `Careficient AI QA Rule Table.xlsx`
- `AI QA Review Careficient.docx`

Those files are design inputs, not evidence of product compatibility. Separately, three
user-authorized Careficient PDF exports support a qualified presentation candidate through hash-only
confidential evidence metadata. The renderer approximates their dense monochrome form hierarchy but
does not reproduce proprietary forms, labels, logos, screenshots, identities, or vendor schemas and
does not claim compatibility with a Careficient product version.

## Governing consistency model

The source material's central test is whether the record tells one coherent patient story across
referral, admission, assessments, orders, medication profile, plan of care, visit documentation,
disciplines, recertification, and episode closure. The generator implements that principle as
source-fact-backed projections of the typed case ledger. A document may select facts relevant to
its discipline and event, but it may not create a new clinical fact.

The spreadsheet's 15 comparison rows map to generator surfaces as follows.

| Source comparison                                                                                   | Generated document relationship                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Referral or history to admission                                                                    | `referral-intake` to `start-of-care-assessment`, controlled OASIS/HOPE summaries, allergy and medication profiles                                                                          |
| Referral medications to active profile                                                              | `referral-intake` and imported-record facts to `medication-profile` and start-of-care medication reconciliation                                                                            |
| Diagnoses to patient profile and assessment                                                         | Episode primary condition appears in the patient/episode overview of every post-acute document and is paired with assessment findings where available                                      |
| Admission assessment to plan of care                                                                | Comprehensive assessment domains support `plan-of-care` problems, goals, and interventions                                                                                                 |
| Admission assessment to orders and service frequency                                                | Assessment service needs and risks are projected beside `active-orders` and start-of-care order snapshots                                                                                  |
| Visit note to plan of care                                                                          | `rn-visit-note`, `prn-visit-note`, `therapy-visit-note`, and `aide-visit-note` include relevant plan snapshots                                                                             |
| Visit note to active orders                                                                         | RN and PRN notes include active-order review; therapy notes include therapy-order context                                                                                                  |
| Visit note to medication profile                                                                    | RN and PRN notes include medication reconciliation or review snapshots                                                                                                                     |
| Visit note to prior findings and trends                                                             | The current slice projects temporally eligible findings; a dedicated multi-observation trend model remains a gap                                                                           |
| Discipline note to other disciplines                                                                | MSW, aide, therapy, RN, IDT, and IDG documents select shared assessment and plan facts by discipline-relevant domains                                                                      |
| New orders to plan, medication, equipment, and schedule                                             | Orders are shown with indication and effective date and are included in start-of-care, plan, team, recertification, and closure reviews; equipment and schedule are limited to typed facts |
| IDG or IDT review to visits, orders, plan, recertification, and discharge                           | Team documents include medication, order, plan, and cross-discipline assessment context                                                                                                    |
| Hospice recertification to prior trends, LCD, CTI, and face-to-face                                 | `recertification` exists, but LCD, CTI, face-to-face, and longitudinal decline evidence are not yet typed and therefore are not invented                                                   |
| Home-health recertification to prior trends, assessment, orders, skilled need, and homebound status | `recertification` includes homebound, skilled-service, safety, functional, cardiopulmonary, medication, order, and goal context for the dense heart-failure profile                        |
| Discharge or death to the full record                                                               | `discharge-summary`, `death-visit-summary`, and `bereavement-plan` can project episode, caregiver, assessment, medication, order, and unresolved-plan facts that exist by the event cutoff |

## Rule-library coverage

The source workbook contains 50 rules across medication, plan of care, orders, discipline
consistency, IDG/IDT, recertification, admission, and discharge. The current deterministic defect
engine implements eight controlled targets: `MED-001`, `ORD-001`, `POC-001`, `ALL-001`,
`DIS-001`, `IDT-001`, `SIG-001`, and `TMP-001`.

The richer composition in this release makes additional source comparisons visible to reviewers,
but it does not claim that the other workbook rules are implemented QA detectors or mutation
operators. In particular, medication dose conflicts, PRN effectiveness, falls, wound orders,
infection escalation, discipline contradictions, hospice eligibility evidence, home-health
face-to-face support, notices, revocation, and death workflow need typed facts and controlled
mutations before they can become deterministic rule targets.

## Generation surfaces

### Post-acute scenario generation

`pnpm synth generate <scenario.yaml>` generates canonical JSON, PDFs, expected-QA ledgers, and the
other configured run artifacts from a case ledger. The scenario contract supports 21 home-health
and hospice types plus 13 catalog-driven industry types. The dense older-adult heart-failure scenario currently exercises all 16 applicable
home-health document types with:

- a patient and episode overview on every document;
- discipline-relevant comprehensive-assessment sections;
- temporally eligible medication, order, and plan snapshots at comparison points;
- controlled OASIS-E2 disclosure rather than copied instrument wording; and
- per-document density gates that fail generation when a document regresses to a sparse shell.

The post-stroke home-health and both hospice archetypes have condition-specific controlled
assessment profiles. Those facts populate the applicable discipline, team, recertification,
closure, HOPE, and bereavement documents through the same temporal and source-traceability rules.
All four longitudinal archetypes are guarded by a shared minimum profile-density gate; the
heart-failure slice retains stricter per-document thresholds because it also has a larger typed
medication, order, and care-plan set.

The working-age motor-vehicle polytrauma continuum supplies ledger-backed section facts for all 13
industry definitions and composes the existing chaplain type. Its maintained fixture selects 29
document types without adding an IDT care plan and explicitly schedules recurrent imaging,
laboratory, inpatient-progress, RN, physical-therapy, and mental-health documents.

### Industry fixture generation

`pnpm synth industry:render` renders one positive fixture for each of 13 complete industry
definitions across ambulatory care, acute inpatient and emergency care, surgery and procedures,
diagnostics and imaging, rehabilitation, and behavioral health. Positive fixtures include every
required and optional section and field with document-specific controlled clinical content.
Fixture generation fails when a definition field has no controlled content mapping.

The versioned taxonomy has 17 top-level families. Four families remain taxonomy-only rather than
fully defined and renderable, as reported by `pnpm synth industry:coverage`.

## Remaining realism boundaries

- Clinical plausibility and visual quality still require qualified human approval.
- The case ledger currently models one observation per dense assessment item; longitudinal trends
  and response-to-intervention series need additional typed observations.
- Discipline-specific actions, teaching responses, wound measurements, equipment delivery,
  schedules, hospice eligibility narratives, notices, and regulatory attestations are not emitted
  unless the ledger gains authoritative facts for them.
- OASIS-E2 and HOPE outputs are controlled summaries, not complete instruments or submission-ready
  artifacts.
- Candidate vendor-inspired presentation profiles are limited to clearly labeled synthetic previews
  pending independent legal review and product-version evidence; no compatibility claim is made.
