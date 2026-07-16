# ADR 0006: Apply vendor profiles as evidence-gated presentation data

## Status

Accepted on 2026-07-16.

## Decision

Vendor-specific knowledge is represented as a fixed set of JSON-Pointer property mappings. Every
property is either `evidenced` with one or more matching claim IDs or `unknown` with an exact reason,
null value, and no evidence IDs. Free-form CSS, HTML, JavaScript, remote assets, and logo references
are not profile inputs.

Profile application occurs after the semantic document AST is composed. It produces a separate,
strict `VendorDocumentPresentation`; it cannot change clinical values, fact IDs, evidence anchors,
document identity, status semantics, or the synthetic watermark requirement. Clinical semantic and
presentation/profile hashes are recorded separately.

Generic profiles may be published without legal review. Public-evidence vendor-inspired profiles
may remain candidates for conformance work, but generation rejects them until their publication
state is approved. `vendor-compatible` and `pixel-accurate` levels additionally require approved
legal review and published status.

## Consequences

- Unknown vendor details fall back to the generic industry presentation instead of being guessed.
- Profile-lock hashes participate in run-ID derivation, preventing collisions after profile or
  evidence changes.
- Candidate WellSky-inspired and AlayaCare-inspired profiles can be validated and tested without
  making compatibility or pixel-fidelity claims.
- Run bundles contain the lock, evidence index, applied presentations, and conformance report but
  no raw research sources.
