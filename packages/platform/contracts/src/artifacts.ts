export interface ArtifactEnvelope<T> {
  readonly schemaVersion: '1.0';
  readonly artifactId: string;
  readonly artifactType: string;
  readonly createdAt: string;
  readonly contentHash: string;
  readonly producer: string;
  readonly producerVersion: string;
  readonly sourceArtifactIds: readonly string[];
  readonly configurationHash: string;
  readonly scenarioId: string;
  readonly generationSeed: number;
  readonly catalogReleaseIds: readonly string[];
  readonly dataClassification: 'synthetic';
  readonly data: T;
}

export interface ResearchArtifactEnvelope<T> {
  readonly schemaVersion: '2.0';
  readonly artifactId: string;
  readonly artifactType: string;
  readonly createdAt: string;
  readonly contentHash: string;
  readonly producer: string;
  readonly producerVersion: string;
  readonly sourceArtifactIds: readonly string[];
  readonly configurationHash: string;
  readonly scope: {
    readonly kind: 'research';
    readonly researchTaskId: string;
  };
  readonly dataClassification: 'public-evidence' | 'customer-authorized-confidential';
  readonly data: T;
}

export type StageStatus = 'completed' | 'failed' | 'running' | 'skipped';

export interface StageExecutionManifest {
  readonly stageId: string;
  readonly stageType: string;
  readonly implementationVersion: string;
  readonly inputArtifacts: readonly ArtifactReference[];
  readonly outputArtifacts: readonly ArtifactReference[];
  readonly configurationHash: string;
  readonly providerIdentity: string | null;
  readonly promptTemplateVersion: string | null;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly attempts: number;
  readonly cacheDisposition: 'hit' | 'miss' | 'not-applicable';
  readonly status: StageStatus;
  readonly error: TypedStageError | null;
}

export interface ArtifactReference {
  readonly artifactId: string;
  readonly contentHash: string;
}

export interface TypedStageError {
  readonly type: string;
  readonly message: string;
  readonly retryable: boolean;
}

export interface RunBundleManifest {
  readonly runId: string;
  readonly scenarioId: string;
  readonly variant: ScenarioVariant;
  readonly targetedVariantRequest?: TargetedVariantRequest;
  readonly generatedAt: string;
  readonly synthetic: true;
  readonly watermark: 'SYNTHETIC - NOT FOR CLINICAL USE';
  readonly semanticHash: string;
  readonly presentationHash?: string;
  readonly artifacts: readonly BundleArtifactEntry[];
  readonly stages: readonly StageExecutionManifest[];
  readonly validation: BundleValidationSummary;
}

export interface RunBundleCompletionMarker {
  readonly schemaVersion: '1.0';
  readonly runId: string;
  readonly manifestContentHash: string;
  readonly publishedAt: string;
  readonly totalBytes: number;
  readonly objectCount?: number;
  readonly synthetic: true;
  readonly dataClassification: 'synthetic';
}

export interface BundleArtifactEntry {
  readonly artifactId: string;
  readonly artifactType: string;
  readonly relativePath: string;
  readonly contentHash: string;
}

export interface DocumentBrowserIndex {
  readonly schemaVersion: '1.0';
  readonly runId: string;
  readonly documents: readonly DocumentBrowserEntry[];
}

export interface DocumentBrowserEntry {
  readonly documentId: string;
  readonly documentType: string;
  readonly occurrenceId?: string;
  readonly occurrenceSequence?: number;
  readonly eventType?: DocumentOccurrenceEvent;
  readonly title: string;
  readonly canonicalOccurrenceAt: string;
  readonly formats: readonly DocumentBrowserFormat[];
}

export type DocumentBrowserArtifactType =
  | 'pdf'
  | 'document-ast'
  | 'vendor-document-presentation'
  | 'fhir-r4-document-bundle'
  | 'ccda-document-export'
  | 'ccda-xml'
  | 'image-only-pdf'
  | 'page-image-png'
  | 'overlay-image-png'
  | 'degraded-image-jpeg';

export interface DocumentBrowserFormat {
  readonly artifactId: string;
  readonly artifactType: DocumentBrowserArtifactType;
  readonly relativePath: string;
  readonly contentType:
    | 'application/pdf'
    | 'application/json; charset=utf-8'
    | 'application/xml; charset=utf-8'
    | 'image/png'
    | 'image/jpeg';
  readonly pageNumber?: number;
}

export interface BundleValidationSummary {
  readonly schemaValid: boolean;
  readonly referentialValid: boolean;
  readonly temporalValid: boolean;
  readonly mutationPrecisionValid: boolean;
  readonly renderValid: boolean;
  readonly structuredExportValid?: boolean;
  readonly structuredCrossSurfaceValid?: boolean;
  readonly proprietaryExportAuthorizationGated?: boolean;
  readonly vendorProfileValid?: boolean;
  readonly imageArtifactsValid?: boolean;
  readonly imageFailureDomainValid?: boolean;
}

import type {
  DocumentOccurrenceEvent,
  ScenarioVariant,
  TargetedVariantRequest,
} from './scenario.js';
