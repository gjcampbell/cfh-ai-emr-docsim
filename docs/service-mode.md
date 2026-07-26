# Service mode

Phase 7 adds an asynchronous modular-monolith service profile. The API plans tenant-scoped work in
PostgreSQL; the worker leases an immutable scenario snapshot, generates into local scratch, runs the
strict CLI bundle validator, and publishes completed bundles into the shared `output/runs`
filesystem repository. Service publication prefers an atomic final directory rename. Filesystems
such as Docker Desktop Windows bind mounts that reject that rename instead copy into the scoped
destination and write `COMPLETED.json` last; the index never exposes a scoped directory before that
marker exists. Direct CLI generation atomically renames its complete scenario/run directory. The
local API indexes both layouts through the same filesystem adapter.

## Local startup

For normal local UI use, run:

```text
pnpm install
pnpm ui
```

This runs Tilt on `http://localhost:10351`, which initializes local secrets, starts PostgreSQL,
OpenTelemetry Collector, and Jaeger through Compose, waits for that infrastructure, and runs the API
and worker on the host. The Tilt dashboard links to
`http://127.0.0.1:4310/generation-studio`. `pnpm dev` is an alias for this command. Tilt owns the API
and worker Node processes directly (without a nested package-manager process tree), so a resource
update or shutdown releases the API port before its replacement starts. Use `pnpm ui:status`,
`pnpm ui:logs`, and `pnpm ui:stop` for routine operation.

The equivalent direct Tilt command is:

```text
pnpm install
tilt up --port 10351
```

`service:init` creates random development credentials under the ignored
`deployments/local/secrets/` directory and never overwrites existing files. It maintains separate
container-network and host-loopback PostgreSQL connection files derived from the same generated
password. Local endpoints bind to loopback only:

- API health: `http://127.0.0.1:4310/health`
- Generation Studio: `http://127.0.0.1:4310/generation-studio`
- Jaeger traces: `http://127.0.0.1:16686`
- PostgreSQL: `127.0.0.1:5432`

The service API token is the generated `api_token` secret. Local CLI and direct API requests require
`Authorization: Bearer`, `X-Synthetic-Tenant-Id`, and `X-Synthetic-Workspace-Id`. The default worker
polls `syn-tenant-local` / `syn-workspace-default`.

Generation Studio opens already connected. On the loopback Studio route, the API issues an opaque,
process-local, host-only browser-session cookie that is `HttpOnly`, `SameSite=Strict`, and fixed to
the configured default tenant/workspace. The API token and scope controls are not placed in HTML,
JavaScript, `localStorage`, or `sessionStorage`. Studio requests also carry a same-origin-only custom
marker; the session is rejected for non-loopback hosts, mismatched origins, and requests without the
marker. Refreshing Studio reissues the current process session; restarting the API rotates it and
invalidates the old cookie. After an unauthorized response, the loopback Studio renews the session
and retries the request once without reloading or discarding in-progress form state. This behavior
additionally requires the trusted deployment setting
`service.api.automaticLocalStudioSession=true`, which is enabled only by the loopback Tilt and
Service profiles and must remain disabled for other network topologies. It is a trusted-local-machine
convenience, not a hosted identity mechanism. Cookies do not isolate ports, so unrelated local
processes remain part of that trusted-machine boundary.

