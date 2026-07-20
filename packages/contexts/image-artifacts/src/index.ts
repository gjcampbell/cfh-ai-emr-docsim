import path from 'node:path';

import type {
  CaseLedger,
  DocumentAst,
  DocumentImageArtifactSet,
  ImageArtifactSet,
  ImageArtifactTargetConfiguration,
  ImageArtifactValidationReport,
  PageImageArtifact,
  ScannerArtifactPlan,
  SyntheticOverlayPlan,
  VariantRecord,
} from '@synthetic-emr/contracts';
import { deriveSubseed, sha256, syntheticId } from '@synthetic-emr/domain-kernel';
import type {
  DicomExportProvider,
  ImageOverlayProvider,
  PdfRasterizeProvider,
  PdfRenderResult,
  ScannerSimulationProvider,
} from '@synthetic-emr/provider-contracts';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';

export interface ImageSourcePdf {
  readonly document: DocumentAst;
  readonly render: PdfRenderResult;
  readonly absolutePath: string;
  readonly relativePath: string;
}

export interface ImageArtifactProjectionRequest {
  readonly scenarioId: string;
  readonly variantId: string;
  readonly ledger: CaseLedger;
  readonly record: VariantRecord;
  readonly generatedAt: string;
  readonly outputDirectory: string;
  readonly sourcePdfs: readonly ImageSourcePdf[];
}

function pageArtifact(
  source: ImageSourcePdf,
  page: {
    readonly pageNumber: number;
    readonly relativePath: string;
    readonly widthPixels: number;
    readonly heightPixels: number;
    readonly contentHash: string;
  },
  kind: PageImageArtifact['kind'],
  sourceContentHash: string,
  transformationPlanId: string | null,
): PageImageArtifact {
  return {
    artifactId: syntheticId('artifact', {
      documentId: source.document.documentId,
      pageNumber: page.pageNumber,
      kind,
      contentHash: page.contentHash,
    }),
    documentId: source.document.documentId,
    pageNumber: page.pageNumber,
    kind,
    mediaType: kind === 'degraded-scan' ? 'image/jpeg' : 'image/png',
    relativePath: page.relativePath,
    widthPixels: page.widthPixels,
    heightPixels: page.heightPixels,
    dpi: 96,
    contentHash: page.contentHash,
    sourceContentHash,
    transformationPlanId,
    syntheticMarker: 'SYNTHETIC - NOT FOR CLINICAL USE',
  };
}

export class ImageArtifactService {
  public constructor(
    private readonly rasterizer: PdfRasterizeProvider,
    private readonly overlayProvider: ImageOverlayProvider,
    private readonly scannerProvider: ScannerSimulationProvider,
    private readonly dicomProvider: DicomExportProvider,
    private readonly schemas: SchemaRegistry,
    private readonly configuration: ImageArtifactTargetConfiguration,
  ) {}

