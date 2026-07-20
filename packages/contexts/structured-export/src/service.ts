import type {
  FhirR4ResourceType,
  ProprietaryExportAuthorityType,
  StructuredExportInput,
  StructuredExportSet,
  StructuredExportTargetConfiguration,
} from '@synthetic-emr/contracts';
import { syntheticId } from '@synthetic-emr/domain-kernel';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';

import { projectCcdaDocument } from './ccda.js';
import { projectFhirR4Document } from './fhir-r4.js';
import {
  assertStructuredValidation,
  structuredValidationReport,
  validateStructuredDocument,
} from './validation.js';

const acceptedAuthorityTypes: readonly ProprietaryExportAuthorityType[] = [
  'customer-authorized-export-and-dictionary',
  'licensed-sdk-or-specification',
  'public-api-specification',
  'public-ehi-export-specification',
];

const explicitGaps = [
  'fhir-source-model:AllergyIntolerance',
  'fhir-source-model:Communication',
  'fhir-source-model:Consent',
  'fhir-source-model:DiagnosticReport',
  'fhir-source-model:ImagingStudy',
  'fhir-source-model:Location',
  'fhir-source-model:MedicationAdministration',
  'fhir-source-model:MedicationRequest',
  'fhir-source-model:Organization',
  'fhir-source-model:RelatedPerson',
  'ccda-template:Continuity-of-Care-Document',
  'ccda-template:Discharge-Summary',
  'ccda-template:Referral-Note',
  'ccda-template:Transfer-Summary',
  'fhir-validator:external-hl7-validator-not-integrated',
  'ccda-validator:external-hl7-schematron-not-integrated',
  'proprietary-export:awaiting-versioned-authorization-source',
] as const;

function documentArtifactStem(document: StructuredExportInput['documents'][number]): string {
  return document.occurrenceId
    ? `${document.documentType}--${document.occurrenceId}`
    : document.documentType;
}

export class StructuredExportService {
  public constructor(
    private readonly schemas: SchemaRegistry,
    private readonly configuration: StructuredExportTargetConfiguration,
  ) {
    if (
      configuration.fhirRelease !== 'R4' ||
      configuration.ccdaRelease !== 'C-CDA R2.1' ||
      configuration.proprietaryAdapters !== 'disabled-without-authorization'
    ) {
      throw new Error('Unsupported or unsafe structured export target configuration.');
    }
  }

  project(input: StructuredExportInput): StructuredExportSet {
    if (input.documents.length === 0) throw new Error('Structured export requires documents.');
    const fhirResults = input.documents.map((document) =>
      projectFhirR4Document(
        input.ledger,
        input.record,
        document,
        input.generatedAt,
        `documents/pdf/${documentArtifactStem(document)}.pdf`,
      ),
    );
    for (const result of fhirResults) {
      this.schemas.assert(SchemaIds.fhirR4DocumentBundle, result.bundle);
    }
    const ccdaDocuments = input.documents.flatMap((document) => {
      const projected = projectCcdaDocument(input.ledger, document);
      if (!projected) return [];
      this.schemas.assert(SchemaIds.ccdaDocumentExport, projected);
      return [projected];
    });
    const validation = structuredValidationReport(
      input.documents.map((document, index) => {
        const fhir = fhirResults[index]?.bundle;
        if (!fhir) throw new Error(`FHIR projection missing for ${document.documentId}.`);
        const ccda =
          ccdaDocuments.find((candidate) => candidate.documentId === document.documentId) ?? null;
        return validateStructuredDocument(document, fhir, ccda);
      }),
    );
    this.schemas.assert(SchemaIds.structuredExportValidation, validation);
    assertStructuredValidation(validation);
    const emitted = [
      ...new Set(
        fhirResults.flatMap((result) => result.emittedTypes as readonly FhirR4ResourceType[]),
      ),
    ].sort();
    const result: StructuredExportSet = {
      schemaVersion: '1.0',
      exportSetId: syntheticId('structured-export-set', {
        scenarioId: input.ledger.scenarioId,
        variantId: input.record.variantId,
        documentIds: input.documents.map((document) => document.documentId),
      }),
      scenarioId: input.ledger.scenarioId,
      variantId: input.record.variantId,
      generatedAt: input.generatedAt,
      synthetic: true,
      watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
      fhirR4Documents: fhirResults.map((candidate) => candidate.bundle),
      ccdaDocuments,
      validation,
      proprietaryExport: {
        status: 'blocked-awaiting-authorization',
        acceptedAuthorityTypes,
        reason:
          'No public, licensed, or customer-authorized product/version export specification is present in this repository.',
      },
      resourceCoverage: {
        emitted,
        explicitGaps,
      },
    };
    this.schemas.assert(SchemaIds.structuredExportSet, result);
    return result;
  }
}
