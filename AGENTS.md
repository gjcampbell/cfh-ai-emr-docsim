# Synthetic EMR Factory agent instructions

This repository implements the architecture in `docs/agent-implementation-guide.md`. The first
foundation is the deterministic Phase 0-1 vertical slice; later phases and service workflows must
not weaken its traceability or synthetic-data controls.

## Required workflow

1. Read this file, `agent/repository.manifest.json`, the owning package's `agent.package.json`, and
   relevant ADRs.
2. Identify the bounded context that owns the behavior.
3. Change strict JSON contracts before implementation when serialized behavior changes.
4. Add or update a controlled synthetic fixture or failing test.
5. Implement the smallest complete change and run affected tests.
6. Run `pnpm agent:verify` before handoff.
7. Regenerate a run bundle when clinical behavior changes; never hand-edit generated run output.
8. Update `agent/current-capabilities.json` and documentation when capability claims change.

## Architectural invariants

- The typed patient case ledger is source of truth. Renderers and LLMs never invent clinical state.
- Clinical reality, actor knowledge, expected record, actual record, and rendered artifacts remain
  distinct.
- Intentional defects are typed mutations with exact evidence and expected QA mappings.
- Domain and application packages depend on provider ports, never provider implementations.
- Serialized top-level JSON is schema validated, provenance wrapped, and content hashed.
- Default tests are deterministic, offline, and use only recorded AI behavior.
- All identities and artifacts are synthetic and visibly marked `SYNTHETIC - NOT FOR CLINICAL USE`.
- Vendor-specific claims require evidence. Do not add logos, screenshots, proprietary schemas, or
  unsupported compatibility claims.

## Dependency and coding rules

- Do not add `utils` or `helpers` dumping grounds; place behavior with the owning concept.
- Do not add inline prompts, configuration magic numbers, or untyped clinical quantities.
- Do not import Playwright, database/storage clients, AI SDKs, or process execution into domain
  packages.
- Do not weaken validation to make a fixture pass.
- Use synthetic example namespaces and `.example` domains. Never introduce real patient data,
  credentials, NPIs, or production-like secrets.
- Use `apply_patch` for intentional source edits and preserve unrelated user changes.

## Commands

```text
pnpm install
pnpm exec playwright install chromium
pnpm synth scenario:validate fixtures/cases/hh-heart-failure.yaml
pnpm synth generate fixtures/cases/hh-heart-failure.yaml
pnpm agent:verify
```

PDF changes also require rendering pages to PNGs and visual inspection under the repository PDF
workflow. Intermediate inspection assets belong in `tmp/pdfs/`; final generated PDFs belong below
`output/pdf/` or a self-contained run bundle.
