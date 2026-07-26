# Synthetic EMR Factory

A deterministic synthetic clinical-world simulator and document factory for evaluating healthcare
record QA systems. The source of truth is a typed case ledger; PDFs, canonical JSON, FHIR R4,
selected C-CDA, and expected QA findings are projections of that ledger.

The implemented foundation generates one valid, immutable base packet for both a focused
four-document QA case and longitudinal home-health/hospice episode sets. A user may explicitly
request an immutable custom variant linked to that base and select only the targeted QA failures it
should contain; variants are never created as a generic automatic matrix. Phase 2 includes two
controlled archetypes per program, 21 post-acute document types, and eight typed QA-rule families spanning
medications, orders, plans of care, allergies, authentication, interdisciplinary alignment,
recertification timing, and discharge continuity.

Scenario authors can optionally replace the default single instance of any included document type
with a controlled occurrence schedule. Occurrences carry a stable ID, event meaning, sequence, and
due time through encounters, semantic ASTs, QA evidence, PDFs, images, FHIR, and C-CDA. The recurrent
home-health fixture demonstrates multiple routine and PRN visits, discipline visits, OASIS initial /
resumption-of-care / update assessments, orders and profile snapshots, care-plan and IDT reviews,
signature-log snapshots, and recertifications.

All four longitudinal archetypes carry typed controlled assessment profiles. Every applicable
document receives patient/episode context and purpose-specific assessment, medication, order, or
care-plan snapshots from temporally eligible ledger facts. A shared density gate covers every
document, while the richer heart-failure slice retains stricter per-document thresholds across all
16 home-health document types. OASIS-E2 and HOPE artifacts are synthetic controlled summaries:
they do not reproduce complete official instruments or claim submission/conformance fidelity.

Phase 3 adds an isolated evidence pipeline, a published generic profile, and two
official-public-source-backed vendor-inspired candidates. Every profile property is evidence-linked
or explicitly unknown. Candidate profiles can be used only as clearly labeled synthetic previews;
they make no compatibility, replica, or endorsement claim and remain unpublished pending independent
legal review.

Phase 4 adds a 17-family industry taxonomy and 13 complete document definitions across ambulatory,
acute/ED, surgery, diagnostics, rehabilitation, and behavioral health. Fifty-two controlled fixture
cases validate through the shared semantic AST. A typed motor-vehicle polytrauma continuum now
projects those 13 definitions from ledger facts alongside the 21 post-acute types, making 34
scenario-selectable document types while preserving exact source-fact traceability.

Phase 5 adds FHIR R4 document Bundles, selected C-CDA R2.1 XML, exact structured provenance,
round-trip validation, and PDF/structured agreement gates to every normal generation run. A strict
authorization contract and provider port exist for proprietary output, but no vendor adapter is
claimed without a product/version specification authorized by one of the guide's allowed sources.

Phase 6 adds native page PNGs, visibly synthetic stamp/handwriting overlays, scanner-degraded JPEGs,
validated image-only PDFs, and a non-diagnostic DICOM Secondary Capture calibration object to every
normal run. All transformation parameters and byte hashes are retained. Scanner artifacts are
classified as document-intelligence challenges with no clinical mutations, and DICOM pixels are
burned in as `SYNTHETIC` and `NOT DIAGNOSTIC`.

Phase 7 adds idempotent campaigns, an asynchronous tenant-scoped API, recoverable PostgreSQL work
leases, strict worker-side prepublication validation, atomic filesystem and MinIO bundle
publication, coverage/dashboard and validation-only Template Studio views, independent-role review
records, persisted dry-run retention decisions, OIDC/JWKS hosted authentication, and OTLP traces.
The local Tilt profile runs the API and worker on the host and uses Compose only for PostgreSQL, the
collector, and Jaeger. Host processes share `output/runs` as the filesystem bundle repository;
hosted deployments can continue to select MinIO.

