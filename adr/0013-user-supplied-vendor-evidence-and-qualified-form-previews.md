# ADR 0013: Treat user-supplied vendor documents as confidential hash-only evidence

## Status

Accepted on 2026-07-23.

## Context

ADR 0005 defines the public-network research path, but authorized project evidence may also arrive
as local vendor documents that must not be redistributed. Those documents can establish constrained
print-layout properties without authorizing copied forms, logos, screenshots, proprietary schemas,
compatibility claims, or pixel-accuracy claims.

## Decision

User-supplied vendor evidence uses an offline research task with
`customer-authorized-confidential` classification. The repository records only a source-neutral
locator, exact byte hash, byte count, media type, page locator, and paraphrased property claim. It
does not record the source filesystem path, source bytes, rendered source pages, personal names, or
form content.

A profile based on this evidence remains `vendor-inspired` with
`candidate-authorized-evidence` publication status and
`synthetic-test-artifacts-only` use. It may drive a visibly qualified synthetic preview while legal
review remains pending. `vendor-compatible` and `pixel-accurate` still require approved legal review
and publication.

The Careficient candidate encodes a closed `dense-monochrome-form` layout token and a sampled neutral
section-band color. The renderer applies those constrained presentation properties to the existing
semantic document AST. It does not reproduce source questions, checkbox matrices, identities,
logos, or footer text.

## Consequences

- Authorized local evidence is classified truthfully instead of being mislabeled public.
- Source drift invalidates the profile lock through exact byte hashes without retaining source
  documents.
- Generated Careficient-inspired PDFs resemble the supplied form family in density, grayscale
  hierarchy, label/value alignment, and page furniture while remaining synthetic projections.
- The profile makes no product-version compatibility, endorsement, regulatory-form, or pixel-fidelity
  claim.
