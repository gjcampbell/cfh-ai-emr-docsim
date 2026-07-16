import type { CaseLedger, VariantRecord } from './model.js';
import type { DocumentAst } from './documents.js';

export const SYNTHETIC_SECURITY_SYSTEM =
  'https://synthetic-emr.example/fhir/CodeSystem/data-classification';
export const SYNTHETIC_SECURITY_CODE = 'synthetic-not-for-clinical-use';
export const FHIR_R4_DOCUMENT_PROFILE =
  'https://synthetic-emr.example/fhir/StructureDefinition/synthetic-document-bundle-r4';

export type FhirR4ResourceType =
  | 'CarePlan'
  | 'Composition'
  | 'Condition'
  | 'DocumentReference'
  | 'Encounter'
  | 'EpisodeOfCare'
  | 'Goal'
  | 'Medication'
  | 'MedicationStatement'
  | 'Observation'
  | 'Patient'
  | 'Practitioner'
  | 'PractitionerRole'
  | 'Procedure'
  | 'Provenance'
  | 'ServiceRequest';

export interface FhirR4Resource {
  readonly resourceType: FhirR4ResourceType;
  readonly id: string;
  readonly meta: {
    readonly profile: readonly string[];
    readonly security: readonly FhirCoding[];
  };
  readonly [element: string]: unknown;
}

export interface FhirCoding {
  readonly system: string;
  readonly code: string;
  readonly display?: string;
}

export interface FhirR4DocumentBundle {
  readonly resourceType: 'Bundle';
  readonly id: string;
  readonly meta: {
    readonly profile: readonly [typeof FHIR_R4_DOCUMENT_PROFILE];
    readonly security: readonly FhirCoding[];
  };
  readonly identifier: {
    readonly system: 'https://synthetic-emr.example/fhir/document-bundle';
    readonly value: string;
  };
  readonly type: 'document';
  readonly timestamp: string;
  readonly entry: readonly FhirR4BundleEntry[];
}

export interface FhirR4BundleEntry {
  readonly fullUrl: string;
  readonly resource: FhirR4Resource;
}

export type CcdaTemplateName =
  'Care Plan' | 'Consultation Note' | 'History and Physical' | 'Progress Note';

export interface CcdaDocumentExport {
  readonly schemaVersion: '1.0';
  readonly documentId: string;
  readonly documentType: string;
  readonly mediaType: 'application/xml';
  readonly targetRelease: 'C-CDA R2.1';
  readonly usRealmHeaderTemplateId: '2.16.840.1.113883.10.20.22.1.1';
  readonly templateId: string;
  readonly templateExtension: '2015-08-01';
  readonly templateName: CcdaTemplateName;
  readonly loincCode: string;
  readonly xml: string;
  readonly xmlContentHash: string;
  readonly synthetic: true;
  readonly watermark: 'SYNTHETIC - NOT FOR CLINICAL USE';
}

export interface DocumentSurfaceSnapshot {
  readonly documentId: string;
  readonly documentType: string;
  readonly title: string;
  readonly status: 'amended' | 'final';
  readonly patientId: string;
  readonly encounterId: string;
  readonly authorId: string;
  readonly authoredAt: string;
  readonly sections: readonly {
    readonly sectionId: string;
    readonly heading: string;
    readonly text: string;
  }[];
  readonly addenda: readonly {
    readonly addendumId: string;
    readonly authoredAt: string;
    readonly authorId: string;
    readonly text: string;
  }[];
}

export interface StructuredDocumentValidation {
  readonly documentId: string;
  readonly documentType: string;
  readonly fhirSchemaValid: boolean;
  readonly fhirDocumentRulesValid: boolean;
  readonly fhirRoundTripValid: boolean;
  readonly ccdaEmitted: boolean;
  readonly ccdaTemplateValid: boolean | null;
  readonly ccdaRoundTripValid: boolean | null;
  readonly crossSurfaceValid: boolean;
  readonly errors: readonly string[];
}

export interface StructuredExportValidationReport {
  readonly schemaVersion: '1.0';
  readonly targetFhirRelease: 'R4';
  readonly targetCcdaRelease: 'C-CDA R2.1';
  readonly fhirSchemaValid: boolean;
  readonly fhirDocumentRulesValid: boolean;
  readonly ccdaTemplateValid: boolean;
  readonly roundTripValid: boolean;
  readonly crossSurfaceValid: boolean;
  readonly provenanceValid: boolean;
  readonly proprietaryExportAuthorizationGated: boolean;
  readonly plannedRecordSurfaceDiscrepancies: readonly string[];
  readonly documents: readonly StructuredDocumentValidation[];
  readonly errors: readonly string[];
}

export type ProprietaryExportAuthorityType =
  | 'customer-authorized-export-and-dictionary'
  | 'licensed-sdk-or-specification'
  | 'public-api-specification'
  | 'public-ehi-export-specification';

export interface ProprietaryExportAuthorization {
  readonly schemaVersion: '1.0';
  readonly authorizationId: string;
  readonly authorityType: ProprietaryExportAuthorityType;
  readonly product: string;
  readonly productVersion: string;
  readonly adapterId: string;
  readonly fidelityLevel: 'authorized-exact' | 'authorized-mapped';
  readonly sourceArtifactIds: readonly string[];
  readonly authorizedAt: string;
  readonly expiresAt: string | null;
}

export interface ProprietaryExportGate {
  readonly status: 'blocked-awaiting-authorization';
  readonly acceptedAuthorityTypes: readonly ProprietaryExportAuthorityType[];
  readonly reason: string;
}

export interface ProprietaryStructuredExportArtifact {
  readonly adapterId: string;
  readonly authorizationId: string;
  readonly product: string;
  readonly productVersion: string;
  readonly fidelityLevel: 'authorized-exact' | 'authorized-mapped';
  readonly mediaType: string;
  readonly fileExtension: string;
  readonly content: string;
}

export interface StructuredExportSet {
  readonly schemaVersion: '1.0';
  readonly exportSetId: string;
  readonly scenarioId: string;
  readonly variantId: string;
  readonly generatedAt: string;
  readonly synthetic: true;
  readonly watermark: 'SYNTHETIC - NOT FOR CLINICAL USE';
  readonly fhirR4Documents: readonly FhirR4DocumentBundle[];
  readonly ccdaDocuments: readonly CcdaDocumentExport[];
  readonly validation: StructuredExportValidationReport;
  readonly proprietaryExport: ProprietaryExportGate;
  readonly resourceCoverage: {
    readonly emitted: readonly FhirR4ResourceType[];
    readonly explicitGaps: readonly string[];
  };
}

export interface StructuredExportInput {
  readonly ledger: CaseLedger;
  readonly record: VariantRecord;
  readonly documents: readonly DocumentAst[];
  readonly generatedAt: string;
}

export interface StructuredExportTargetConfiguration {
  readonly fhirRelease: 'R4';
  readonly ccdaRelease: 'C-CDA R2.1';
  readonly externalCcdaSchematron: 'not-configured';
  readonly proprietaryAdapters: 'disabled-without-authorization';
}
