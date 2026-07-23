# ADR 0010: Scope service state and publish only completed run bundles

## Status

Accepted for the Phase 7 automated productization slice.

## Context

Batch generation needs an asynchronous, idempotent service path without turning the modular
monolith into premature microservices. A worker can fail after claiming work or while rendering a
multi-file bundle. Tenant state and object names must not cross workspace boundaries, and consumers
must never mistake a partial upload for a valid run. Operational telemetry must not contain scenario
or generated clinical content.

## Decision

Keep the API and worker as two processes over the same bounded contexts and provider ports.
PostgreSQL owns campaigns, immutable scenario snapshots, work items, logical generation-run records,
human reviews, retention evaluations, outbox/inbox records, and leases. Every service-state table
has a composite tenant/workspace key and forced row-level security. Each transaction sets the
authenticated scope locally before accessing protected tables. Workers claim with `FOR UPDATE SKIP
LOCKED`, avoid concurrently leasing the same scenario content hash in a workspace, heartbeat an
expiring lease, and recover expired work only when attempts remain. Scratch paths are also scoped by
tenant and workspace so identical deterministic run IDs cannot collide across scopes.

Generation continues in a local scratch directory through the existing offline application. The
worker runs the same strict bundle validator used by the CLI before invoking a publication provider.
Generation provenance is a deliberate projection of the pipeline version, output-affecting
settings, and the prompt asset; it excludes physical paths, credentials, timeouts, retention, and
service topology. Deterministic run IDs include the immutable scenario-content hash and this
provenance hash in addition to the variant and vendor-profile lock. A deployment relocation
therefore reuses identical run identity, while a real generation-input change cannot collide with
an already published immutable bundle. Output-affecting implementation releases must advance
`GENERATION_PIPELINE_VERSION`, which participates in the provenance hash; publication never
overwrites an older immutable bundle when a release was incorrectly left unchanged.
Chromium PDF wall-clock metadata is canonicalized to the document's controlled authored timestamp
before hashing so retries remain byte-identical rather than merely semantically equivalent.
Filesystem publication prefers an atomic directory rename. A filesystem that rejects the rename
(including Docker Desktop Windows bind mounts) receives the already validated files at the scoped
destination with `COMPLETED.json` written last; readers and the shared index use that marker as the
visibility boundary. MinIO publication likewise uploads every immutable bundle object under
`tenant/workspace/run`, then writes `COMPLETED.json` last. Repeating publication with the same
manifest hash is idempotent; a different hash for the same scoped run is rejected.
Published locators retain the run ID, manifest hash, byte count, synthetic classification, and
publication time.

The loopback Service profile uses the configured `output/runs` filesystem as the shared bundle
repository for direct CLI generation, worker publication, API reads, and Generation Studio. A
filesystem persistence adapter discovers final CLI `scenario/run` directories, verifies the
manifest and scenario envelopes, and projects them into the fixed local tenant/workspace without a
copy or import operation. Service publications remain under `tenant/workspace/run` and require a
completion marker. PostgreSQL continues to own mutable workflow and queue state; the filesystem is
authoritative for completed local bundle bytes.

The local Tilt profile runs the API and worker as host processes while Compose runs only PostgreSQL,
OpenTelemetry Collector, and Jaeger. The API therefore invokes the installed host Codex CLI without
mounting credentials into a container, reads and publishes the shared bundle repository directly,
and reveals a validated PDF directory through the host operating system. The worker remains pinned
to the recorded provider and offline generation policy. Containerized and object-storage profiles
may still use an explicit authenticated companion, but the local Tilt profile does not configure
one.

The service API supports local bearer authentication only for a loopback development deployment.
For the same loopback boundary, Generation Studio receives an opaque process-local browser-session
cookie mapped to the configured default tenant/workspace; the bearer token is never exposed to
browser JavaScript. The cookie is host-only, `HttpOnly`, `SameSite=Strict`, and accepted only with a
Studio-specific custom request header after loopback Host and optional Origin validation. An
explicit `Authorization` header always takes bearer precedence and cannot fall back to the browser
session. Restarting the API rotates the opaque session. This convenience does not extend to hosted
deployments.
The hosted configuration uses signed OIDC JWTs with a remote JWKS, exact issuer and audience checks,
and signed tenant/workspace claims; caller-supplied scope headers are ignored in that mode. The API
does not embed TLS or an identity provider. Those controls belong at the hosted ingress and identity
platform and must be independently operated and validated.

Human review targets and content hashes are immutable. A submitter cannot approve their own target,
and each required role gets one decision. Retention evaluation honors legal holds and pending
reviews but remains dry-run only. OpenTelemetry uses OTLP/HTTP JSON and exports only the contract's
operational metadata fields.

## Consequences

The Phase 7 slice can plan a campaign, recover a dead lease, generate and validate a run, publish a
complete bundle, and report its locator without a separate queue platform. PostgreSQL outbox/inbox
tables preserve a path to asynchronous fan-out later. A retry recomputes a whole deterministic run;
it does not continue inside a partly rendered local bundle.

The current worker polls one configured tenant/workspace scope. Production-wide scheduling requires
an explicit tenant registry or trusted scope-dispatch mechanism; bypassing row-level security is not
an acceptable shortcut. The local Tilt/Compose profile proves component integration but does not certify
production TLS, identity-provider governance, high availability, backups, restore objectives,
disaster recovery, or compliance. Human approvals and destructive retention execution also remain
outside automated claims.

## Standards and platform sources

- PostgreSQL row security policies: https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- OpenTelemetry Protocol and OTLP/HTTP JSON encoding: https://opentelemetry.io/docs/specs/otlp/
- OpenID Connect Core 1.0 issuer, audience, and signed-claim model:
  https://openid.net/specs/openid-connect-core-1_0-18.html
