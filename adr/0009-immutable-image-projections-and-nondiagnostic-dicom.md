# ADR 0009: Preserve immutable image projections and isolate non-diagnostic DICOM

## Status

Accepted for Phase 6.

## Context

The platform must exercise OCR, document-intelligence, scanner-artifact, and medical-imaging ingest
paths without confusing presentation degradation with a clinical-record mistake. Native PDFs and
canonical clinical state must remain immutable. Imaging artifacts also need obvious synthetic
labeling, reproducible identifiers, exact byte hashes, and a provenance chain back to the same case
ledger.

## Decision

Create an `image-artifacts` bounded context over technology-independent provider ports. It consumes
rendered PDFs, `CaseLedger`, and `VariantRecord`, then orchestrates four isolated providers:

- PDF.js plus canvas rasterization at a configuration-locked 96 DPI;
- visible `SYNTHETIC QA COPY` stamp and `synthetic review note` overlays;
- scanner simulation with fully recorded skew, JPEG quality, bands, edge shadows, and edge clipping,
  followed by an image-only PDF whose lack of a text layer is validated;
- one DICOM Part 10 Secondary Capture calibration artifact per bundle.

The native PDF and native page PNGs are retained. Each derived page names its immediate source hash
and transformation plan. The aggregate also records ledger and variant hashes. Scanner plans declare
`document-intelligence` as their intended failure domain and contain an empty list of clinical
mutation IDs. Run bundles fail if provenance, labeling, image-only status, byte signatures, DICOM
metadata, or failure-domain classification does not validate.

The DICOM provider emits the Secondary Capture Image Storage SOP Class
`1.2.840.10008.5.1.4.1.1.7` using Explicit VR Little Endian
`1.2.840.10008.1.2.1`. Its 256-by-256 MONOCHROME2 image is visibly burned in with `SYNTHETIC` and
`NOT DIAGNOSTIC`; modality is `OT`, conversion type is `SYN`, diagnostic use is false, and study,
series, and instance UIDs are deterministic `2.25` identifiers. DICOMweb JSON metadata uses a
`BulkDataURI` for Pixel Data and records synthetic FHIR linkage IDs for ImagingStudy,
DiagnosticReport, and DocumentReference. This is an ingest/transport calibration artifact, not a
diagnostic image or diagnostic report.

The repository performs a strict internal Secondary Capture profile check and Part 10 byte check.
It does not claim external DICOM conformance because an independent DICOM validator is not integrated;
that gap remains explicit in every validation report.

## Consequences

QA systems can receive clean page images, overlays, degraded JPEGs, image-only PDFs, or DICOM while
the clinical semantic hash remains unchanged. OCR or document-intelligence misses on degraded
surfaces are distinguishable from intentional ledger/record mutations. Provider libraries remain
outside contexts, and future modality-specific providers can be added without making DICOM the
clinical domain model.

The current DICOM workstream is deliberately limited to non-diagnostic Secondary Capture. Adding a
diagnostic modality, clinical interpretation, WADO/QIDO/STOW service, or external conformance claim
requires a separate reviewed provider and validation decision.

## Standards sources

- DICOM UID registry, Secondary Capture Image Storage:
  https://dicom.nema.org/medical/dicom/2025a/output/chtml/part06/chapter_A.html
- DICOM Explicit VR Little Endian transfer syntax:
  https://dicom.nema.org/medical/dicom/current/output/chtml/part18/sect_8.7.3.4.html
- DICOMweb metadata and bulk-data guidance:
  https://www.dicomstandard.org/docs/librariesprovider2/dicomdocuments/dicom/wp-content/uploads/2018/04/dicomweb-cheatsheet.pdf