  async project(request: ImageArtifactProjectionRequest): Promise<ImageArtifactSet> {
    if (!request.sourcePdfs.length) throw new Error('Image projection requires source PDFs.');
    const documents: DocumentImageArtifactSet[] = [];
    for (const source of request.sourcePdfs) {
      const documentStem = source.document.occurrenceId
        ? `${source.document.documentType}--${source.document.occurrenceId}`
        : source.document.documentType;
      const documentSeed = deriveSubseed(
        request.ledger.seed,
        `images:${source.document.documentId}`,
      );
      const nativeRelativeDirectory = path.posix.join('images', 'native', documentStem);
      const native = await this.rasterizer.rasterize({
        documentId: source.document.documentId,
        pdfPath: source.absolutePath,
        sourcePdfContentHash: source.render.contentHash,
        outputDirectory: path.join(request.outputDirectory, nativeRelativeDirectory),
        relativeDirectory: nativeRelativeDirectory,
        dpi: this.configuration.rasterDpi,
      });
      const nativePages = native.map((page) =>
        pageArtifact(source, page, 'native-raster', source.render.contentHash, null),
      );
      const overlayPlan: SyntheticOverlayPlan = {
        planId: syntheticId('overlay-plan', {
          documentId: source.document.documentId,
          seed: documentSeed,
        }),
        seed: documentSeed,
        overlays: [
          {
            type: 'stamp',
            text: 'SYNTHETIC QA COPY',
            xPercent: 75,
            yPercent: 15,
            rotationDegrees: -7,
            opacity: 0.72,
          },
          {
            type: 'handwriting',
            text: 'synthetic review note',
            xPercent: 69,
            yPercent: 86,
            rotationDegrees: -4,
            opacity: 0.72,
          },
        ],
      };
      const overlayPages: PageImageArtifact[] = [];
      for (const page of nativePages) {
        const relativePath = path.posix.join(
          'images',
          'overlay',
          documentStem,
          `page-${String(page.pageNumber).padStart(3, '0')}.png`,
        );
        const result = await this.overlayProvider.apply({
          documentId: source.document.documentId,
          pageNumber: page.pageNumber,
          inputPath: path.join(request.outputDirectory, page.relativePath),
          sourceContentHash: page.contentHash,
          outputPath: path.join(request.outputDirectory, relativePath),
          relativePath,
          dpi: this.configuration.rasterDpi,
          plan: overlayPlan,
        });
        overlayPages.push(
          pageArtifact(
            source,
            { pageNumber: page.pageNumber, ...result },
            'synthetic-overlay',
            page.contentHash,
            overlayPlan.planId,
          ),
        );
      }
      const scannerPlan: ScannerArtifactPlan = {
        planId: syntheticId('scanner-plan', {
          documentId: source.document.documentId,
          seed: documentSeed,
          configuration: this.configuration.scanner,
        }),
        seed: documentSeed,
        ...this.configuration.scanner,
        intendedFailureDomain: 'document-intelligence',
        clinicalRecordMutationIds: [],
      };
      const degradedRelativeDirectory = path.posix.join('images', 'degraded', documentStem);
      const imageOnlyRelativePath = path.posix.join(
        'images',
        'image-only-pdf',
        `${documentStem}.pdf`,
      );
      const scanner = await this.scannerProvider.simulate({
        documentId: source.document.documentId,
        inputPages: overlayPages.map((page) => ({
          pageNumber: page.pageNumber,
          inputPath: path.join(request.outputDirectory, page.relativePath),
          sourceContentHash: page.contentHash,
        })),
        outputDirectory: path.join(request.outputDirectory, degradedRelativeDirectory),
        relativeDirectory: degradedRelativeDirectory,
        outputPdfPath: path.join(request.outputDirectory, imageOnlyRelativePath),
        relativePdfPath: imageOnlyRelativePath,
        dpi: this.configuration.rasterDpi,
        plan: scannerPlan,
      });
      const degradedPages = scanner.pages.map((page) => {
        const overlayPage = overlayPages.find(
          (candidate) => candidate.pageNumber === page.pageNumber,
        );
        if (!overlayPage) throw new Error(`Missing overlay source page ${page.pageNumber}.`);
        return pageArtifact(
          source,
          page,
          'degraded-scan',
          overlayPage.contentHash,
          scannerPlan.planId,
        );
      });
      documents.push({
        documentId: source.document.documentId,
        documentType: source.document.documentType,
        sourcePdfContentHash: source.render.contentHash,
        nativePages,
        overlayPlan,
        overlayPages,
        scannerPlan,
        degradedPages,
        imageOnlyPdf: {
          artifactId: syntheticId('artifact', {
            documentId: source.document.documentId,
            type: 'image-only-pdf',
            contentHash: scanner.imageOnlyPdf.contentHash,
          }),
          documentId: source.document.documentId,
          relativePath: scanner.imageOnlyPdf.relativePath,
          pageCount: scanner.imageOnlyPdf.pageCount,
          contentHash: scanner.imageOnlyPdf.contentHash,
          sourcePdfContentHash: source.render.contentHash,
          transformationPlanId: scannerPlan.planId,
          textLayerPresent: scanner.imageOnlyPdf.textLayerPresent,
          syntheticMarker: 'SYNTHETIC - NOT FOR CLINICAL USE',
        },
      });
    }

    const dicomRelativePath = path.posix.join('imaging', 'synthetic-calibration.dcm');
    const encounter = request.ledger.encounters.at(-1);
    if (!encounter) throw new Error('DICOM projection requires an encounter.');
    const dicom = await this.dicomProvider.generate({
      ledger: request.ledger,
      encounterId: encounter.encounterId,
      generatedAt: request.generatedAt,
      seed: deriveSubseed(request.ledger.seed, `dicom:${request.variantId}`),
      outputPath: path.join(request.outputDirectory, dicomRelativePath),
      relativePath: dicomRelativePath,
    });
    const validation = this.validate(request, documents, dicom);
    this.schemas.assert(SchemaIds.imageArtifactValidation, validation);
    const result: ImageArtifactSet = {
      schemaVersion: '1.0',
      imageArtifactSetId: syntheticId('image-artifact-set', {
        scenarioId: request.scenarioId,
        variantId: request.variantId,
        documents: documents.map((document) => document.documentId),
        dicom: dicom.sopInstanceUid,
      }),
      scenarioId: request.scenarioId,
      variantId: request.variantId,
      sourceLedgerContentHash: sha256(request.ledger),
      sourceVariantContentHash: sha256(request.record),
      generatedAt: request.generatedAt,
      synthetic: true,
      watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
      documents,
      dicom,
      validation,
    };
    this.schemas.assert(SchemaIds.imageArtifactSet, result);
    return result;
  }