Studio opens on a document-centric library. It collapses duplicate publications of the same bundle
set while preserving distinct historical generation snapshots, groups documents under the patient
archetype and scenario, and lists the valid base plus any explicitly requested custom targeted
variants with their author-supplied explanations. A base detail pane can submit one custom variant
request from the currently selected document by choosing a compatible comparison document. That
exact canonical document pair determines the controlled rule, is retained in the immutable request,
and does not alter the base or create a generic variant matrix. A clean scenario does not have to
predeclare mistakes: the API validates both document IDs against the completed base and derives a
new target-only scenario snapshot with the canonical mutation configuration. Unsupported pairs are
not offered and are rejected by the API. Creating a new complete base bundle remains available;
adding missing routine documents is valid-base authoring, not a defect variant.
Older six-way bundle sets remain browseable as legacy history.
The scenario card shows the producing pipeline version and every variant shows its immutable bundle
run identifier, so older snapshots remain distinguishable. Expanding a variant lists its documents
by canonical occurrence date and displays that date on every row;
scenario bundles are ordered by creation time descending and start collapsed with a normal-weight,
single-line summary. Long scenario names truncate before the right-aligned document-type count and
creation date/time, and remaining metadata is shown after expansion. The Studio UI is a React client
built with Vite and served from same-origin API assets.
its detail pane shows a collapsed-by-default expected-issues disclosure read from the bundle's
expected-QA ledger. Generation-run history remains available on a separate tab. Studio opens only
manifest-declared artifacts from complete indexed bundles. The right pane can preview rendered and
image-only PDFs, native/overlay/degraded page images, canonical document and presentation JSON,
FHIR R4 document JSON, and available C-CDA XML/model JSON. Document JSON renders in a read-only
Monaco viewer and the Scenario editor offers synchronized JSON-Schema Form and editable Monaco JSON
tabs; both load from
same-origin service assets with no CDN dependency. Studio also validates and submits
controlled scenario templates and creates ready-to-use patient profiles from a memorable name and
an optional plain-language description. Codex authors a complete schema-constrained clinical
definition, and the API validates and de-duplicates it before saving. Profile IDs, clinical-model
identifiers, publication status, and review controls are not exposed in Studio. Create scenario can
select a saved profile; the Studio then embeds its canonical clinical definition and hides the
template selector so it is not presented as a second patient choice. The scenario authoring
assistant receives the immutable profile record, a matching care-program scaffold, and an optional plain-language request, then
requires the strict scenario schema, profile constraints, and compiler to accept the result. It may
adjust scheduling but cannot replace ledger facts. The profile-selected document set is authoritative;
no program-wide packet is added. Scenario identity and seed are assigned automatically. The
clinical definition carries a typed phased RN visit schedule whenever its orders prescribe
recurring nursing visits. The compiler expands each phase into deterministic RN visit-note
obligations, so an order for twice-weekly visits for three weeks followed by weekly visits for five
weeks produces eleven notes. Explicit scenario occurrences override the profile schedule. A narrow
compatibility adapter recognizes that phased schedule in previously saved nursing-order text.
document-presentation selector is independent of the patient definition and lists the generic
profile plus clearly labeled public- or authorized-evidence-backed vendor-inspired synthetic
previews. Candidate PDFs state their qualification on the document. The Careficient-inspired
candidate uses an evidence-backed dense monochrome form token without copying proprietary form
content; other comparison-only themes remain application-owned synthetic styling. Creating
or editing those profiles remains repository-managed under `catalogs/vendor-profiles` and
`vendor-evidence/evidence-sets`; compatibility claims still require publication and legal review.
The targeted-variant assistant can suggest only the controlled failure supported by the selected
base-document pair (or, for historical clients, failures already declared by the completed base
scenario). Suggestions populate reviewable UI state and never enqueue generation. Bundle bytes are
proxied through the authenticated API: raw
filesystem and MinIO locators are never exposed as directly navigable document URLs, and artifact
hashes are checked before preview. Binary documents, XML, and images use exact byte hashes. Wrapped JSON
artifacts, including the canonical document export and expected-QA ledger, validate envelope identity plus the canonical data hash
recorded by the manifest.

Each variant item offers a ZIP download containing every document in the currently selected preview
format. The format preference persists while moving between documents and falls back only when a
document does not provide that projection. The authenticated API accepts only the closed preview
artifact-type set, revalidates the completed bundle manifest and each selected artifact's identity,
and creates ZIP entries from safe manifest-relative paths. This works for filesystem and MinIO
publication without returning either provider's storage locator to browser JavaScript.

Local Tilt processes access the same host `output/runs` directory. Service-worker bundles are stored
as `tenant/workspace/run`; direct CLI bundles remain `scenario/run`. The filesystem index
validates manifest identity, canonical manifest and scenario-envelope hashes, synthetic labeling,
path containment, and local scope before exposing either layout. Existing CLI bundles therefore
appear automatically after a Studio refresh—there is no import, copy, or PostgreSQL seeding step.
Hosted mode remains free to select MinIO and does not expose unscoped local CLI directories.

