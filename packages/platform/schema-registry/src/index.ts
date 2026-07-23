import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { Ajv, type ErrorObject, type ValidateFunction } from 'ajv';

export interface SchemaValidationResult {
  readonly valid: boolean;
  readonly errors: readonly ErrorObject[];
}

async function jsonFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) return jsonFiles(full);
      return entry.isFile() && entry.name.endsWith('.schema.json') ? [full] : [];
    }),
  );
  return nested.flat();
}

export class SchemaRegistry {
  private readonly ajv: Ajv;
  private readonly validators = new Map<string, ValidateFunction>();

  private constructor() {
    this.ajv = new Ajv({ allErrors: true, strict: true });
    this.ajv.addFormat('date', /^\d{4}-\d{2}-\d{2}$/);
    this.ajv.addFormat('date-time', {
      type: 'string',
      validate: (value: string) => !Number.isNaN(Date.parse(value)),
    });
    this.ajv.addFormat('email', /^[^@\s]+@[^@\s]+\.[^@\s]+$/);
  }

  static async load(repositoryRoot: string): Promise<SchemaRegistry> {
    const registry = new SchemaRegistry();
    const files = await jsonFiles(path.join(repositoryRoot, 'schemas'));
    const schemas = await Promise.all(
      files.map(
        async (file) => JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>,
      ),
    );
    for (const schema of schemas) registry.ajv.addSchema(schema);
    for (const schema of schemas) {
      const identifier = schema['$id'];
      if (typeof identifier !== 'string') throw new Error('Every schema requires a string $id.');
      const validator = registry.ajv.getSchema(identifier);
      if (!validator) throw new Error(`Schema did not compile: ${identifier}`);
      registry.validators.set(identifier, validator);
    }
    return registry;
  }

  validate(schemaId: string, value: unknown): SchemaValidationResult {
    const validator = this.validators.get(schemaId);
    if (!validator) throw new Error(`Unknown schema: ${schemaId}`);
    const valid = validator(value);
    return { valid, errors: validator.errors ? [...validator.errors] : [] };
  }

  schema(schemaId: string): Record<string, unknown> {
    const validator = this.validators.get(schemaId);
    if (!validator) throw new Error(`Unknown schema: ${schemaId}`);
    return structuredClone(validator.schema as Record<string, unknown>);
  }

  assert(schemaId: string, value: unknown): void {
    const result = this.validate(schemaId, value);
    if (!result.valid) {
      throw new Error(`Schema validation failed for ${schemaId}: ${JSON.stringify(result.errors)}`);
    }
  }
}

