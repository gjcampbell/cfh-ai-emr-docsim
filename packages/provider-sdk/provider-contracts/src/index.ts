import type {
  ArtifactEnvelope,
  CaseLedger,
  CampaignPlan,
  StoredPatientProfileRecord,
  DicomSecondaryCaptureArtifact,
  DocumentAst,
  GenerationRunRecord,
  HumanReviewRecord,
  RetentionEvaluation,
  ProprietaryExportAuthorization,
  ProprietaryStructuredExportArtifact,
  ScannerArtifactPlan,
  ServiceTelemetryEvent,
  ServiceWorkItem,
  SyntheticOverlayPlan,
  ResearchSource,
  ResearchTaskSource,
  RunBundleLocator,
  RunBundleManifest,
  VariantRecord,
  VendorDocumentPresentation,
} from '@synthetic-emr/contracts';

export interface LanguageModelRequest {
  readonly taskType:
    | 'health-check'
    | 'narrative-realization'
    | 'patient-profile-authoring'
    | 'scenario-authoring'
    | 'targeted-variant-authoring';
  readonly promptTemplateId: string;
  readonly promptTemplateVersion: string;
  readonly prompt: string;
  readonly structuredInput: unknown;
  readonly inputArtifactHashes: readonly string[];
  readonly outputSchema: Record<string, unknown>;
  readonly timeoutMs: number;
  readonly networkPolicy: 'offline';
  readonly dataClassification: 'synthetic';
}

export interface LanguageModelResponse<T> {
  readonly value: T;
  readonly provider: string;
  readonly providerVersion: string;
  readonly model: string | null;
  readonly promptHash: string;
  readonly schemaHash: string;
  readonly durationMs: number;
  readonly cached: boolean;
}

export interface ProviderCapabilities {
  readonly structuredOutput: boolean;
  readonly textOutput: boolean;
  readonly deterministic: boolean;
  readonly networkPolicy: readonly ('offline' | 'research-allowlist')[];
}

export abstract class LanguageModelProvider {
  abstract generateStructured<T>(request: LanguageModelRequest): Promise<LanguageModelResponse<T>>;
  abstract healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }>;
  abstract getCapabilities(): ProviderCapabilities;
}

export interface PdfRenderRequest {
  readonly document: DocumentAst;
  readonly presentation?: VendorDocumentPresentation;
  readonly outputPath: string;
}

export interface ResearchSourceCaptureRequest {
  readonly source: ResearchTaskSource;
  readonly allowedDomains: readonly string[];
  readonly retrievedAt: string;
  readonly timeoutMs: number;
  readonly maximumBytes: number;
}

export abstract class ResearchSourceProvider {
  abstract capture(request: ResearchSourceCaptureRequest): Promise<ResearchSource>;
  abstract healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }>;
}

export abstract class EvidenceStore {
  abstract putJson(relativePath: string, value: unknown): Promise<string>;
  abstract readJson<T>(relativePath: string): Promise<T>;
  abstract exists(relativePath: string): Promise<boolean>;
}

export interface PdfRenderResult {
  readonly outputPath: string;
  readonly pageCount: number;
  readonly contentHash: string;
  readonly extractedText: string;
  readonly requiredLabelsPresent: boolean;
  readonly layoutWithinBounds: boolean;
}

export abstract class PdfRenderProvider {
  abstract render(request: PdfRenderRequest): Promise<PdfRenderResult>;
  abstract healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }>;
}

export interface PdfRasterizeRequest {
  readonly documentId: string;
  readonly pdfPath: string;
  readonly sourcePdfContentHash: string;
  readonly outputDirectory: string;
  readonly relativeDirectory: string;
  readonly dpi: 96;
}

export interface RasterizedPageResult {
  readonly pageNumber: number;
  readonly outputPath: string;
  readonly relativePath: string;
  readonly widthPixels: number;
  readonly heightPixels: number;
  readonly contentHash: string;
}

export abstract class PdfRasterizeProvider {
  abstract rasterize(request: PdfRasterizeRequest): Promise<readonly RasterizedPageResult[]>;
  abstract healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }>;
}

