# Platform architecture through Phase 7

The executable modular monolith now composes clinical generation and isolated research/profile
workflows through explicit contracts:

```text
generator-cli
  -> generation application
      -> scenarios -> simulation -> mistakes -> document composition
      -> vendor-profile apply -> evaluation/run bundles
      -> structured export -> FHIR R4 + selected C-CDA + round-trip validation
      -> image artifacts -> native raster + overlay + degraded scan + image-only PDF + DICOM
      -> recorded/Codex AI, Playwright PDF, canvas image, DICOM, filesystem artifact providers
  -> research evidence
      -> allowlisted HTTP source capture -> immutable evidence store
      -> profile evidence validation -> profile lock
  -> industry documents
      -> taxonomy + complete definitions -> controlled fixture materialization
      -> definition validation -> shared DocumentAst -> shared PDF renderer
generator-api
  -> local bearer API clients + opaque fixed-scope loopback Studio session, or hosted OIDC/JWKS
  -> authenticated tenant/workspace scope
  -> productization context -> campaigns, runs, reviews, retention, dashboard/studio projections
  -> memory state for tests or PostgreSQL state with forced row-level security
generator-worker
  -> PostgreSQL lease + heartbeat -> immutable scenario snapshot -> generation application
  -> strict local bundle validation -> filesystem atomic rename or MinIO completion marker last
  -> OTLP/HTTP operational spans -> OpenTelemetry Collector -> Jaeger
```

Contracts and deterministic value objects sit below every context. Provider implementations remain
outside domain and application packages. Generation stays offline. Research is disabled by default,
contains no patient data, and requires an explicit CLI flag plus task-local and application-level
official-domain allowlists.

Phase 2 widens the first four-document slice into four longitudinal archetypes, 21 post-acute
document types, eight controlled QA-rule families, actor-knowledge asymmetry, and temporal
obligations. Normal generation produces exactly one valid immutable base. A separate explicit
request may derive exactly one immutable custom targeted-failure variant from that base, with a
human name and explanation retained in its manifest. A clean base can author the request by choosing
an exact trigger/comparison document pair from its canonical export. The controlled scenario catalog
maps that pair to one rule and derives a new target scenario snapshot with the canonical mutation
configuration; the original scenario and bundle remain immutable. Clinical facts continue to flow
through the same ledger, record-state, mutation, evidence, AST, PDF, and bundle contracts.
Legacy six-way bundles remain readable but are not emitted by maintained scenarios.

Document multiplicity is explicit rather than inferred from a document type. `documents.include`
still produces one deterministic default obligation for backward compatibility. An optional
`documents.occurrences` schedule replaces that default for each named type with ordered instances
that carry `occurrenceId`, `occurrenceSequence`, `eventType`, and `dueAt`. Occurrence identity is part
of document and encounter identity, exact QA evidence selection, presentation lineage, and every
artifact filename. Snapshot composition is cut off at the occurrence time so an earlier document
cannot expose later facts. A resumption-of-care assessment is an `oasis-e2-assessment` occurrence
with event type `resumption-of-care`, allowing more than one ROC without adding a duplicate type.

Each of the four longitudinal archetypes has a typed controlled assessment profile. Document
composition projects temporally eligible facts by assessment domain, document purpose, and
occurrence cutoff, including medication, order, plan, and cross-discipline snapshots where the
ledger supports them. `post-acute-profile-v1` enforces minimum source-fact, section, and field
density for every applicable document. The heart-failure slice adds stricter
`home-health-richness-v1` thresholds for all 16 home-health types because it has a larger medication,
order, and care-plan set. Intentional QA mutations remove only their selected fact, preserving
untargeted peer rows on dense surfaces.

