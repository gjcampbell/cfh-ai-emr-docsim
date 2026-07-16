# ADR 0005: Isolate research evidence and classify it truthfully

## Status

Accepted on 2026-07-16.

## Decision

Public vendor research uses a separate `ResearchArtifactEnvelope` (`schemaVersion: 2.0`) with a
research-task scope and `public-evidence` classification. Existing generation artifacts retain the
v1 synthetic envelope. Research tasks must declare that they contain no patient data and must use
an explicit official-domain allowlist.

The HTTP provider revalidates every redirect and DNS result, rejects non-public addresses and URL
credentials, limits time and bytes, and accepts only a bounded media-type set. Captured response
bytes are hashed exactly and then discarded. The filesystem evidence store is immutable by path;
only canonically identical rewrites are idempotent.

Generation receives no downloaded source bytes or research prompts. Run bundles may contain only a
reviewed profile lock and a redistribution-safe evidence index of claim IDs and snapshot hashes.

## Consequences

- Public evidence is never mislabeled as synthetic patient data.
- A changed official source creates a different snapshot hash and makes the prior profile lock
  stale.
- Research requires the explicit `--enable-network-research` CLI flag; generation remains offline.
- The repository does not redistribute vendor pages, PDFs, screenshots, logos, or authenticated
  material.