export const SchemaIds = {
  artifactEnvelope: 'https://synthetic-emr.example/schemas/artifact-envelope-1.0.json',
  researchArtifactEnvelope:
    'https://synthetic-emr.example/schemas/research-artifact-envelope-2.0.json',
  caseLedger: 'https://synthetic-emr.example/schemas/case-ledger-1.0.json',
  catalogEntry: 'https://synthetic-emr.example/schemas/catalog-entry-1.0.json',
  compiledScenario: 'https://synthetic-emr.example/schemas/compiled-scenario-plan-1.0.json',
  configuration: 'https://synthetic-emr.example/schemas/configuration-1.0.json',
  coverageReport: 'https://synthetic-emr.example/schemas/coverage-report-1.0.json',
  corrections: 'https://synthetic-emr.example/schemas/correction-events-1.0.json',
  documentAst: 'https://synthetic-emr.example/schemas/document-ast-1.0.json',
  documentBrowserIndex: 'https://synthetic-emr.example/schemas/document-browser-index-1.0.json',
  documentTaxonomy: 'https://synthetic-emr.example/schemas/document-taxonomy-1.0.json',
  expectedQa: 'https://synthetic-emr.example/schemas/expected-qa-ledger-1.0.json',
  mistakeLedger: 'https://synthetic-emr.example/schemas/mistake-ledger-1.0.json',
  profileEvidenceSet: 'https://synthetic-emr.example/schemas/profile-evidence-set-1.0.json',
  researchSource: 'https://synthetic-emr.example/schemas/research-source-1.0.json',
  researchTask: 'https://synthetic-emr.example/schemas/research-task-1.0.json',
  runBundleManifest: 'https://synthetic-emr.example/schemas/run-bundle-manifest-1.0.json',
  runBundleCompletionMarker:
    'https://synthetic-emr.example/schemas/run-bundle-completion-marker-1.0.json',
  scenario: 'https://synthetic-emr.example/schemas/scenario-specification-1.0.json',
  variantRecord: 'https://synthetic-emr.example/schemas/variant-record-1.0.json',
  evidenceIndex: 'https://synthetic-emr.example/schemas/evidence-index-1.0.json',
  industryCoverageMatrix: 'https://synthetic-emr.example/schemas/industry-coverage-matrix-1.0.json',
  industryDocumentDefinitionSet:
    'https://synthetic-emr.example/schemas/industry-document-definition-set-1.0.json',
  industryDocumentFixturePlan:
    'https://synthetic-emr.example/schemas/industry-document-fixture-plan-1.0.json',
  fhirR4DocumentBundle: 'https://synthetic-emr.example/schemas/fhir-r4-document-bundle-1.0.json',
  ccdaDocumentExport: 'https://synthetic-emr.example/schemas/ccda-document-export-1.0.json',
  structuredExportSet: 'https://synthetic-emr.example/schemas/structured-export-set-1.0.json',
  structuredExportValidation:
    'https://synthetic-emr.example/schemas/structured-export-validation-1.0.json',
  proprietaryExportAuthorization:
    'https://synthetic-emr.example/schemas/proprietary-export-authorization-1.0.json',
  campaignPlan: 'https://synthetic-emr.example/schemas/campaign-plan-1.0.json',
  clinicalArchetypeDraftRecord:
    'https://synthetic-emr.example/schemas/clinical-archetype-draft-record-1.0.json',
  clinicalArchetypeDefinition:
    'https://synthetic-emr.example/schemas/clinical-archetype-definition-1.0.json',
  patientProfileRecord: 'https://synthetic-emr.example/schemas/patient-profile-record-1.0.json',
  patientProfileAuthoringRequest:
    'https://synthetic-emr.example/schemas/patient-profile-authoring-request-1.0.json',
  patientProfileAuthoringSuggestion:
    'https://synthetic-emr.example/schemas/patient-profile-authoring-suggestion-1.0.json',
  humanReviewRecord: 'https://synthetic-emr.example/schemas/human-review-record-1.0.json',
  generationRunRecord: 'https://synthetic-emr.example/schemas/generation-run-record-1.0.json',
  retentionEvaluation: 'https://synthetic-emr.example/schemas/retention-evaluation-1.0.json',
  serviceWorkItem: 'https://synthetic-emr.example/schemas/service-work-item-1.0.json',
  tenantWorkspacePolicy: 'https://synthetic-emr.example/schemas/tenant-workspace-policy-1.0.json',
  targetedVariantRequest: 'https://synthetic-emr.example/schemas/targeted-variant-request-1.0.json',
  scenarioAuthoringRequest:
    'https://synthetic-emr.example/schemas/scenario-authoring-request-1.0.json',
  profileScenarioAuthoringRequest:
    'https://synthetic-emr.example/schemas/profile-scenario-authoring-request-1.0.json',
  scenarioAuthoringModelResult:
    'https://synthetic-emr.example/schemas/scenario-authoring-model-result-1.0.json',
  targetedVariantAuthoringRequest:
    'https://synthetic-emr.example/schemas/targeted-variant-authoring-request-1.0.json',
  targetedVariantAuthoringSuggestion:
    'https://synthetic-emr.example/schemas/targeted-variant-authoring-suggestion-1.0.json',
  imageArtifactSet: 'https://synthetic-emr.example/schemas/image-artifact-set-1.0.json',
  imageArtifactValidation:
    'https://synthetic-emr.example/schemas/image-artifact-validation-1.0.json',
  languageModelRequest: 'https://synthetic-emr.example/schemas/language-model-request-1.0.json',
  vendorConformanceReport:
    'https://synthetic-emr.example/schemas/vendor-conformance-report-1.0.json',
  vendorDocumentPresentation:
    'https://synthetic-emr.example/schemas/vendor-document-presentation-1.0.json',
  vendorProfileLock: 'https://synthetic-emr.example/schemas/vendor-profile-lock-1.0.json',
} as const;
