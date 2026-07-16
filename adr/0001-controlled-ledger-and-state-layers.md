# ADR 0001: Controlled ledger and explicit record-state layers

Status: accepted

The canonical patient case ledger is the source of truth. Clinical reality, observable reality,
actor knowledge, expected documentation, actual record state, and rendered artifacts are modeled
as distinct layers. FHIR is an adapter target, not the domain model.

Intentional mistakes are typed mutations applied only after the clean expected state is frozen.
Matched variants derive from the same clean state and seed so semantic differences remain
explainable and testable.