export interface ImageOverlayRequest {
  readonly documentId: string;
  readonly pageNumber: number;
  readonly inputPath: string;
  readonly sourceContentHash: string;
  readonly outputPath: string;
  readonly relativePath: string;
  readonly dpi: 96;
  readonly plan: SyntheticOverlayPlan;
}

export interface ImageTransformResult {
  readonly outputPath: string;
  readonly relativePath: string;
  readonly widthPixels: number;
  readonly heightPixels: number;
  readonly contentHash: string;
}

export abstract class ImageOverlayProvider {
  abstract apply(request: ImageOverlayRequest): Promise<ImageTransformResult>;
  abstract healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }>;
}

export interface ScannerSimulationRequest {
  readonly documentId: string;
  readonly inputPages: readonly {
    readonly pageNumber: number;
    readonly inputPath: string;
    readonly sourceContentHash: string;
  }[];
  readonly outputDirectory: string;
  readonly relativeDirectory: string;
  readonly outputPdfPath: string;
  readonly relativePdfPath: string;
  readonly dpi: 96;
  readonly plan: ScannerArtifactPlan;
}

export interface ScannerSimulationResult {
  readonly pages: readonly (ImageTransformResult & { readonly pageNumber: number })[];
  readonly imageOnlyPdf: {
    readonly outputPath: string;
    readonly relativePath: string;
    readonly pageCount: number;
    readonly contentHash: string;
    readonly textLayerPresent: false;
  };
}

export abstract class ScannerSimulationProvider {
  abstract simulate(request: ScannerSimulationRequest): Promise<ScannerSimulationResult>;
  abstract healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }>;
}

export interface DicomSecondaryCaptureRequest {
  readonly ledger: CaseLedger;
  readonly encounterId: string;
  readonly generatedAt: string;
  readonly seed: number;
  readonly outputPath: string;
  readonly relativePath: string;
}

export abstract class DicomExportProvider {
  abstract generate(request: DicomSecondaryCaptureRequest): Promise<DicomSecondaryCaptureArtifact>;
  abstract healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }>;
}

export interface TenantWorkspaceScope {
  readonly tenantId: string;
  readonly workspaceId: string;
}

export abstract class CampaignRepository {
  abstract save(plan: CampaignPlan): Promise<void>;
  abstract get(scope: TenantWorkspaceScope, campaignId: string): Promise<CampaignPlan | null>;
  abstract list(scope: TenantWorkspaceScope): Promise<readonly CampaignPlan[]>;
}

export abstract class CampaignSubmissionProvider {
  abstract submit(
    plan: CampaignPlan,
    items: readonly ServiceWorkItem[],
  ): Promise<{ readonly plan: CampaignPlan; readonly items: readonly ServiceWorkItem[] }>;
}

export abstract class RunRepository {
  abstract save(record: GenerationRunRecord): Promise<void>;
  abstract get(
    scope: TenantWorkspaceScope,
    generationRunRecordId: string,
  ): Promise<GenerationRunRecord | null>;
  abstract listForCampaign(
    scope: TenantWorkspaceScope,
    campaignId: string,
  ): Promise<readonly GenerationRunRecord[]>;
  abstract list(scope: TenantWorkspaceScope): Promise<readonly GenerationRunRecord[]>;
}

export interface RunBundlePublishRequest extends TenantWorkspaceScope {
  readonly runId: string;
  readonly localBundleDirectory: string;
  readonly manifestContentHash: string;
  readonly publishedAt: string;
}

export abstract class RunBundlePublisher {
  abstract publish(request: RunBundlePublishRequest): Promise<RunBundleLocator>;
  abstract healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }>;
}

export interface RunBundleReadRequest extends TenantWorkspaceScope {
  readonly locator: RunBundleLocator;
}

export interface RunBundleArtifactReadResult {
  readonly artifactId: string;
  readonly relativePath: string;
  readonly contentHash: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
}

export abstract class RunBundleReader {
  abstract readManifest(
    request: RunBundleReadRequest,
  ): Promise<ArtifactEnvelope<RunBundleManifest>>;
  abstract readArtifact(
    request: RunBundleReadRequest & { readonly artifactId: string },
  ): Promise<RunBundleArtifactReadResult>;
  abstract healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }>;
}

export abstract class RunBundleFolderOpener {
  abstract open(request: RunBundleReadRequest): Promise<void>;
}