The local/service-profile Generation Studio at `http://127.0.0.1:4310/generation-studio` adds a
React client built with Vite and a document library with patient-profile/scenario grouping and
variant-first file-tree navigation. Bundle rows are ordered by creation time descending and start
collapsed with a normal-weight, single-line summary. Long scenario names truncate so the
right-aligned document-type count and creation date/time remain visible; expanding a row reveals its
pipeline, bundle, variant, and document details.
Variant items explain their controlled purpose, drill into chronologically sorted documents with
their canonical occurrence dates, and show expected issues from the hash-verified QA ledger. The
authenticated right pane can switch among each document's PDF, canonical and presentation JSON,
FHIR R4, available C-CDA, and image projections. Document JSON formats use a read-only Monaco
viewer, while the scenario editor provides synchronized JSON-Schema Form and editable Monaco JSON
tabs; both are served locally with the
Studio. Filesystem-backed loopback
deployments can also reveal a variant's PDF directory in the operating-system file browser without
exposing a raw storage locator to browser JavaScript. Generation-run history remains a separate view,
alongside assistant-guided scenario and targeted-variant drafting. The Patient profiles tab asks
only for a memorable name and an optional everyday description. Codex authors a complete new typed
clinical definition with realistic generic medications, orders, care-plan needs, and assessment
facts; the API validates, de-duplicates, assigns its internal identity, and saves it for immediate
use. The UI does not ask for a profile ID, expose an archetype,
or require review/publication. Create scenario automatically starts from the controlled scenario
that matches that profile, while the typed ledger remains the source of clinical facts. Scenario IDs
and seeds are assigned automatically. A separate document-presentation selector offers the generic profile
and clearly labeled public-evidence vendor-inspired previews. Because current public evidence does
not establish vendor print colors or most layout details, those candidates use visibly distinct,
constrained synthetic comparison themes with an on-document disclaimer; the themes are not claims
about vendor appearance. Scenario suggestions still pass the strict schema and controlled compiler, variant
suggestions can select only failures declared by the completed base scenario, and neither assistant
action creates a run. The loopback Studio opens with an automatic, fixed-scope browser session, so local API
credentials and tenant/workspace fields are not exposed in its UI.

Every artifact is synthetic and marked `SYNTHETIC - NOT FOR CLINICAL USE`. Nothing generated by
this project is intended for diagnosis, treatment, or real clinical use.

## Requirements

- Node.js 24 or later
- pnpm 11 or later
- Docker Desktop / Docker Compose for local third-party infrastructure
- Tilt 0.37 or later for the recommended Generation Studio workflow
- Playwright Chromium (`pnpm exec playwright install chromium`) for direct host-side CLI generation
- An installed and signed-in Codex CLI for the recommended Studio's default authoring path; the
  deterministic recorded provider remains available for offline tests and explicit fallback

## Run the UI (recommended)

```text
pnpm install
pnpm ui
```

`pnpm ui` runs Tilt. Tilt initializes ignored local credentials, starts PostgreSQL, OpenTelemetry
Collector, and Jaeger through Compose, then runs the API and worker directly on the host. Open
Generation Studio from the Tilt link at `http://127.0.0.1:4310/generation-studio`. `pnpm dev` is an
alias for the same workflow.
Generated documents appear in the Studio library after its background worker completes them.
Bundles previously created with `pnpm synth generate` below `output/runs/` appear in the same
library automatically; no import or copy step is required.

```text
pnpm ui:status  # show local services
pnpm ui:logs    # follow API and worker logs
pnpm ui:stop    # stop the Tilt resources; generated Docker volumes are retained
```

The Studio uses its own fixed-scope local browser session, so you do not need to copy API tokens or
tenant/workspace IDs into the UI. If an API restart rotates that session, Studio renews it once and
retries the unauthenticated request without reloading or discarding an in-progress form.

The default UI launches the authenticated Codex CLI directly from the host API process. Archetype authoring is configured
for `gpt-5.6-sol` with `max` reasoning effort and a quality-first timeout; strict structured output
and server validation still control what can enter the ledger. Model credentials remain in the
host CLI and are not exposed to browser JavaScript. Automated tests and the background generation
worker continue to use the deterministic recorded provider offline.

PowerShell:

