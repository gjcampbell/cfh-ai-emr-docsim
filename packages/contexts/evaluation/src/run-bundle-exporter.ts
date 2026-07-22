import { createHash } from 'node:crypto';
import path from 'node:path';

import type {
  ArtifactEnvelope,
  BundleArtifactEntry,
  CaseLedger,
  CompiledScenarioPlan,
  DocumentAst,
  EvidenceIndex,
  ExpectedQaLedger,
  ImageArtifactSet,
  RunBundleManifest,
  ScenarioVariant,
  StageExecutionManifest,
  StructuredExportSet,
  TargetedVariantRequest,
  VariantRecord,
  VendorConformanceReport,
  VendorDocumentPresentation,
  VendorProfileLock,
} from '@synthetic-emr/contracts';
import { sha256, syntheticId } from '@synthetic-emr/domain-kernel';
import { ImageArtifactService } from '@synthetic-emr/image-artifacts';
import type {
  ArtifactStore,
  PdfRenderProvider,
  PdfRenderResult,
} from '@synthetic-emr/provider-contracts';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';

import { assertValidation, validatePdfDocumentAgreement, validateVariant } from './validation.js';

export const GENERATION_PIPELINE_VERSION = '0.14.0';

export interface BundleExportInput {
  readonly plan: CompiledScenarioPlan;
  readonly ledger: CaseLedger;
  readonly record: VariantRecord;
  readonly documents: readonly DocumentAst[];
  readonly qa: ExpectedQaLedger;
  readonly presentations: readonly VendorDocumentPresentation[];
  readonly vendorProfileLock: VendorProfileLock;
  readonly evidenceIndex: EvidenceIndex;
  readonly vendorConformance: VendorConformanceReport;
  readonly structuredExports: StructuredExportSet;
  readonly variant: ScenarioVariant;
  readonly targetedVariantRequest?: TargetedVariantRequest;
  readonly configurationHash: string;
}

export interface BundleExportResult {
  readonly relativeDirectory: string;
  readonly manifest: RunBundleManifest;
}

export function documentArtifactStem(
  document: Pick<DocumentAst, 'documentType' | 'occurrenceId'>,
): string {
  return document.occurrenceId
    ? `${document.documentType}--${document.occurrenceId}`
    : document.documentType;
}

function envelope<T>(
  input: BundleExportInput,
  artifactType: string,
  data: T,
  sourceArtifactIds: readonly string[] = [],
): ArtifactEnvelope<T> {
  const contentHash = sha256(data);
  return {
    schemaVersion: '1.0',
    artifactId: syntheticId('artifact', {
      scenarioId: input.plan.scenario.scenarioId,
      variant: input.variant,
      artifactType,
      contentHash,
    }),
    artifactType,
    createdAt: input.plan.compiledAt,
    contentHash,
    producer: 'synthetic-emr-factory',
    producerVersion: GENERATION_PIPELINE_VERSION,
    sourceArtifactIds,
    configurationHash: input.configurationHash,
    scenarioId: input.plan.scenario.scenarioId,
    generationSeed: input.plan.scenario.seed,
    catalogReleaseIds: [
      input.plan.catalogLock.catalogReleaseId,
      input.plan.catalogLock.mistakeDefinitionReleaseId,
      input.plan.catalogLock.vendorProfileId,
    ],
    dataClassification: 'synthetic',
    data,
  };
}

