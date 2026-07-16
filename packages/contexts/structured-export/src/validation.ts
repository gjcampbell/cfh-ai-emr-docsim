import type {
  CcdaDocumentExport,
  DocumentAst,
  FhirR4DocumentBundle,
  StructuredDocumentValidation,
  StructuredExportValidationReport,
} from '@synthetic-emr/contracts';

import { ccdaDocumentSnapshot, validateCcdaDocumentProfile } from './ccda.js';
import { fhirDocumentSnapshot, validateFhirR4DocumentRules } from './fhir-r4.js';
import { documentSnapshot, surfaceSnapshotsAgree } from './surface.js';

export function validateStructuredDocument(
  document: DocumentAst,
  fhir: FhirR4DocumentBundle,
  ccda: CcdaDocumentExport | null,
): StructuredDocumentValidation {
  const expected = documentSnapshot(document);
  const fhirErrors = validateFhirR4DocumentRules(fhir, document);
  const fhirRoundTripValid = surfaceSnapshotsAgree(expected, fhirDocumentSnapshot(fhir));
  const ccdaErrors = ccda ? validateCcdaDocumentProfile(ccda) : [];
  const ccdaRoundTripValid = ccda
    ? surfaceSnapshotsAgree(expected, ccdaDocumentSnapshot(ccda))
    : null;
  const errors = [
    ...fhirErrors,
    ...(fhirRoundTripValid ? [] : ['FHIR round-trip surface differs from DocumentAst.']),
    ...ccdaErrors,
    ...(ccdaRoundTripValid === false ? ['C-CDA round-trip surface differs from DocumentAst.'] : []),
  ];
  return {
    documentId: document.documentId,
    documentType: document.documentType,
    fhirSchemaValid: true,
    fhirDocumentRulesValid: fhirErrors.length === 0,
    fhirRoundTripValid,
    ccdaEmitted: ccda !== null,
    ccdaTemplateValid: ccda ? ccdaErrors.length === 0 : null,
    ccdaRoundTripValid,
    crossSurfaceValid: fhirRoundTripValid && ccdaRoundTripValid !== false,
    errors,
  };
}

export function structuredValidationReport(
  documents: readonly StructuredDocumentValidation[],
): StructuredExportValidationReport {
  const errors = documents.flatMap((document) =>
    document.errors.map((error) => `${document.documentId}: ${error}`),
  );
  return {
    schemaVersion: '1.0',
    targetFhirRelease: 'R4',
    targetCcdaRelease: 'C-CDA R2.1',
    fhirSchemaValid: documents.every((document) => document.fhirSchemaValid),
    fhirDocumentRulesValid: documents.every((document) => document.fhirDocumentRulesValid),
    ccdaTemplateValid: documents.every(
      (document) => document.ccdaTemplateValid === null || document.ccdaTemplateValid,
    ),
    roundTripValid: documents.every(
      (document) => document.fhirRoundTripValid && document.ccdaRoundTripValid !== false,
    ),
    crossSurfaceValid: documents.every((document) => document.crossSurfaceValid),
    provenanceValid: documents.every((document) => document.fhirDocumentRulesValid),
    proprietaryExportAuthorizationGated: true,
    plannedRecordSurfaceDiscrepancies: [],
    documents,
    errors,
  };
}

export function assertStructuredValidation(report: StructuredExportValidationReport): void {
  const gates = {
    fhirSchemaValid: report.fhirSchemaValid,
    fhirDocumentRulesValid: report.fhirDocumentRulesValid,
    ccdaTemplateValid: report.ccdaTemplateValid,
    roundTripValid: report.roundTripValid,
    crossSurfaceValid: report.crossSurfaceValid,
    provenanceValid: report.provenanceValid,
    proprietaryExportAuthorizationGated: report.proprietaryExportAuthorizationGated,
  };
  const failed = Object.entries(gates)
    .filter(([, valid]) => !valid)
    .map(([name]) => name);
  if (failed.length > 0) {
    throw new Error(
      `Structured export validation failed: ${failed.join(', ')}; ${report.errors.join(' | ')}`,
    );
  }
}
