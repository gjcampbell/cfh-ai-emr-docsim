# Service mode

Phase 7 adds an asynchronous modular-monolith service profile. The API plans tenant-scoped work in
PostgreSQL; the worker leases an immutable scenario snapshot, generates into local scratch, runs the
strict CLI bundle validator, and publishes completed bundles to MinIO. `COMPLETED.json` is written
last so a partial object prefix is never returned as a completed run.

## Local startup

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
- MinIO console: `http://127.0.0.1:9001`
- Jaeger traces: `http://127.0.0.1:16686`
- PostgreSQL: `127.0.0.1:5432`

The service API token is the generated `api_token` secret. Local authenticated requests require
`Authorization: Bearer`, `X-Synthetic-Tenant-Id`, and `X-Synthetic-Workspace-Id`. The default worker
polls `syn-tenant-local` / `syn-workspace-default`.

Generation Studio keeps the local bearer token and scope only in browser `sessionStorage`. It can
list campaigns and runs, open only manifest-declared PDF/image artifacts from completed published
bundles, validate and submit controlled scenario templates, and create immutable clinical-archetype
draft revisions. Bundle bytes are proxied through the authenticated API: raw filesystem and MinIO
locators are never exposed as directly navigable document URLs, and artifact hashes are checked
before preview.

Clinical-archetype drafts record proposed document obligations and content-density targets. They
are always marked `not-published`, require clinical and visual review, and cannot be selected for
generation. Catalog publication and patient-ledger materialization for new archetypes remain a
separate future capability.

Useful verification commands:

```text
pnpm service:test:integration
pnpm agent:verify
docker compose logs -f generator-api generator-worker
docker compose down
```

The integration command checks PostgreSQL row-level scope isolation and exclusive leasing, then
performs a real MinIO publication and idempotent retry. Volumes are retained by ordinary `down`.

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
mode, scope headers do not grant access. The example `.synthetic.example` endpoints are deliberate
placeholders and cannot be deployed unchanged.

The repository does not claim a production-certified hosted service. A deployment owner must still
supply and validate TLS ingress, a real identity provider and claim policy, secret management and
rotation, network policy, PostgreSQL/MinIO high availability and backup/restore, monitoring/SLOs,
capacity testing, vulnerability management, and disaster recovery. The current worker discovers
only its configured default scope; safe multi-scope discovery requires a reviewed tenant registry.

Human review state enforces immutable target hashes, independent submitter/reviewer identities, and
required clinical/visual or legal roles. It cannot establish reviewer qualifications or manufacture
the outstanding human approvals. Retention remains evaluation-only; no destructive deletion route
exists.