function markdownSummary(input: BundleExportInput, manifest: RunBundleManifest): string {
  const findings = input.qa.findings
    .map((finding) => `| ${finding.ruleId} | ${finding.disposition} | ${finding.severity} |`)
    .join('\n');
  return `# Synthetic EMR generation run\n\n**SYNTHETIC - NOT FOR CLINICAL USE**\n\n- Run: ${manifest.runId}\n- Scenario: ${manifest.scenarioId}\n- Variant: ${manifest.variant}\n- Seed: ${input.plan.scenario.seed}\n- Semantic hash: ${manifest.semanticHash}\n- Presentation hash: ${manifest.presentationHash ?? 'not recorded'}\n- Vendor profile: ${input.vendorProfileLock.profileId}@${input.vendorProfileLock.profileVersion} (${input.vendorProfileLock.fidelityLevel})\n- Validation: all required gates passed\n- FHIR R4 documents: ${input.structuredExports.fhirR4Documents.length}\n- C-CDA R2.1 selected documents: ${input.structuredExports.ccdaDocuments.length}\n- Proprietary export: ${input.structuredExports.proprietaryExport.status}\n- Native page images: ${manifest.artifacts.filter((artifact) => artifact.artifactType === 'page-image-png').length}\n- Scanner-degraded pages: ${manifest.artifacts.filter((artifact) => artifact.artifactType === 'degraded-image-jpeg').length}\n- DICOM calibration artifacts: ${manifest.artifacts.filter((artifact) => artifact.artifactType === 'dicom').length}\n\n## Expected QA\n\n| Rule | Disposition | Severity |\n| --- | --- | --- |\n${findings}\n\n## Documents\n\n${input.documents.map((document) => `- ${document.title}: \`${document.documentId}\``).join('\n')}\n`;
}

interface StageArtifactLineage {
  readonly inputTypes: readonly string[];
  readonly outputTypes: readonly string[];
}

function artifactReferences(
  artifacts: readonly BundleArtifactEntry[],
  artifactTypes: readonly string[],
) {
  const selectedTypes = new Set(artifactTypes);
  return artifacts
    .filter((artifact) => selectedTypes.has(artifact.artifactType))
    .map(({ artifactId, contentHash }) => ({ artifactId, contentHash }));
}

function stageManifests(
  input: BundleExportInput,
  artifacts: readonly BundleArtifactEntry[],
): StageExecutionManifest[] {
  const stageTypes = [
    'scenario-validate',
    'catalog-resolve',
    'patient-world-materialize',
    'actor-knowledge-snapshot',
    'clean-record-materialize',
    'record-mutate',
    'document-compose',
    'vendor-profile-apply',
    'narrative-realize',
    'semantic-validate',
    'render-pdf',
    'render-validate',
    'expected-qa-compose',
    'structured-export-project',
    'structured-export-validate',
    'proprietary-export-gate',
    'rasterize-pages',
    'apply-overlays',
    'simulate-scan',
    'export-dicom',
    'image-validate',
    'run-bundle-export',
  ];
  const lineage: Readonly<Record<string, StageArtifactLineage>> = {
    'scenario-validate': {
      inputTypes: ['scenario-specification'],
      outputTypes: ['compiled-scenario-plan'],
    },
    'catalog-resolve': {
      inputTypes: ['scenario-specification', 'vendor-profile-lock', 'evidence-index'],
      outputTypes: ['compiled-scenario-plan'],
    },
    'patient-world-materialize': {
      inputTypes: ['compiled-scenario-plan'],
      outputTypes: ['case-ledger'],
    },
    'actor-knowledge-snapshot': {
      inputTypes: ['compiled-scenario-plan'],
      outputTypes: ['case-ledger'],
    },
    'clean-record-materialize': {
      inputTypes: ['case-ledger'],
      outputTypes: ['variant-record'],
    },
    'record-mutate': {
      inputTypes: ['case-ledger', 'variant-record'],
      outputTypes: ['mistake-ledger', 'correction-events'],
    },
    'document-compose': {
      inputTypes: ['case-ledger', 'variant-record'],
      outputTypes: ['document-ast'],
    },
    'vendor-profile-apply': {
      inputTypes: ['document-ast', 'vendor-profile-lock', 'evidence-index'],
      outputTypes: ['vendor-document-presentation', 'vendor-conformance'],
    },
    'narrative-realize': {
      inputTypes: ['case-ledger', 'variant-record'],
      outputTypes: ['document-ast'],
    },
    'semantic-validate': {
      inputTypes: ['case-ledger', 'variant-record', 'document-ast', 'expected-qa-ledger'],
      outputTypes: ['semantic-validation'],
    },
    'render-pdf': {
      inputTypes: ['document-ast', 'vendor-document-presentation'],
      outputTypes: ['pdf'],
    },
    'render-validate': {
      inputTypes: ['pdf'],
      outputTypes: ['render-validation'],
    },
    'expected-qa-compose': {
      inputTypes: ['case-ledger', 'variant-record', 'mistake-ledger', 'correction-events'],
      outputTypes: ['expected-qa-ledger'],
    },
    'structured-export-project': {
      inputTypes: ['case-ledger', 'variant-record', 'document-ast'],
      outputTypes: [
        'fhir-r4-document-bundle',
        'ccda-document-export',
        'ccda-xml',
        'structured-export-set',
      ],
    },
    'structured-export-validate': {
      inputTypes: ['document-ast', 'fhir-r4-document-bundle', 'ccda-document-export', 'ccda-xml'],
      outputTypes: ['structured-export-validation'],
    },
    'proprietary-export-gate': {
      inputTypes: ['structured-export-set'],
      outputTypes: ['structured-export-validation'],
    },
    'rasterize-pages': {
      inputTypes: ['pdf'],
      outputTypes: ['page-image-png'],
    },
    'apply-overlays': {
      inputTypes: ['page-image-png'],
      outputTypes: ['overlay-image-png'],
    },
    'simulate-scan': {
      inputTypes: ['overlay-image-png'],
      outputTypes: ['degraded-image-jpeg', 'image-only-pdf'],
    },
    'export-dicom': {
      inputTypes: ['case-ledger'],
      outputTypes: ['dicom'],
    },
    'image-validate': {
      inputTypes: [
        'pdf',
        'page-image-png',
        'overlay-image-png',
        'degraded-image-jpeg',
        'image-only-pdf',
        'dicom',
      ],
      outputTypes: ['image-artifact-set', 'image-artifact-validation'],
    },
    'run-bundle-export': {
      inputTypes: [
        'scenario-specification',
        'compiled-scenario-plan',
        'case-ledger',
        'variant-record',
        'document-ast',
        'expected-qa-ledger',
        'vendor-profile-lock',
        'evidence-index',
        'vendor-document-presentation',
        'vendor-conformance',
        'semantic-validation',
        'render-validation',
        'pdf',
        'fhir-r4-document-bundle',
        'ccda-document-export',
        'ccda-xml',
        'structured-export-set',
        'structured-export-validation',
        'page-image-png',
        'overlay-image-png',
        'degraded-image-jpeg',
        'image-only-pdf',
        'dicom',
        'image-artifact-set',
        'image-artifact-validation',
      ],
      outputTypes: ['canonical-json'],
    },
  };
  return stageTypes.map((stageType) => {
    const stageLineage = lineage[stageType];
    if (!stageLineage) throw new Error(`Artifact lineage is missing for stage ${stageType}.`);
    return {
      stageId: syntheticId('stage', {
        scenarioId: input.plan.scenario.scenarioId,
        variant: input.variant,
        ...(input.targetedVariantRequest
          ? { targetedVariantRequest: input.targetedVariantRequest }
          : {}),
        vendorProfileLockHash: sha256(input.vendorProfileLock),
        stageType,
      }),
      stageType,
      implementationVersion: GENERATION_PIPELINE_VERSION,
      inputArtifacts: artifactReferences(artifacts, stageLineage.inputTypes),
      outputArtifacts: artifactReferences(artifacts, stageLineage.outputTypes),
      configurationHash: input.configurationHash,
      providerIdentity:
        stageType === 'narrative-realize'
          ? 'language-model-provider'
          : stageType === 'render-pdf'
            ? 'pdf-render-provider'
            : stageType === 'rasterize-pages'
              ? 'pdf-rasterize-provider'
              : stageType === 'apply-overlays'
                ? 'image-overlay-provider'
                : stageType === 'simulate-scan'
                  ? 'scanner-simulation-provider'
                  : stageType === 'export-dicom'
                    ? 'dicom-export-provider'
                    : null,
      promptTemplateVersion:
        stageType === 'narrative-realize' ? 'narrative-realization@2.0.0' : null,
      startedAt: input.plan.compiledAt,
      completedAt: input.plan.compiledAt,
      attempts: 1,
      cacheDisposition: stageType === 'narrative-realize' ? 'hit' : 'not-applicable',
      status: 'completed' as const,
      error: null,
    };
  });
}

export class RunBundleExporter {
  public constructor(
    private readonly store: ArtifactStore,
    private readonly pdfRenderer: PdfRenderProvider,
    private readonly imageArtifactService: ImageArtifactService,
    private readonly schemas: SchemaRegistry,
    private readonly outputRoot: string,
  ) {}

  async export(input: BundleExportInput): Promise<BundleExportResult> {
    const runId = runBundleId({
      scenarioId: input.plan.scenario.scenarioId,
      scenarioContentHash: sha256(input.plan.scenario),
      seed: input.plan.scenario.seed,
      variant: input.variant,
      configurationHash: input.configurationHash,
      vendorProfileLockHash: sha256(input.vendorProfileLock),
    });
    const finalDirectory = `${input.plan.scenario.scenarioId}/${runId}`;
    const relativeDirectory = `${input.plan.scenario.scenarioId}/.${runId}.staging-${process.pid}`;
    await this.store.prepareDirectory(relativeDirectory);
    try {
      const artifacts: BundleArtifactEntry[] = [];

      const writeArtifact = async <T>(
        relativePath: string,
        artifactType: string,
        data: T,
        sourceArtifactIds: readonly string[] = [],
      ): Promise<void> => {
        const schemaByArtifactType: Readonly<Record<string, string>> = {
          'case-ledger': SchemaIds.caseLedger,
          'compiled-scenario-plan': SchemaIds.compiledScenario,
          'correction-events': SchemaIds.corrections,
          'document-ast': SchemaIds.documentAst,
          'evidence-index': SchemaIds.evidenceIndex,
          'expected-qa-ledger': SchemaIds.expectedQa,
          'mistake-ledger': SchemaIds.mistakeLedger,
          'scenario-specification': SchemaIds.scenario,
          'fhir-r4-document-bundle': SchemaIds.fhirR4DocumentBundle,
          'ccda-document-export': SchemaIds.ccdaDocumentExport,
          'structured-export-set': SchemaIds.structuredExportSet,
          'structured-export-validation': SchemaIds.structuredExportValidation,
          'image-artifact-set': SchemaIds.imageArtifactSet,
          'image-artifact-validation': SchemaIds.imageArtifactValidation,
          'variant-record': SchemaIds.variantRecord,
          'vendor-conformance': SchemaIds.vendorConformanceReport,
          'vendor-document-presentation': SchemaIds.vendorDocumentPresentation,
          'vendor-profile-lock': SchemaIds.vendorProfileLock,
        };
        const innerSchema = schemaByArtifactType[artifactType];
        if (innerSchema) this.schemas.assert(innerSchema, data);
        const wrapped = envelope(input, artifactType, data, sourceArtifactIds);
        this.schemas.assert(SchemaIds.artifactEnvelope, wrapped);
        await this.store.writeJson(`${relativeDirectory}/${relativePath}`, wrapped);
        artifacts.push({
          artifactId: wrapped.artifactId,
          artifactType,
          relativePath,
          contentHash: wrapped.contentHash,
        });
      };

      const writeRawTextArtifact = async (
        relativePath: string,
        artifactType: string,
        value: string,
      ): Promise<void> => {
        await this.store.writeText(`${relativeDirectory}/${relativePath}`, value);
        const contentHash = createHash('sha256').update(value, 'utf8').digest('hex');
        artifacts.push({
          artifactId: syntheticId('artifact', {
            scenarioId: input.plan.scenario.scenarioId,
            variant: input.variant,
            artifactType,
            relativePath,
            contentHash,
          }),
          artifactType,
          relativePath,
          contentHash,
        });
      };

      await writeArtifact('scenario/source.json', 'scenario-specification', input.plan.scenario);
      await writeArtifact('scenario/compiled-plan.json', 'compiled-scenario-plan', input.plan);
      await writeArtifact('patient-world/case-ledger.json', 'case-ledger', input.ledger);
      await writeArtifact('record/variant-record.json', 'variant-record', input.record);
      await writeArtifact('mistakes/mistake-ledger.json', 'mistake-ledger', input.record.mistakes);
      await writeArtifact(
        'mistakes/corrections.json',
        'correction-events',
        input.record.corrections,
      );
      await writeArtifact('expected/qa-findings.json', 'expected-qa-ledger', input.qa);
      await writeArtifact(
        'research/vendor-profile-lock.json',
        'vendor-profile-lock',
        input.vendorProfileLock,
      );
      await writeArtifact('research/evidence-index.json', 'evidence-index', input.evidenceIndex);

      const astPathByDocumentId = new Map<string, string>();
      for (const document of input.documents) {
        const relativePath = `documents/ast/${documentArtifactStem(document)}.json`;
        await writeArtifact(relativePath, 'document-ast', document);
        astPathByDocumentId.set(document.documentId, relativePath);
      }
      for (const [index, presentation] of input.presentations.entries()) {
        const document = input.documents[index];
        if (!document || presentation.documentType !== document.documentType) {
          throw new Error(`Presentation ${index} does not match its source document.`);
        }
        await writeArtifact(
          `documents/presentation/${documentArtifactStem(document)}.json`,
          'vendor-document-presentation',
          presentation,
          artifacts
            .filter(
              (artifact) =>
                artifact.artifactType === 'document-ast' &&
                artifact.relativePath === astPathByDocumentId.get(document.documentId),
            )
            .map((artifact) => artifact.artifactId),
        );
      }

      for (const bundle of input.structuredExports.fhirR4Documents) {
        const document = input.documents.find(
          (candidate) => candidate.documentId === bundle.identifier.value,
        );
        if (!document) {
          throw new Error(`FHIR Bundle has no source document: ${bundle.identifier.value}.`);
        }
        await writeArtifact(
          `exports/fhir-r4/${documentArtifactStem(document)}.json`,
          'fhir-r4-document-bundle',
          bundle,
          artifacts
            .filter(
              (artifact) =>
                ['case-ledger', 'variant-record'].includes(artifact.artifactType) ||
                (artifact.artifactType === 'document-ast' &&
                  artifact.relativePath === astPathByDocumentId.get(document.documentId)),
            )
            .map((artifact) => artifact.artifactId),
        );
      }
      for (const ccda of input.structuredExports.ccdaDocuments) {
        const document = input.documents.find(
          (candidate) => candidate.documentId === ccda.documentId,
        );
        if (!document) throw new Error(`C-CDA export has no source document: ${ccda.documentId}.`);
        const sourceArtifactIds = artifacts
          .filter(
            (artifact) =>
              ['case-ledger', 'variant-record'].includes(artifact.artifactType) ||
              (artifact.artifactType === 'document-ast' &&
                artifact.relativePath === astPathByDocumentId.get(document.documentId)),
          )
          .map((artifact) => artifact.artifactId);
        await writeArtifact(
          `exports/ccda/${documentArtifactStem(document)}.json`,
          'ccda-document-export',
          ccda,
          sourceArtifactIds,
        );
        await writeRawTextArtifact(
          `exports/ccda/${documentArtifactStem(document)}.xml`,
          'ccda-xml',
          ccda.xml,
        );
      }
      await writeArtifact(
        'exports/structured-export-set.json',
        'structured-export-set',
        input.structuredExports,
        artifacts
          .filter((artifact) =>
            ['fhir-r4-document-bundle', 'ccda-document-export', 'ccda-xml'].includes(
              artifact.artifactType,
            ),
          )
          .map((artifact) => artifact.artifactId),
      );
      await writeArtifact(
        'validation/structured-export.json',
        'structured-export-validation',
        input.structuredExports.validation,
        artifacts
          .filter((artifact) => artifact.artifactType === 'structured-export-set')
          .map((artifact) => artifact.artifactId),
      );

      const renderResults: PdfRenderResult[] = [];
      const sourcePdfs: {
        readonly document: DocumentAst;
        readonly render: PdfRenderResult;
        readonly absolutePath: string;
        readonly relativePath: string;
      }[] = [];
      for (const [index, document] of input.documents.entries()) {
        const relativePdf = `documents/pdf/${documentArtifactStem(document)}.pdf`;
        const absolutePdf = path.join(this.outputRoot, relativeDirectory, relativePdf);
        const presentation = input.presentations[index];
        const result = await this.pdfRenderer.render({
          document,
          outputPath: absolutePdf,
          ...(presentation ? { presentation } : {}),
        });
        renderResults.push(result);
        sourcePdfs.push({
          document,
          render: result,
          absolutePath: absolutePdf,
          relativePath: relativePdf,
        });
        artifacts.push({
          artifactId: syntheticId('artifact', {
            runId,
            documentId: document.documentId,
            type: 'pdf',
          }),
          artifactType: 'pdf',
          relativePath: relativePdf,
          contentHash: result.contentHash,
        });
      }

      const imageArtifacts: ImageArtifactSet = await this.imageArtifactService.project({
        scenarioId: input.plan.scenario.scenarioId,
        variantId: input.record.variantId,
        ledger: input.ledger,
        record: input.record,
        generatedAt: input.plan.compiledAt,
        outputDirectory: path.join(this.outputRoot, relativeDirectory),
        sourcePdfs,
      });
      for (const document of imageArtifacts.documents) {
        for (const page of document.nativePages) {
          artifacts.push({
            artifactId: page.artifactId,
            artifactType: 'page-image-png',
            relativePath: page.relativePath,
            contentHash: page.contentHash,
          });
        }
        for (const page of document.overlayPages) {
          artifacts.push({
            artifactId: page.artifactId,
            artifactType: 'overlay-image-png',
            relativePath: page.relativePath,
            contentHash: page.contentHash,
          });
        }
        for (const page of document.degradedPages) {
          artifacts.push({
            artifactId: page.artifactId,
            artifactType: 'degraded-image-jpeg',
            relativePath: page.relativePath,
            contentHash: page.contentHash,
          });
        }
        artifacts.push({
          artifactId: document.imageOnlyPdf.artifactId,
          artifactType: 'image-only-pdf',
          relativePath: document.imageOnlyPdf.relativePath,
          contentHash: document.imageOnlyPdf.contentHash,
        });
      }
      artifacts.push({
        artifactId: imageArtifacts.dicom.artifactId,
        artifactType: 'dicom',
        relativePath: imageArtifacts.dicom.relativePath,
        contentHash: imageArtifacts.dicom.contentHash,
      });
      const imageSourceArtifactIds = artifacts
        .filter((artifact) =>
          [
            'case-ledger',
            'variant-record',
            'pdf',
            'page-image-png',
            'overlay-image-png',
            'degraded-image-jpeg',
            'image-only-pdf',
            'dicom',
          ].includes(artifact.artifactType),
        )
        .map((artifact) => artifact.artifactId);
      await writeArtifact(
        'images/image-artifact-set.json',
        'image-artifact-set',
        imageArtifacts,
        imageSourceArtifactIds,
      );
      await writeArtifact(
        'validation/image-artifacts.json',
        'image-artifact-validation',
        imageArtifacts.validation,
        artifacts
          .filter((artifact) => artifact.artifactType === 'image-artifact-set')
          .map((artifact) => artifact.artifactId),
      );

      const baseValidation = validateVariant(
        input.ledger,
        input.record,
        input.documents,
        input.qa,
        input.variant,
        renderResults,
      );
      const vendorProfileValid =
        input.vendorConformance.evidenceCoverageValid &&
        input.vendorConformance.propertyEvidenceValid &&
        input.vendorConformance.legalFidelityValid &&
        input.vendorConformance.layoutTokensConstrained &&
        input.vendorConformance.clinicalSemanticsPreserved &&
        input.vendorConformance.unknownPropertiesUseGenericFallback &&
        input.vendorConformance.errors.length === 0;
      const structuredExportValid =
        input.structuredExports.validation.fhirSchemaValid &&
        input.structuredExports.validation.fhirDocumentRulesValid &&
        input.structuredExports.validation.ccdaTemplateValid &&
        input.structuredExports.validation.roundTripValid &&
        input.structuredExports.validation.provenanceValid &&
        input.structuredExports.validation.errors.length === 0;
      const structuredCrossSurfaceValid =
        input.structuredExports.validation.crossSurfaceValid &&
        validatePdfDocumentAgreement(input.documents, renderResults);
      const proprietaryExportAuthorizationGated =
        input.structuredExports.validation.proprietaryExportAuthorizationGated &&
        input.structuredExports.proprietaryExport.status === 'blocked-awaiting-authorization';
      const imageArtifactsValid =
        imageArtifacts.validation.nativeRasterValid &&
        imageArtifacts.validation.scannerTransformValid &&
        imageArtifacts.validation.overlayValid &&
        imageArtifacts.validation.imageOnlyPdfValid &&
        imageArtifacts.validation.dicomSecondaryCaptureValid &&
        imageArtifacts.validation.provenanceChainValid &&
        imageArtifacts.validation.syntheticLabelingValid &&
        imageArtifacts.validation.errors.length === 0;
      const imageFailureDomainValid =
        imageArtifacts.validation.failureDomainClassificationValid &&
        imageArtifacts.validation.expectedFailureDomain === 'document-intelligence' &&
        !imageArtifacts.validation.clinicalRecordMutationsIntroduced;
      const validation = {
        ...baseValidation,
        structuredExportValid,
        structuredCrossSurfaceValid,
        proprietaryExportAuthorizationGated,
        imageArtifactsValid,
        imageFailureDomainValid,
        vendorProfileValid,
      };
      assertValidation(validation);
      await writeArtifact('validation/semantic.json', 'semantic-validation', validation);
      await writeArtifact(
        'validation/render.json',
        'render-validation',
        renderResults.map((result, index) => ({
          documentId: input.documents[index]?.documentId,
          pageCount: result.pageCount,
          contentHash: result.contentHash,
          requiredLabelsPresent: result.requiredLabelsPresent,
          layoutWithinBounds: result.layoutWithinBounds,
        })),
      );
      await writeArtifact(
        'validation/vendor-conformance.json',
        'vendor-conformance',
        input.vendorConformance,
      );

      const canonical = {
        caseLedger: input.ledger,
        variantRecord: input.record,
        documents: input.documents,
        expectedQa: input.qa,
      };
      await writeArtifact('exports/canonical-json/case.json', 'canonical-json', canonical);
      const stages = stageManifests(input, artifacts);
      await writeArtifact('manifests/stages.json', 'stage-execution-manifests', stages);

      const duplicatePaths = artifacts
        .map((artifact) => artifact.relativePath)
        .filter((relativePath, index, paths) => paths.indexOf(relativePath) !== index);
      if (duplicatePaths.length > 0) {
        throw new Error(
          `Run bundle contains duplicate artifact paths: ${duplicatePaths.join(', ')}.`,
        );
      }
      const duplicateArtifactIds = artifacts
        .map((artifact) => artifact.artifactId)
        .filter((artifactId, index, artifactIds) => artifactIds.indexOf(artifactId) !== index);
      if (duplicateArtifactIds.length > 0) {
        throw new Error(
          `Run bundle contains duplicate artifact identities: ${duplicateArtifactIds.join(', ')}.`,
        );
      }

      const manifest: RunBundleManifest = {
        runId,
        scenarioId: input.plan.scenario.scenarioId,
        variant: input.variant,
        ...(input.targetedVariantRequest
          ? { targetedVariantRequest: input.targetedVariantRequest }
          : {}),
        generatedAt: input.plan.compiledAt,
        synthetic: true,
        watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
        semanticHash: sha256(canonical),
        presentationHash: sha256({
          profileLock: input.vendorProfileLock,
          presentations: input.presentations,
        }),
        artifacts,
        stages,
        validation,
      };
      this.schemas.assert(SchemaIds.runBundleManifest, manifest);
      const wrappedManifest = envelope(input, 'run-bundle-manifest', manifest);
      this.schemas.assert(SchemaIds.artifactEnvelope, wrappedManifest);
      await this.store.writeJson(`${relativeDirectory}/manifest.json`, wrappedManifest);
      await this.store.writeText(
        `${relativeDirectory}/run-summary.md`,
        markdownSummary(input, manifest),
      );
      await this.store.publishDirectory(relativeDirectory, finalDirectory);
      return { relativeDirectory: finalDirectory, manifest };
    } catch (error) {
      await this.store.discardDirectory(relativeDirectory);
      throw error;
    }
  }
}

export interface RunBundleIdentity {
  readonly scenarioId: string;
  readonly scenarioContentHash: string;
  readonly seed: number;
  readonly variant: string;
  readonly configurationHash: string;
  readonly vendorProfileLockHash: string;
}

export function runBundleId(identity: RunBundleIdentity): string {
  return syntheticId('run', identity);
}