export abstract class ClinicalArchetypeDraftRepository {
  abstract save(record: StoredPatientProfileRecord): Promise<void>;
  abstract get(
    scope: TenantWorkspaceScope,
    profileId: string,
  ): Promise<StoredPatientProfileRecord | null>;
  abstract list(scope: TenantWorkspaceScope): Promise<readonly StoredPatientProfileRecord[]>;
}

export abstract class HumanReviewRepository {
  abstract save(record: HumanReviewRecord): Promise<void>;
  abstract get(scope: TenantWorkspaceScope, reviewId: string): Promise<HumanReviewRecord | null>;
  abstract list(scope: TenantWorkspaceScope): Promise<readonly HumanReviewRecord[]>;
}

export abstract class RetentionEvaluationRepository {
  abstract save(evaluation: RetentionEvaluation): Promise<void>;
  abstract list(scope: TenantWorkspaceScope): Promise<readonly RetentionEvaluation[]>;
}

export abstract class WorkQueue {
  abstract enqueue(items: readonly ServiceWorkItem[]): Promise<readonly ServiceWorkItem[]>;
  abstract claim(
    scope: TenantWorkspaceScope,
    workerId: string,
    now: string,
    leaseSeconds: number,
  ): Promise<ServiceWorkItem | null>;
  abstract heartbeat(
    scope: TenantWorkspaceScope,
    workItemId: string,
    workerId: string,
    now: string,
    leaseSeconds: number,
  ): Promise<ServiceWorkItem>;
  abstract complete(
    scope: TenantWorkspaceScope,
    workItemId: string,
    workerId: string,
    now: string,
    resultRunIds: readonly string[],
  ): Promise<ServiceWorkItem>;
  abstract fail(
    scope: TenantWorkspaceScope,
    workItemId: string,
    workerId: string,
    now: string,
    error: NonNullable<ServiceWorkItem['lastError']>,
  ): Promise<ServiceWorkItem>;
  abstract recoverExpired(scope: TenantWorkspaceScope, now: string): Promise<number>;
  abstract resume(
    scope: TenantWorkspaceScope,
    workItemId: string,
    now: string,
  ): Promise<ServiceWorkItem>;
  abstract list(
    scope: TenantWorkspaceScope,
    campaignId: string,
  ): Promise<readonly ServiceWorkItem[]>;
}

export abstract class TelemetryProvider {
  abstract record(event: ServiceTelemetryEvent): Promise<void>;
  abstract healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }>;
}

export interface ProprietaryStructuredExportRequest {
  readonly authorization: ProprietaryExportAuthorization;
  readonly ledger: CaseLedger;
  readonly record: VariantRecord;
  readonly documents: readonly DocumentAst[];
}

export abstract class ProprietaryStructuredExportProvider {
  abstract adapterId(): string;
  abstract export(
    request: ProprietaryStructuredExportRequest,
  ): Promise<readonly ProprietaryStructuredExportArtifact[]>;
  abstract healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }>;
}

export abstract class ArtifactStore {
  abstract prepareDirectory(relativePath: string): Promise<void>;
  abstract publishDirectory(stagingRelativePath: string, finalRelativePath: string): Promise<void>;
  abstract discardDirectory(relativePath: string): Promise<void>;
  abstract writeJson(relativePath: string, value: unknown): Promise<string>;
  abstract writeText(relativePath: string, value: string): Promise<string>;
  abstract writeBytes(relativePath: string, value: Uint8Array): Promise<string>;
  abstract readJson<T>(relativePath: string): Promise<T>;
  abstract exists(relativePath: string): Promise<boolean>;
}

export class ProviderError extends Error {
  public constructor(
    public readonly errorType:
      | 'ProviderCapabilityError'
      | 'ProviderConfigurationError'
      | 'ProviderExecutionError'
      | 'ProviderRateLimitError'
      | 'ProviderIncompatibleVersionError'
      | 'ProviderResponseValidationError'
      | 'ProviderTimeoutError'
      | 'ProviderUnavailableError'
      | 'ResearchPolicyError'
      | 'EvidenceConflictError'
      | 'RenderValidationError'
      | 'ExportConformanceError'
      | 'ResearchEvidenceError',
    message: string,
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = errorType;
  }
}
