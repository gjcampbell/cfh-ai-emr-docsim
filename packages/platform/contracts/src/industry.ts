import type { DocumentAst } from './documents.js';

export type DocumentFamilyId =
  | 'coding-billing-quality-compliance'
  | 'consultation-care-coordination'
  | 'encounter-progress-documentation'
  | 'history-assessment'
  | 'identity-registration-administrative'
  | 'imaging-diagnostics'
  | 'laboratory-pathology'
  | 'maternal-newborn-pediatric'
  | 'medication-allergy'
  | 'orders-plans-instructions'
  | 'patient-generated-device-originated'
  | 'post-acute-long-term-home-based-care'
  | 'procedures-surgery-anesthesia'
  | 'referral-intake-triage-access'
  | 'rehabilitation-therapy'
  | 'behavioral-health-substance-use'
  | 'transition-closure-summary';

export type IndustryPriority =
  | 'acute-inpatient-and-ed'
  | 'ambulatory-primary-care'
  | 'behavioral-health'
  | 'diagnostics-and-imaging'
  | 'rehabilitation'
  | 'surgery-and-procedure';

export type IndustryCareSetting =
  | 'ambulatory'
  | 'behavioral-health-outpatient'
  | 'diagnostic-services'
  | 'emergency-department'
  | 'inpatient'
  | 'perioperative'
  | 'rehabilitation-outpatient';

export interface CatalogSourceProvenance {
  readonly sourceId: string;
  readonly sourceType: string;
  readonly location: string;
  readonly retrievedAt: string;
  readonly licenseNote: string;
}

export interface DocumentFamilyDefinition {
  readonly familyId: DocumentFamilyId;
  readonly label: string;
  readonly description: string;
}

export interface IndustryDocumentTaxonomy {
  readonly catalogType: 'document-taxonomy';
  readonly id: string;
  readonly version: string;
  readonly status: 'controlled-industry-taxonomy';
  readonly families: readonly DocumentFamilyDefinition[];
  readonly sourceProvenance: readonly CatalogSourceProvenance[];
}

export interface StandardCoding {
  readonly system: string;
  readonly version: string;
  readonly code: string;
  readonly display: string;
}

export interface CcdaTemplateMapping {
  readonly release: 'C-CDA R2.1';
  readonly templateIdRoot: string;
  readonly templateIdExtension: string;
  readonly profileUri: string;
}

export interface FhirR4DocumentMapping {
  readonly compositionType: StandardCoding;
  readonly compositionCategory: StandardCoding;
  readonly documentReferenceType: StandardCoding;
  readonly documentReferenceCategory: StandardCoding;
}

export type RequirementCardinality = '0..1' | '0..*' | '1..1' | '1..*';

export interface TerminologyBinding {
  readonly strength: 'example' | 'extensible' | 'preferred' | 'required';
  readonly valueSetUri: string;
}

export interface DocumentFieldRequirement {
  readonly fieldId: string;
  readonly label: string;
  readonly cardinality: RequirementCardinality;
  readonly valueType: 'code' | 'date-time' | 'identifier' | 'narrative' | 'quantity' | 'string';
  readonly terminologyBinding: TerminologyBinding | null;
}

export interface DocumentSectionRequirement {
  readonly sectionId: string;
  readonly title: string;
  readonly cardinality: RequirementCardinality;
  readonly requiredFields: readonly DocumentFieldRequirement[];
  readonly optionalFields: readonly DocumentFieldRequirement[];
}

export interface IndustryDocumentDefinition {
  readonly id: string;
  readonly version: string;
  readonly documentType: string;
  readonly title: string;
  readonly family: DocumentFamilyId;
  readonly phase4Priority: IndustryPriority;
  readonly careSettings: readonly IndustryCareSetting[];
  readonly programs: readonly string[];
  readonly specialties: readonly string[];
  readonly loincDocumentCode: StandardCoding;
  readonly ccdaTemplateMapping: CcdaTemplateMapping | null;
  readonly fhirR4Mapping: FhirR4DocumentMapping;
  readonly allowedAuthorRoles: readonly string[];
  readonly triggeringWorkflowEvents: readonly string[];
  readonly requiredSections: readonly DocumentSectionRequirement[];
  readonly optionalSections: readonly DocumentSectionRequirement[];
  readonly statusLifecycle: readonly ('amended' | 'entered-in-error' | 'final' | 'preliminary')[];
  readonly signatureRequirements: {
    readonly authorSignatureRequired: boolean;
    readonly cosignAllowed: boolean;
    readonly cosignRequiredRoles: readonly string[];
  };
  readonly amendmentBehavior: {
    readonly mode: 'append-only-addendum';
    readonly originalRemainsAvailable: true;
  };
  readonly documentDependencies: readonly string[];
  readonly timingRules: readonly string[];
  readonly renderVariants: readonly string[];
  readonly structuredExportMappings: {
    readonly canonicalJson: 'implemented';
    readonly ccda: 'mapped-not-yet-emitted' | 'not-mapped';
    readonly fhirR4: 'mapped-not-yet-emitted';
  };
  readonly fixtureIds: readonly string[];
  readonly mappingSources: readonly string[];
}