Phase 3 adds two bounded contexts. Research Evidence owns source metadata, exact response-byte
hashes, immutable snapshots, citations, and profile evidence sets. Public research uses an explicit
network allowlist; authorized local vendor documents use an offline customer-confidential task that
retains only neutral locators, hashes, byte counts, and paraphrased claims. Vendor Profiles requires
every supported property to have matching evidence or a structured unknown, creates reproducible
locks, and applies only constrained presentation data after semantic composition. Raw research bytes,
vendor assets, source filesystem paths, and research prompts never enter generation.

The generic profile is published for synthetic generation. Two official-public-source-backed
vendor-inspired candidates (WellSky and AlayaCare) and one authorized-evidence Careficient-inspired
candidate are versioned and conformance-tested and may be used only as qualified synthetic previews
while independent legal review remains pending. The Careficient candidate applies an evidence-backed
dense monochrome layout token; its clinical text and fields remain semantic-AST projections, not
copied vendor forms. Clinical semantic hashes exclude presentation; a separate presentation hash
includes the exact profile lock and applied presentation artifacts. The profile-lock hash also
participates in run-ID derivation.

Coverage reports distinguish available evidence-backed profiles from profiles selected by scenario
fixtures and preserve clinical, visual, legal, FHIR, and C-CDA gaps as blocking states.

Phase 4 adds a catalog-driven document boundary. The taxonomy contains the guide's 17 industry
families; 13 complete definitions span all six Phase 4 priorities. Definitions own standards
metadata and workflow/section/field rules. A pure fixture materializer and validator exercise four
fixture classes per type, while the application host renders positive fixtures through the existing
Playwright provider.

The motor-vehicle polytrauma implementation expands the scenario, case-ledger, and record-state
contracts with ledger-backed catalog sections for all 13 defined industry types. Other archetypes do
not gain those documents implicitly. `DocumentAst.documentType` remains a catalog-resolved stable
string, and the shared renderer still has no family-specific provider branches. FHIR and C-CDA mappings are explicitly
`mapped-not-yet-emitted` for standalone Phase 4 fixtures until a compatible ledger is supplied.

Phase 5 adds a pure Structured Export context between document composition and run-bundle
packaging. It projects the controlled ledger and actual record state into a FHIR R4 document Bundle
for every document and selected C-CDA R2.1 documents. Each FHIR Bundle begins with Composition,
resolves all references internally, links its PDF through DocumentReference, carries a synthetic
security label, and includes Provenance. Unsupported source-model resource families are explicit
gaps rather than inferred resources.

DocumentAst, FHIR, and emitted C-CDA are normalized back to a common surface snapshot. Bundle
validation then checks those snapshots and required PDF-visible text. Structured JSON remains
strictly schema validated and enveloped; raw C-CDA XML has an exact byte hash and metadata twin.
The configured internal profile validators pass offline. External HL7 validator/Schematron
certification remains a declared gate.

Proprietary export is a provider port behind a versioned authorization record. With no authorized
product/version specification in the repository, the gate remains closed and the run records that
state as a successful safety control, not as a vendor export capability.

Phase 6 adds an Image Artifacts context after PDF rendering. The context owns transformation plans,
provenance validation, synthetic labeling, and failure-domain classification; it depends only on
provider ports. Separate providers own PDF.js/canvas rasterization, visible synthetic overlays,
scanner degradation and image-only PDF creation, and Explicit VR Little Endian DICOM encoding.

Every native and degraded image is retained with its immediate source byte hash. Scanner plans
declare `document-intelligence` as the expected failure domain and cannot carry clinical mutation
IDs. The bundle therefore distinguishes OCR/ingest behavior from clinical semantic mistakes while
the canonical semantic hash remains based on ledger, record, documents, and expected QA.

DICOM remains a separate, non-diagnostic projection. The current provider emits only a visibly
synthetic Secondary Capture calibration image, DICOMweb JSON metadata, and synthetic FHIR linkage
identifiers. It does not add diagnostic content to the case ledger. Internal profile and Part 10
checks pass offline; external DICOM conformance validation remains explicitly not integrated.