Patient profiles are a user-facing patient concept, not a publication or governance object. A user
provides a name and optional everyday description; the configured LLM proposes a complete original
clinical definition with a primary condition, realistic generic medications, orders, care plan,
dense assessment, program-compatible documents, and a typed RN visit schedule when recurring
nursing frequency is ordered. The API deterministically completes mandatory
baseline documents for the selected program, validates clinical ranges and consistency, rejects
duplicate conditions and materially similar saved profiles, and assigns a content-derived internal
ID. A saved profile is usable immediately and has no review or published/not-published lifecycle.
Existing legacy proposal rows are normalized when read so they can be used without resubmission.
Generated ledgers and documents use the saved profile name as the synthetic patient display identity
and a patient-ID-based `.example` email. Repository fixtures without a source profile retain their
deterministic placeholder identity.

Service mode composes authoring through the same `LanguageModelProvider` boundary used by document
narrative realization. The local Tilt API invokes the installed host Codex CLI for strict synthetic
patient-profile, scenario, and targeted-variant authoring requests. Codex credentials and raw
storage paths do not enter the browser. Codex defaults to `gpt-5.6-sol` with `max` reasoning effort;
tests and the background generation worker remain recorded and offline.

Useful verification commands:

```text
pnpm service:test:integration
pnpm agent:verify
pnpm ui:logs
pnpm ui:stop
```

The integration command checks PostgreSQL row-level scope isolation and exclusive leasing plus
filesystem publication, indexed CLI discovery, hash validation, and idempotent retry. PostgreSQL and
its data volume are retained by ordinary `down`; worker scratch remains under ignored host `tmp/`,
and generated bundles remain in `output/runs`.

An existing PostgreSQL volume created before Generation Studio needs the idempotent `002` migration
once before persisted patient profiles are used:

```text
Get-Content deployments/postgres/002_generation_studio.sql -Raw | docker compose exec -T postgres psql -U synthetic_service -d synthetic_emr
```

Fresh Compose volumes apply both numbered migrations automatically.

## API slice

Implemented routes include scenario validation, single generation submission, batch campaigns,
campaign work/run listings, generation status/resume/bundle locators, catalog reads, coverage JSON
and dashboard HTML, human review submission/decisions, retention dry-run evaluation history, and a
validation-only Template Studio. Generation submission and campaign planning require an
`Idempotency-Key`.

Generation Studio adds workspace-wide campaign/run listing, controlled scenario-template and schema
reads, assistant-backed patient-profile create/list/get, and completed-bundle manifest/artifact reads. The
scenario validation and submission routes invoke the controlled compiler after JSON-schema
validation, so a schema-valid but unsupported clinical packet is rejected before queueing.

Resume is whole-run recovery. It can requeue queued, expired, or failed work when attempts remain;
it rejects a completed run, an active lease, and an exhausted run. A retry starts from the immutable
scenario snapshot and never exposes a partial local bundle.

Bundle identity is independent of deployment layout. The generation provenance snapshot includes
the generation-pipeline version and output-affecting provider/model, prompt, rendering, export,
watermark, and image settings, while excluding scratch/output paths, credentials, timeouts,
retention, and service topology. The run ID includes both the immutable scenario-content hash and
that generation-provenance hash, so moving a worker preserves idempotency while changing a
deterministic input creates a new immutable run.

## Hosted boundary

`config/appsettings.Hosted.json` selects OIDC JWT validation. The API verifies the signature through
the configured remote JWKS, exact issuer and audience, and signed tenant/workspace claims. In hosted
mode, `automaticLocalStudioSession` is false; no local session cookie is issued, and scope headers
and local Studio cookies do not grant access. The example
`.synthetic.example` endpoints are deliberate placeholders and cannot be deployed unchanged.

The repository does not claim a production-certified hosted service. A deployment owner must still
supply and validate TLS ingress, a real identity provider and claim policy, secret management and
rotation, network policy, PostgreSQL/MinIO high availability and backup/restore, monitoring/SLOs,
capacity testing, vulnerability management, and disaster recovery. The current worker discovers
only its configured default scope; safe multi-scope discovery requires a reviewed tenant registry.

Human review state enforces immutable target hashes, independent submitter/reviewer identities, and
required clinical/visual or legal roles. It cannot establish reviewer qualifications or manufacture
the outstanding human approvals. Retention remains evaluation-only; no destructive deletion route
exists.