```powershell
$env:SYNTHETICEMR__AI__PROVIDER = 'recorded'
pnpm ui
```

macOS/Linux:

```bash
SYNTHETICEMR__AI__PROVIDER=recorded pnpm ui
```

The Codex adapter runs in an isolated read-only temporary workspace with web search disabled. The
API health endpoint reports an unhealthy dependency if the host CLI is missing or not
authenticated. Use the override above only when deterministic offline fallback behavior is
preferred.

## CLI workflow (optional)

```text
pnpm install
pnpm exec playwright install chromium
pnpm synth scenario:validate fixtures/cases/hh-heart-failure.yaml
pnpm synth generate fixtures/cases/hh-heart-failure.yaml
pnpm synth campaign:validate fixtures/cases
pnpm synth coverage fixtures/cases
pnpm synth industry:validate
pnpm synth industry:coverage
pnpm synth industry:render
pnpm agent:verify
```

Generated, self-contained run bundles are written below `output/runs/`. Default generation and all
automated tests are offline and use the deterministic recorded language-model provider.

To run the same Tilt profile without the pnpm alias:

```text
tilt up --port 10351
pnpm service:test:integration
```

Open `http://127.0.0.1:4310/generation-studio`; the loopback-published Service profile connects the
Studio automatically to the default `syn-tenant-local` / `syn-workspace-default` scope. Direct API
clients still use the generated local bearer token and explicit scope headers.

See [service mode](docs/service-mode.md) for authentication, endpoints, operations, and the explicit
production deployment gates.

## CLI

`pnpm synth` is the non-UI command surface. `pnpm cli:dev` retains the old watch-mode CLI entry point.

```text
pnpm synth scenario:validate <scenario>
pnpm synth generate <scenario>
pnpm synth campaign:validate [scenario-directory]
pnpm synth campaign:generate [scenario-directory] [--program=home-health|hospice]
pnpm synth coverage [scenario-directory]
pnpm synth industry:validate
pnpm synth industry:coverage [--output=<directory>]
pnpm synth industry:render [--output=<directory>]
pnpm synth resume <run-id-or-directory>
pnpm synth validate <run-bundle-directory>
pnpm synth inspect <run-bundle-directory>
pnpm synth compare <run-bundle-a> <run-bundle-b>
pnpm synth catalog:lint
pnpm synth vendor:research <research-task.json> --enable-network-research
pnpm synth vendor:validate <profile.json> --evidence-set=<evidence-set.json>
pnpm synth vendor:lock <profile.json> --evidence-set=<evidence-set.json>
pnpm synth provider:health [recorded|codex-cli]
```

Set `--ai-provider=codex-cli` only for an explicitly requested interactive run. Clinical content is
sent to `codex exec` over standard input inside an ephemeral Git workspace with user configuration
and rules ignored, a read-only sandbox, approvals disabled, web search disabled, and a strict output
schema. Default tests never invoke a live model.

Research mode is separate from patient generation: it is disabled by default, requires an explicit
flag and official-domain allowlists, retains hashes/metadata rather than source bodies, and writes to
`vendor-evidence/` rather than generation output.

The Phase 2 clinical/visual gates and Phase 3 independent legal-review gate are intentionally
blocking. Scenario and industry coverage commands expose remaining gaps. Phase 5 and Phase 6 use
strict offline repository profiles; external HL7/DICOM validation, Schematron certification, and
the first actually authorized proprietary adapter remain blocked by missing external
authority/tooling.

The Phase 7 Tilt/Compose profile and end-to-end service path are operationally tested, but they are not a
production security, availability, disaster-recovery, or compliance certification. Hosted TLS,
identity-provider and secret operations, HA/backups, tenant registry, and qualified human approvals
remain external responsibilities. Retention is dry-run only, and Template Studio cannot publish.

## Architecture

See [the implementation guide](docs/agent-implementation-guide.md),
[implementation status](docs/implementation-status.md), [the architecture](docs/architecture.md),
[service mode](docs/service-mode.md), the root [agent instructions](AGENTS.md), and the accepted
decisions in `adr/`.