export interface IndustryDocumentDefinitionSet {
  readonly catalogType: 'industry-document-definition-set';
  readonly id: string;
  readonly version: string;
  readonly taxonomyId: string;
  readonly status: 'controlled-fixture';
  readonly dataClassification: 'synthetic';
  readonly definitions: readonly IndustryDocumentDefinition[];
  readonly sourceProvenance: readonly CatalogSourceProvenance[];
}

export type IndustryFixtureCaseType = 'edge-case' | 'incomplete' | 'negative' | 'positive';

export interface IndustryFixtureCasePlan {
  readonly fixtureId: string;
  readonly caseType: IndustryFixtureCaseType;
  readonly mutation:
    'append-addendum' | 'blank-first-required-field' | 'none' | 'omit-first-required-section';
  readonly expectedValid: boolean;
  readonly expectedErrorCodes: readonly string[];
}

export interface IndustryDocumentFixturePlan {
  readonly schemaVersion: '1.0';
  readonly fixtureSetId: string;
  readonly definitionSetId: string;
  readonly dataClassification: 'synthetic';
  readonly baseAuthoredAt: string;
  readonly documents: readonly {
    readonly documentType: string;
    readonly cases: readonly IndustryFixtureCasePlan[];
  }[];
}

export interface MaterializedIndustryFixture {
  readonly fixtureId: string;
  readonly caseType: IndustryFixtureCaseType;
  readonly expectedValid: boolean;
  readonly expectedErrorCodes: readonly string[];
  readonly document: DocumentAst;
}

export type IndustryDefinitionErrorCode =
  | 'addendum-required'
  | 'document-type-mismatch'
  | 'duplicate-section'
  | 'required-field-missing'
  | 'required-field-not-populated'
  | 'required-section-missing'
  | 'status-not-allowed'
  | 'unsupported-section';

export interface IndustryDefinitionValidationResult {
  readonly valid: boolean;
  readonly errors: readonly {
    readonly code: IndustryDefinitionErrorCode;
    readonly path: string;
    readonly message: string;
  }[];
}

export interface IndustryCoverageRow {
  readonly careSetting: IndustryCareSetting;
  readonly documentFamily: DocumentFamilyId;
  readonly documentType: string;
  readonly vendorProfile: null;
  readonly actorRoles: readonly string[];
  readonly mistakeTypes: readonly string[];
  readonly severities: readonly ('contract-error' | 'not-scored')[];
  readonly correctionStates: readonly ('amended' | 'final')[];
  readonly outputFormats: readonly ('document-ast' | 'pdf')[];
  readonly fixtureCaseTypes: readonly IndustryFixtureCaseType[];
  readonly mappings: {
    readonly loinc: true;
    readonly ccda: boolean;
    readonly fhirR4: true;
  };
}

export interface IndustryCoverageMatrix {
  readonly schemaVersion: '1.0';
  readonly matrixId: string;
  readonly taxonomyId: string;
  readonly definitionSetId: string;
  readonly rowCount: number;
  readonly rows: readonly IndustryCoverageRow[];
  readonly axes: {
    readonly careSettings: readonly string[];
    readonly documentFamilies: readonly string[];
    readonly documentTypes: readonly string[];
    readonly vendorProfiles: readonly string[];
    readonly actorRoles: readonly string[];
    readonly mistakeTypes: readonly string[];
    readonly severities: readonly string[];
    readonly correctionStates: readonly string[];
    readonly outputFormats: readonly string[];
  };
  readonly priorityCoverage: Readonly<Record<IndustryPriority, readonly string[]>>;
  readonly gaps: readonly string[];
}
