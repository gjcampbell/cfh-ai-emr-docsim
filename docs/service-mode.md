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

This initializes local secrets if necessary, builds and starts the complete Compose profile, waits
for the API to become healthy, and opens `http://127.0.0.1:4310/generation-studio`. `pnpm dev` is an
alias for this UI-first command. Use `pnpm ui:status`, `pnpm ui:logs`, and `pnpm ui:stop` for routine
operation.

The equivalent manual startup is:

```text
pnpm install
pnpm service:init
docker compose up -d --build
docker compose ps
```

`service:init` creates random development credentials under the ignored
`deployments/local/secrets/` directory and never overwrites existing files. Local endpoints bind to
loopback only:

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
`service.api.automaticLocalStudioSession=true`, which is enabled only by the loopback-published
Service profile and must remain disabled for other network topologies. It is a trusted-local-machine
convenience, not a hosted identity mechanism. Cookies do not isolate ports, so unrelated local
processes remain part of that trusted-machine boundary.

Studio opens on a document-centric library. It collapses duplicate publications of the same bundle
set while preserving distinct historical generation snapshots, groups documents under the patient
archetype and scenario, and lists the valid base plus any explicitly requested custom targeted
variants with their author-supplied explanations. A base detail pane can submit one custom variant
request by selecting the exact rule failures to impose; this does not alter the base or create a
generic variant matrix. Older six-way bundle sets remain browseable as legacy history.
The scenario card shows the producing pipeline version and every variant shows its immutable bundle
run identifier, so older snapshots remain distinguishable. Expanding a variant lists its documents
by canonical occurrence date and displays that date on every row;
each scenario bundle starts collapsed with a normal-weight
`scenario · document-type count · generation date` summary, and its remaining metadata is shown
after expansion. The Studio UI is a React client built with Vite and served from same-origin API
assets.
its detail pane shows a collapsed-by-default expected-issues disclosure read from the bundle's
expected-QA ledger. Generation-run history remains available on a separate tab. Studio opens only
manifest-declared artifacts from complete indexed bundles. The right pane can preview rendered and
image-only PDFs, native/overlay/degraded page images, canonical document and presentation JSON,
FHIR R4 document JSON, and available C-CDA XML/model JSON. Document JSON renders in a read-only
Monaco viewer and the Scenario editor offers synchronized JSON-Schema Form and editable Monaco JSON
tabs; both load from
same-origin service assets with no CDN dependency. Studio also validates and submits
controlled scenario templates and creates immutable
patient-profile proposals. Create scenario can select one of those saved proposals; the Studio then
uses a dedicated typed clinical implementation and hides the template selector so it is not
presented as a second patient choice. The scenario authoring assistant receives the immutable profile
record, that implementation's controlled scenario, and an optional plain-language request, then
requires the strict scenario schema, profile constraints, and compiler to accept the result. It may
adjust scheduling but cannot replace ledger facts. The profile-selected document set is authoritative;
no program-wide packet is added. Scenario identity and seed are assigned automatically. The
document-presentation selector is independent of the patient definition and lists the generic
profile plus clearly labeled evidence-backed vendor-inspired synthetic previews. Candidate PDFs use
distinct controlled comparison themes and state on the document that the theme is not evidence of
vendor appearance; actual evidence-backed properties remain separate from those synthetic themes. Creating
or editing those profiles remains repository-managed under `catalogs/vendor-profiles` and
`vendor-evidence/evidence-sets`; compatibility claims still require publication and legal review. The targeted-variant assistant can suggest only the rule failures already
declared by the completed base scenario. Both actions populate reviewable UI state and never enqueue
generation. Bundle bytes are proxied through the authenticated API: raw
filesystem and MinIO locators are never exposed as directly navigable document URLs, and artifact
hashes are checked before preview. Binary documents, XML, and images use exact byte hashes. Wrapped JSON
artifacts, including the canonical document export and expected-QA ledger, validate envelope identity plus the canonical data hash
recorded by the manifest.

When the loopback Service profile uses filesystem publication, each variant item also offers an
`Open folder` action. The server revalidates the fixed-scope local Studio session, completed-bundle
locator, manifest, and manifest-declared PDF directory. In containerized local mode it then sends
only the validated repository-relative directory to a bearer-authenticated companion bound to the
host loopback interface; that companion revalidates path shape and containment before asking the
host operating system to reveal it. `pnpm ui` starts the companion and `pnpm ui:stop` stops it. The
action is omitted for MinIO, hosted authentication, and bearer-only Studio sessions; the filesystem
path and bridge credential are never returned to browser JavaScript.

Local Service mode mounts `output/runs` into both the API and worker. Service-worker bundles are
stored as `tenant/workspace/run`; direct CLI bundles remain `scenario/run`. The filesystem index
validates manifest identity, canonical manifest and scenario-envelope hashes, synthetic labeling,
path containment, and local scope before exposing either layout. Existing CLI bundles therefore
appear automatically after a Studio refresh—there is no import, copy, or PostgreSQL seeding step.
Hosted mode remains free to select MinIO and does not expose unscoped local CLI directories.

Clinical-archetype drafts record proposed document obligations and content-density targets. They
are presented in Studio as reusable patient-profile proposals. Known document types and clinical
areas use multi-select controls rather than comma-delimited free text. Proposals are always marked
`not-published` and require clinical and visual review. They can constrain a reviewable scenario
suggestion through a maintained controlled baseline, but that does not publish the proposal or
provide custom patient-ledger materialization for a new archetype. Catalog publication and full
ledger materialization remain a separate future capability.

Service mode composes authoring through the same `LanguageModelProvider` boundary used by document
narrative realization. The default Compose profile uses the deterministic recorded adapter. With
`SYNTHETICEMR__AI__PROVIDER=codex-cli`, the API sends only strict synthetic authoring requests to the
bearer-authenticated loopback host companion, which invokes the installed host Codex CLI. The
companion permits only scenario-authoring and targeted-variant-authoring tasks; Codex credentials
and raw storage paths do not enter the browser or API container.

Useful verification commands:

```text
pnpm service:test:integration
pnpm agent:verify
docker compose logs -f generator-api generator-worker
pnpm ui:stop
```

The integration command checks PostgreSQL row-level scope isolation and exclusive leasing plus
filesystem publication, indexed CLI discovery, hash validation, and idempotent retry. PostgreSQL and
worker-scratch volumes are retained by ordinary `down`; generated bundles remain in `output/runs`.

An existing PostgreSQL volume created before Generation Studio needs the idempotent `002` migration
once before archetype drafting is used:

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
reads, clinical-archetype draft create/list/get, and completed-bundle manifest/artifact reads. The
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