  private validate(
    request: ImageArtifactProjectionRequest,
    documents: readonly DocumentImageArtifactSet[],
    dicom: ImageArtifactSet['dicom'],
  ): ImageArtifactValidationReport {
    const nativeRasterValid = documents.every(
      (document) =>
        document.nativePages.length > 0 &&
        document.nativePages.every(
          (page) =>
            page.kind === 'native-raster' &&
            page.mediaType === 'image/png' &&
            page.sourceContentHash === document.sourcePdfContentHash &&
            page.transformationPlanId === null,
        ),
    );
    const overlayValid = documents.every(
      (document) =>
        document.overlayPlan.overlays.some((overlay) => overlay.type === 'stamp') &&
        document.overlayPlan.overlays.some((overlay) => overlay.type === 'handwriting') &&
        document.overlayPages.length === document.nativePages.length &&
        document.overlayPages.every(
          (page, index) =>
            page.sourceContentHash === document.nativePages[index]?.contentHash &&
            page.transformationPlanId === document.overlayPlan.planId,
        ),
    );
    const scannerTransformValid = documents.every(
      (document) =>
        document.scannerPlan.intendedFailureDomain === 'document-intelligence' &&
        document.scannerPlan.clinicalRecordMutationIds.length === 0 &&
        document.degradedPages.length === document.overlayPages.length &&
        document.degradedPages.every(
          (page, index) =>
            page.sourceContentHash === document.overlayPages[index]?.contentHash &&
            page.transformationPlanId === document.scannerPlan.planId,
        ),
    );
    const imageOnlyPdfValid = documents.every(
      (document) =>
        document.imageOnlyPdf.pageCount === document.degradedPages.length &&
        !document.imageOnlyPdf.textLayerPresent &&
        document.imageOnlyPdf.sourcePdfContentHash === document.sourcePdfContentHash &&
        document.imageOnlyPdf.transformationPlanId === document.scannerPlan.planId,
    );
    const dicomSecondaryCaptureValid =
      dicom.sopClassUid === '1.2.840.10008.5.1.4.1.1.7' &&
      dicom.transferSyntaxUid === '1.2.840.10008.1.2.1' &&
      dicom.modality === 'OT' &&
      dicom.conversionType === 'SYN' &&
      dicom.rows === 256 &&
      dicom.columns === 256 &&
      dicom.burnedInAnnotation === 'YES' &&
      dicom.sourceLedgerContentHash === sha256(request.ledger) &&
      new Set([dicom.studyInstanceUid, dicom.seriesInstanceUid, dicom.sopInstanceUid]).size === 3 &&
      dicom.dicomWebMetadata['7FE00010']?.BulkDataURI !== undefined;
    const provenanceChainValid =
      documents.length === request.sourcePdfs.length &&
      documents.every(
        (document, index) =>
          document.documentId === request.sourcePdfs[index]?.document.documentId &&
          document.sourcePdfContentHash === request.sourcePdfs[index]?.render.contentHash,
      ) &&
      dicom.sourceLedgerContentHash === sha256(request.ledger);
    const syntheticLabelingValid =
      documents.every(
        (document) =>
          [...document.nativePages, ...document.overlayPages, ...document.degradedPages].every(
            (page) => page.syntheticMarker === 'SYNTHETIC - NOT FOR CLINICAL USE',
          ) && document.imageOnlyPdf.syntheticMarker === 'SYNTHETIC - NOT FOR CLINICAL USE',
      ) &&
      dicom.synthetic &&
      !dicom.diagnosticUse &&
      dicom.syntheticMarker === 'SYNTHETIC - NOT FOR CLINICAL USE';
    const failureDomainClassificationValid = documents.every(
      (document) =>
        document.scannerPlan.intendedFailureDomain === 'document-intelligence' &&
        document.scannerPlan.clinicalRecordMutationIds.length === 0,
    );
    const checks = {
      nativeRasterValid,
      scannerTransformValid,
      overlayValid,
      imageOnlyPdfValid,
      dicomSecondaryCaptureValid,
      provenanceChainValid,
      syntheticLabelingValid,
      failureDomainClassificationValid,
    };
    return {
      schemaVersion: '1.0',
      ...checks,
      expectedFailureDomain: 'document-intelligence',
      clinicalRecordMutationsIntroduced: false,
      externalDicomValidator: 'not-integrated',
      errors: Object.entries(checks)
        .filter(([, valid]) => !valid)
        .map(([name]) => `${name} failed.`),
    };
  }
}
