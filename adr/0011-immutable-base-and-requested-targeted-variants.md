# ADR 0011: Immutable base and requested targeted variants

## Status

Accepted.

## Context

The original vertical slice compiled every maintained scenario into six generic variants. That
made a useful early test matrix, but it conflated scenario configuration with user intent and
automatically produced defective records that nobody requested. It also made the nominal
`positive` label misleading because that output applied every configured defect.

The product workflow needs a stable valid reference packet and specifically authored failure cases.
Neither a valid reference nor a completed failure case may change after publication.

## Decision

Normal scenario compilation and generation produce exactly one `base` variant. The base contains no
intentional mutations and its expected-QA entries are all `no-finding`.

After that base generation run completes, a user may submit an explicit targeted-variant request.
The request:

- links to the completed base generation record and bundle run;
- supplies a human name and explanation;
- selects one or more rule IDs already configured by the immutable scenario snapshot, or selects
  an exact trigger/comparison document pair supported by the controlled rule catalog;
- retains the exact base trigger and comparison document IDs when the request is pair-authored;
- derives a content-addressed `targeted-*` variant identifier; and
- is retained in service work, generation records, and the run manifest.

One request generates exactly one variant. Only the selected mutations are applied and only their
expected-QA entries become findings. Retrying an idempotent request reuses its existing work; it does
not mutate either completed bundle.

Pair-authored requests may start from a scenario whose `mistakes` collection is empty. The service
validates both document IDs against the completed canonical base export, resolves the pair to one
controlled rule, and derives a new scenario snapshot containing that rule's canonical mutation,
introduction time, and repair interval. The completed base scenario and bundle remain unchanged.
Unsupported pairs cannot be used to invent a mutation.

The Studio groups independently generated targeted bundles with their base when scenario,
producer, and configuration identity match. Historical six-way bundles remain schema-valid and
browseable, but maintained scenarios do not emit them.

## Consequences

- Generation cost follows explicit testing intent instead of a fixed fan-out.
- The valid packet is an unambiguous comparison reference.
- Custom variants are explainable and auditable from their own manifests.
- A clean authored base no longer has to predeclare intentional defects before a user can request a
  supported cross-document QA case.
- Repairs or alternative defect patterns require new requests and new immutable variants.
- Legacy variant branches remain in compatibility code until historical bundle support can be
  retired through a separate migration decision.
