export type PageImageKind = 'degraded-scan' | 'native-raster' | 'synthetic-overlay';

export interface PageImageArtifact {
  readonly artifactId: string;
  readonly documentId: string;
  readonly pageNumber: number;
  readonly kind: PageImageKind;
  readonly mediaType: 'image/jpeg' | 'image/png';
  readonly relativePath: string;
  readonly widthPixels: number;
  readonly heightPixels: number;
  readonly dpi: number;
  readonly contentHash: string;
  readonly sourceContentHash: string;
  readonly transformationPlanId: string | null;
  readonly syntheticMarker: 'SYNTHETIC - NOT FOR CLINICAL USE';
}

export interface SyntheticOverlayPlan {
  readonly planId: string;
  readonly seed: number;
  readonly overlays: readonly (
    | {
        readonly type: 'stamp';
        readonly text: 'SYNTHETIC QA COPY';
        readonly xPercent: number;
        readonly yPercent: number;
        readonly rotationDegrees: number;
        readonly opacity: number;
      }
    | {
        readonly type: 'handwriting';
        readonly text: 'synthetic review note';
        readonly xPercent: number;
        readonly yPercent: number;
        readonly rotationDegrees: number;
        readonly opacity: number;
      }
  )[];
}

export interface ScannerArtifactPlan {
  readonly planId: string;
  readonly seed: number;
  readonly skewDegrees: number;
  readonly jpegQuality: number;
  readonly scannerBandOpacity: number;
  readonly edgeShadowOpacity: number;
  readonly edgeClipPixels: number;
  readonly intendedFailureDomain: 'document-intelligence';
  readonly clinicalRecordMutationIds: readonly [];
}

export interface ImageOnlyPdfArtifact {
  readonly artifactId: string;
  readonly documentId: string;
  readonly relativePath: string;
  readonly pageCount: number;
  readonly contentHash: string;
  readonly sourcePdfContentHash: string;
  readonly transformationPlanId: string;
  readonly textLayerPresent: false;
  readonly syntheticMarker: 'SYNTHETIC - NOT FOR CLINICAL USE';
}

export interface DocumentImageArtifactSet {
  readonly documentId: string;
  readonly documentType: string;
  readonly sourcePdfContentHash: string;
  readonly nativePages: readonly PageImageArtifact[];
  readonly overlayPlan: SyntheticOverlayPlan;
  readonly overlayPages: readonly PageImageArtifact[];
  readonly scannerPlan: ScannerArtifactPlan;
  readonly degradedPages: readonly PageImageArtifact[];
  readonly imageOnlyPdf: ImageOnlyPdfArtifact;
}

export interface DicomWebElement {
  readonly vr: string;
  readonly Value?: readonly (number | string | { readonly Alphabetic: string })[];
  readonly BulkDataURI?: string;
}

export interface DicomSecondaryCaptureArtifact {
  readonly artifactId: string;
  readonly relativePath: string;
  readonly contentHash: string;
  readonly sopClassUid: '1.2.840.10008.5.1.4.1.1.7';
  readonly transferSyntaxUid: '1.2.840.10008.1.2.1';
  readonly studyInstanceUid: string;
  readonly seriesInstanceUid: string;
  readonly sopInstanceUid: string;
  readonly modality: 'OT';
  readonly conversionType: 'SYN';
  readonly rows: 256;
  readonly columns: 256;
  readonly bitsAllocated: 8;
  readonly photometricInterpretation: 'MONOCHROME2';
  readonly patientId: string;
  readonly episodeId: string;
  readonly encounterId: string;
  readonly sourceLedgerContentHash: string;
  readonly generatedAt: string;
  readonly synthetic: true;
  readonly diagnosticUse: false;
  readonly burnedInAnnotation: 'YES';
  readonly syntheticMarker: 'SYNTHETIC - NOT FOR CLINICAL USE';
  readonly fhirLinks: {
    readonly imagingStudyId: string;
    readonly diagnosticReportId: string;
    readonly documentReferenceId: string;
  };
  readonly dicomWebMetadata: Readonly<Record<string, DicomWebElement>>;
}

export interface ImageArtifactValidationReport {
  readonly schemaVersion: '1.0';
  readonly nativeRasterValid: boolean;
  readonly scannerTransformValid: boolean;
  readonly overlayValid: boolean;
  readonly imageOnlyPdfValid: boolean;
  readonly dicomSecondaryCaptureValid: boolean;
  readonly provenanceChainValid: boolean;
  readonly syntheticLabelingValid: boolean;
  readonly failureDomainClassificationValid: boolean;
  readonly expectedFailureDomain: 'document-intelligence';
  readonly clinicalRecordMutationsIntroduced: false;
  readonly externalDicomValidator: 'not-integrated';
  readonly errors: readonly string[];
}

export interface ImageArtifactSet {
  readonly schemaVersion: '1.0';
  readonly imageArtifactSetId: string;
  readonly scenarioId: string;
  readonly variantId: string;
  readonly sourceLedgerContentHash: string;
  readonly sourceVariantContentHash: string;
  readonly generatedAt: string;
  readonly synthetic: true;
  readonly watermark: 'SYNTHETIC - NOT FOR CLINICAL USE';
  readonly documents: readonly DocumentImageArtifactSet[];
  readonly dicom: DicomSecondaryCaptureArtifact;
  readonly validation: ImageArtifactValidationReport;
}

export interface ImageArtifactTargetConfiguration {
  readonly enabled: true;
  readonly rasterDpi: 96;
  readonly overlay: {
    readonly stampEnabled: true;
    readonly handwritingEnabled: true;
  };
  readonly scanner: {
    readonly skewDegrees: number;
    readonly jpegQuality: number;
    readonly scannerBandOpacity: number;
    readonly edgeShadowOpacity: number;
    readonly edgeClipPixels: number;
  };
  readonly dicom: {
    readonly sopClass: 'secondary-capture-image-storage';
    readonly transferSyntax: 'explicit-vr-little-endian';
    readonly rows: 256;
    readonly columns: 256;
  };
}