Phase 7 keeps those contexts in a modular monolith while adding separate API and worker composition
roots. PostgreSQL is the shared service-state adapter. Campaign submission stores the plan, work
items, and outbox records in one transaction. Queue claims use expiring leases and `FOR UPDATE SKIP
LOCKED`; a retry replays the whole deterministic generation from its embedded scenario snapshot.
Every protected table has tenant/workspace composite keys and forced row-level security, with scope
set locally in each transaction.

The worker deliberately retains tenant/workspace-scoped local scratch because the existing
run-bundle exporter creates a self-contained directory and validates exact local bytes. The queue
also prevents identical scenario content from being leased concurrently in one workspace.
Physical scratch and output locations are excluded from the generation-provenance projection. Run
identity includes the exact scenario-content hash and the output-affecting configuration/prompt
hash, preventing an operational relocation from changing an existing bundle while ensuring a real
deterministic-input change receives a new run ID. The PDF provider replaces Chromium's wall-clock
creation/modification metadata with the document's controlled authored timestamp before hashing,
so byte-level reproducibility also holds across separate worker executions.
Publication begins only after validation passes. Filesystem publication prefers swapping an entire
directory; when the filesystem rejects directory rename, it copies into the scoped destination and
writes `COMPLETED.json` last. MinIO likewise uploads immutable files under a scoped prefix and writes
`COMPLETED.json` last. Consumers receive locators only from a completed logical generation record.

Generation Studio remains a presentation application over the service API. Its React client is
built by Vite and served by the API as same-origin static JavaScript and CSS; clinical and persisted
behavior stays behind the service boundary. The browser never opens raw `file://` or `s3://`
locators. Local Service mode and the CLI share `output/runs` as one
filesystem repository. A read-through filesystem index projects atomically completed CLI bundles as
local-scope campaign/run records without copying them, while service publications retain scoped
completion markers in the same root. The provider-backed reader verifies scope, manifest identity
and canonical hash, declared artifact identifier, safe relative path, previewable media type, and
byte hash. The variant detail projection reads expected issues from that bundle's verified
expected-QA ledger rather than inferring clinical state. In a filesystem-backed loopback profile, a
separate provider verifies the bundle before the host API asks the operating system to reveal the
validated PDF directory. An explicitly containerized API can instead use the authenticated
loopback host companion. Neither path is serialized to the browser, and the action is unavailable
to bearer-only and hosted sessions.
Scenario submission calls the same controlled compiler used by generation rather than reproducing
compiler rules in browser code.

Patient-profile authoring is separate from vendor presentation profiles. The user supplies a
memorable patient name and optional everyday description; a constrained language-model request
authors a complete clinical definition. The API validates and de-duplicates that definition, assigns
a content-derived internal model identity, and stores it for immediate scenario use. The scenario
embeds the immutable definition, and simulation materializes it into typed condition, medication,
order, care-plan, and assessment facts. Internal stable identity preserves tenant isolation and
ledger traceability, but the UI does not expose IDs, archetype configuration, publication status, or
a profile-review lifecycle. Vendor
profiles remain an independent presentation-only concept and never select patient facts.

Local bearer authentication is restricted to the loopback Tilt profile. Compose runs only
third-party PostgreSQL and telemetry infrastructure; the API and worker run as host processes. The
hosted profile uses OIDC signature, issuer, audience, and signed tenant/workspace claims; request scope headers cannot
override them. The local Studio receives only an opaque, process-local, host-only `HttpOnly`
browser-session cookie mapped to the configured default scope; the API bearer is never sent to
browser JavaScript. Loopback Host/Origin validation and a custom same-origin request marker bound
this convenience to the local UI. A trusted deployment flag enables it only in the
loopback-published Service profile. Hosted OIDC neither issues nor accepts the local Studio session.
TLS ingress and identity-provider operations remain deployment responsibilities.
Telemetry contracts permit only operational metadata, not scenario bodies or generated clinical
content. Review and retention workflows are auditable state machines, but approval qualifications
and destructive deletion are intentionally outside automated authority.
