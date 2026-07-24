import { timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type {
  ArtifactEnvelope,
  BundleArtifactEntry,
  DocumentAst,
  DocumentBrowserArtifactType,
  DocumentBrowserFormat,
  DocumentBrowserIndex,
  GenerationRunRecord,
  HumanReviewRole,
  HumanReviewTargetType,
  PatientProfileAuthoringRequest,
  PatientProfileRecord,
  ProfileScenarioAuthoringRequest,
  RetentionArtifactDescriptor,
  RunBundleManifest,
  ScenarioAuthoringRequest,
  ScenarioSpecification,
  ServiceOutputFormat,
  TargetedVariantAuthoringRequest,
  TargetedVariantRequest,
  TenantWorkspacePolicy,
} from '@synthetic-emr/contracts';
import type { CoverageReport } from '@synthetic-emr/evaluation';
import {
  CampaignPlanningService,
  type AuthoringAssistantService,
  coverageDashboardHtml,
  createTargetedVariantRequest,
  DuplicateClinicalArchetypeError,
  generationRunRecordId,
  HumanReviewService,
  normalizePatientProfile,
  PatientProfileService,
  ProfileScenarioAuthoringError,
  queuedGenerationRunRecord,
  RetentionPlanningService,
} from '@synthetic-emr/productization';
import type {
  CampaignRepository,
  CampaignSubmissionProvider,
  ClinicalArchetypeDraftRepository,
  HumanReviewRepository,
  RunRepository,
  RunBundleFolderOpener,
  RetentionEvaluationRepository,
  RunBundleReader,
  TelemetryProvider,
  WorkQueue,
} from '@synthetic-emr/provider-contracts';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';
import { generationStudioHtml } from '@synthetic-emr/generator-web';
import {
  deriveTargetedVariantScenario,
  targetedVariantCapabilityForPair,
} from '@synthetic-emr/scenarios';

import type { LocalStudioSession } from './studio-session.js';
import { createZipArchive } from './zip-archive.js';

const monacoVsDirectory = path.resolve(
  path.dirname(fileURLToPath(import.meta.resolve('monaco-editor'))),
  '..',
  '..',
  'min',
  'vs',
);
const monacoAssetPrefix = '/assets/monaco/vs/';
const monacoContentTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
]);
const studioClientDirectory = path.resolve(
  path.dirname(fileURLToPath(import.meta.resolve('@synthetic-emr/generator-web'))),
  '..',
  'dist',
);
const studioClientAssetPrefix = '/assets/studio/';
const studioClientContentTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
]);

const outputFormats: readonly ServiceOutputFormat[] = [
  'c-cda',
  'canonical-json',
  'dicom',
  'expected-qa-ledger',
  'fhir-r4',
  'page-images',
  'pdf',
  'scanner-artifacts',
];

const documentPreviewContentTypes = new Map<
  DocumentBrowserArtifactType,
  DocumentBrowserFormat['contentType']
>([
  ['pdf', 'application/pdf'],
  ['document-ast', 'application/json; charset=utf-8'],
  ['vendor-document-presentation', 'application/json; charset=utf-8'],
  ['fhir-r4-document-bundle', 'application/json; charset=utf-8'],
  ['ccda-document-export', 'application/json; charset=utf-8'],
  ['ccda-xml', 'application/xml; charset=utf-8'],
  ['image-only-pdf', 'application/pdf'],
  ['page-image-png', 'image/png'],
  ['overlay-image-png', 'image/png'],
  ['degraded-image-jpeg', 'image/jpeg'],
]);

const documentPreviewOrder: readonly DocumentBrowserArtifactType[] = [
  'pdf',
  'document-ast',
  'vendor-document-presentation',
  'fhir-r4-document-bundle',
  'ccda-xml',
  'ccda-document-export',
  'image-only-pdf',
  'page-image-png',
  'overlay-image-png',
  'degraded-image-jpeg',
];

function previewArtifactType(value: string): DocumentBrowserArtifactType | null {
  return documentPreviewContentTypes.has(value as DocumentBrowserArtifactType)
    ? (value as DocumentBrowserArtifactType)
    : null;
}

function documentArtifactStem(
  artifact: Pick<BundleArtifactEntry, 'artifactType' | 'relativePath'>,
): string | null {
  const artifactType = previewArtifactType(artifact.artifactType);
  if (!artifactType) return null;
  const parts = artifact.relativePath.replaceAll('\\', '/').split('/');
  if (
    artifactType === 'page-image-png' ||
    artifactType === 'overlay-image-png' ||
    artifactType === 'degraded-image-jpeg'
  ) {
    return parts.at(-2) ?? null;
  }
  return parts.at(-1)?.replace(/\.(?:json|xml|pdf)$/i, '') ?? null;
}

function documentFormats(
  artifacts: readonly BundleArtifactEntry[],
  stem: string,
): readonly DocumentBrowserFormat[] {
  return artifacts
    .flatMap((artifact): DocumentBrowserFormat[] => {
      const artifactType = previewArtifactType(artifact.artifactType);
      const contentType = artifactType ? documentPreviewContentTypes.get(artifactType) : undefined;
      if (!artifactType || !contentType || documentArtifactStem(artifact) !== stem) return [];
      const pageMatch = /\/page-(\d+)\.(?:png|jpg)$/i.exec(
        artifact.relativePath.replaceAll('\\', '/'),
      );
      return [
        {
          artifactId: artifact.artifactId,
          artifactType,
          relativePath: artifact.relativePath,
          contentType,
          ...(pageMatch ? { pageNumber: Number(pageMatch[1]) } : {}),
        },
      ];
    })
    .sort(
      (left, right) =>
        documentPreviewOrder.indexOf(left.artifactType) -
          documentPreviewOrder.indexOf(right.artifactType) ||
        (left.pageNumber ?? 0) - (right.pageNumber ?? 0) ||
        left.relativePath.localeCompare(right.relativePath),
    );
}

export interface AuthenticatedScope {
  readonly tenantId: string;
  readonly workspaceId: string;
}

export interface GeneratorApiOptions {
  readonly token?: string;
  readonly authenticate?: (request: IncomingMessage) => Promise<AuthenticatedScope | null>;
  readonly localStudioSession?: LocalStudioSession;
  readonly bodyLimitBytes: number;
  readonly providers: {
    readonly campaigns: CampaignRepository;
    readonly archetypeDrafts: ClinicalArchetypeDraftRepository;
    readonly submissions: CampaignSubmissionProvider;
    readonly reviews: HumanReviewRepository;
    readonly runs: RunRepository;
    readonly retention: RetentionEvaluationRepository;
    readonly queue: WorkQueue;
    readonly telemetry: TelemetryProvider;
  };
  readonly bundleFolderOpener?: RunBundleFolderOpener;
  readonly bundleReader: RunBundleReader;
  readonly healthChecks?: readonly (() => Promise<{
    readonly healthy: boolean;
    readonly detail: string;
  }>)[];
  readonly schemas: SchemaRegistry;
  readonly coverage: CoverageReport;
  readonly catalogs?: {
    readonly documentTypes: readonly unknown[];
    readonly archetypes: readonly unknown[];
    readonly vendorProfiles: readonly unknown[];
  };
  readonly scenarioTemplates: readonly ScenarioSpecification[];
  readonly authoringAssistantProvider?: 'codex-cli' | 'recorded';
  readonly authoringAssistant?: Pick<
    AuthoringAssistantService,
    'draftPatientProfile' | 'draftScenario' | 'draftScenarioFromProfile' | 'suggestTargetedVariant'
  >;
  readonly compileScenario: (scenario: unknown) => void;
  readonly now: () => string;
  readonly tenancy: {
    readonly maximumScenariosPerCampaign: number;
    readonly maximumConcurrentJobs: number;
    readonly maximumAttempts: number;
    readonly artifactRetentionDays: number;
  };
}

class HttpError extends Error {
  public constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

function applySecurityHeaders(response: ServerResponse): void {
  response.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; worker-src 'self' blob:; frame-src blob:; img-src blob: data:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  );
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Cache-Control', 'no-store');
}

async function monacoAsset(response: ServerResponse, pathname: string): Promise<void> {
  const requested = decodeURIComponent(pathname.slice(monacoAssetPrefix.length));
  const segments = requested.split('/');
  if (
    !requested ||
    requested.startsWith('/') ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new HttpError(404, 'Monaco asset not found.');
  }
  const target = path.resolve(monacoVsDirectory, ...segments);
  if (!target.startsWith(`${monacoVsDirectory}${path.sep}`)) {
    throw new HttpError(404, 'Monaco asset not found.');
  }
  const contentType = monacoContentTypes.get(path.extname(target).toLowerCase());
  if (!contentType) throw new HttpError(404, 'Monaco asset not found.');
  let value: Uint8Array;
  try {
    value = await readFile(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new HttpError(404, 'Monaco asset not found.');
    }
    throw error;
  }
  applySecurityHeaders(response);
  response.statusCode = 200;
  response.setHeader('Content-Type', contentType);
  response.setHeader('Content-Length', String(value.byteLength));
  response.setHeader('Cache-Control', 'public, max-age=86400');
  response.end(Buffer.from(value));
}

function json(response: ServerResponse, statusCode: number, value: unknown): void {
  applySecurityHeaders(response);
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(`${JSON.stringify(value)}\n`);
}

function html(response: ServerResponse, value: string): void {
  applySecurityHeaders(response);
  response.statusCode = 200;
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.end(value);
}

async function studioClientAsset(response: ServerResponse, pathname: string): Promise<void> {
  const requested = decodeURIComponent(pathname.slice(studioClientAssetPrefix.length));
  const segments = requested.split('/');
  if (
    !requested ||
    requested.startsWith('/') ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new HttpError(404, 'Generation Studio asset not found.');
  }
  const target = path.resolve(studioClientDirectory, ...segments);
  if (!target.startsWith(`${studioClientDirectory}${path.sep}`)) {
    throw new HttpError(404, 'Generation Studio asset not found.');
  }
  const contentType = studioClientContentTypes.get(path.extname(target).toLowerCase());
  if (!contentType) throw new HttpError(404, 'Generation Studio asset not found.');
  let value: Uint8Array;
  try {
    value = await readFile(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new HttpError(404, 'Generation Studio asset not found.');
    }
    throw error;
  }
  applySecurityHeaders(response);
  response.statusCode = 200;
  response.setHeader('Content-Type', contentType);
  response.setHeader('Content-Length', String(value.byteLength));
  response.end(value);
}

function noContent(response: ServerResponse): void {
  applySecurityHeaders(response);
  response.statusCode = 204;
  response.end();
}

function bytes(
  response: ServerResponse,
  value: Uint8Array,
  contentType: string,
  fileName: string,
  disposition: 'attachment' | 'inline' = 'inline',
): void {
  applySecurityHeaders(response);
  response.statusCode = 200;
  response.setHeader('Content-Type', contentType);
  response.setHeader('Content-Disposition', `${disposition}; filename="${fileName}"`);
  response.setHeader('Content-Length', String(value.byteLength));
  response.end(Buffer.from(value));
}

function authorized(request: IncomingMessage, expected: string): boolean {
  const value = request.headers.authorization;
  if (!value?.startsWith('Bearer ')) return false;
  const provided = Buffer.from(value.slice(7));
  const target = Buffer.from(expected);
  return provided.length === target.length && timingSafeEqual(provided, target);
}

function scopeFrom(request: IncomingMessage): AuthenticatedScope {
  const tenantId = request.headers['x-synthetic-tenant-id'];
  const workspaceId = request.headers['x-synthetic-workspace-id'];
  if (
    typeof tenantId !== 'string' ||
    !/^syn-tenant-[a-z0-9-]+$/.test(tenantId) ||
    typeof workspaceId !== 'string' ||
    !/^syn-workspace-[a-z0-9-]+$/.test(workspaceId)
  ) {
    throw new HttpError(400, 'Valid synthetic tenant and workspace headers are required.');
  }
  return { tenantId, workspaceId };
}

function validatedScope(scope: AuthenticatedScope): AuthenticatedScope {
  if (
    !/^syn-tenant-[a-z0-9-]+$/.test(scope.tenantId) ||
    !/^syn-workspace-[a-z0-9-]+$/.test(scope.workspaceId)
  ) {
    throw new HttpError(403, 'Authenticated tenant/workspace claims are invalid.');
  }
  return scope;
}

async function body<T>(request: IncomingMessage, limit: number): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > limit) throw new HttpError(413, 'Request body exceeds the configured limit.');
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON.');
  }
}

function policy(scope: AuthenticatedScope, options: GeneratorApiOptions): TenantWorkspacePolicy {
  return {
    schemaVersion: '1.0',
    ...scope,
    enabled: true,
    dataClassification: 'synthetic',
    maximumScenariosPerCampaign: options.tenancy.maximumScenariosPerCampaign,
    maximumConcurrentJobs: options.tenancy.maximumConcurrentJobs,
    maximumAttempts: options.tenancy.maximumAttempts,
    allowedOutputFormats: outputFormats,
    artifactRetentionDays: options.tenancy.artifactRetentionDays,
    legalHold: false,
    requireHumanReviewForNewGoldens: true,
  };
}

function templateStudioHtml(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Synthetic Template Studio</title><style>body{font:15px system-ui;margin:2rem;max-width:1000px}textarea{width:100%;height:55vh;font:13px monospace}button{padding:.7rem 1rem}pre{white-space:pre-wrap}.warning{color:#9b2533;font-weight:700}</style></head><body><p class="warning">SYNTHETIC - NOT FOR CLINICAL USE</p><h1>Template Studio — validation workspace</h1><p>Paste a complete industry document definition set. This workspace validates drafts only; it cannot publish a catalog release or approve a golden.</p><textarea id="draft">{}</textarea><p><button id="validate">Validate draft</button></p><pre id="result"></pre><script>document.getElementById('validate').addEventListener('click',async()=>{const result=document.getElementById('result');try{const definitionSet=JSON.parse(document.getElementById('draft').value);const response=await fetch('/v1/template-studio/validate',{method:'POST',headers:{'content-type':'application/json','authorization':sessionStorage.getItem('syntheticBearer')||'','x-synthetic-tenant-id':sessionStorage.getItem('syntheticTenant')||'','x-synthetic-workspace-id':sessionStorage.getItem('syntheticWorkspace')||''},body:JSON.stringify({definitionSet})});result.textContent=JSON.stringify(await response.json(),null,2)}catch(error){result.textContent=String(error)}})</script></body></html>`;
}

function routeId(pathname: string, prefix: string, suffix = ''): string | null {
  if (!pathname.startsWith(prefix) || (suffix && !pathname.endsWith(suffix))) return null;
  const end = suffix ? -suffix.length : undefined;
  const value = pathname.slice(prefix.length, end);
  return value && !value.includes('/') ? decodeURIComponent(value) : null;
}

function routeParts(pathname: string, pattern: RegExp): readonly string[] | null {
  const match = pattern.exec(pathname);
  return match ? match.slice(1).map((value) => decodeURIComponent(value)) : null;
}

function browsableRun(record: GenerationRunRecord): Omit<GenerationRunRecord, 'bundleLocators'> & {
  readonly publishedBundles: readonly {
    readonly runId: string;
    readonly totalBytes: number;
    readonly manifestContentHash: string;
    readonly publishedAt: string;
  }[];
} {
  const { bundleLocators, ...summary } = record;
  return {
    ...summary,
    publishedBundles: bundleLocators.map(
      ({ runId, totalBytes, manifestContentHash, publishedAt }) => ({
        runId,
        totalBytes,
        manifestContentHash,
        publishedAt,
      }),
    ),
  };
}

async function completedBaseContext(
  options: GeneratorApiOptions,
  scope: AuthenticatedScope,
  baseGenerationRunRecordId: string,
): Promise<{
  readonly baseRun: GenerationRunRecord;
  readonly baseDocuments: readonly DocumentAst[];
  readonly baseRunId: string;
  readonly baseScenario: ScenarioSpecification;
}> {
  const baseRun = await options.providers.runs.get(scope, baseGenerationRunRecordId);
  if (!baseRun) throw new HttpError(404, 'Base generation run not found.');
  if (baseRun.status !== 'completed') {
    throw new HttpError(409, 'The immutable base must complete before deriving a variant.');
  }
  const baseBundles: Array<{
    readonly locator: GenerationRunRecord['bundleLocators'][number];
    readonly manifest: ArtifactEnvelope<RunBundleManifest>;
  }> = [];
  for (const locator of baseRun.bundleLocators) {
    const manifest = await options.bundleReader.readManifest({ ...scope, locator });
    options.schemas.assert(SchemaIds.artifactEnvelope, manifest);
    options.schemas.assert(SchemaIds.runBundleManifest, manifest.data);
    if (manifest.data.variant === 'base') baseBundles.push({ locator, manifest });
  }
  if (baseBundles.length !== 1) {
    throw new HttpError(409, 'A targeted variant requires exactly one immutable base bundle.');
  }
  const baseBundle = baseBundles[0]!;
  const canonicalArtifact = baseBundle.manifest.data.artifacts.find(
    (artifact) => artifact.artifactType === 'canonical-json',
  );
  if (!canonicalArtifact) {
    throw new HttpError(409, 'The immutable base has no canonical document export.');
  }
  const canonicalRead = await options.bundleReader.readArtifact({
    ...scope,
    locator: baseBundle.locator,
    artifactId: canonicalArtifact.artifactId,
  });
  const canonicalEnvelope = JSON.parse(
    Buffer.from(canonicalRead.bytes).toString('utf8'),
  ) as ArtifactEnvelope<{ readonly documents?: readonly unknown[] }>;
  options.schemas.assert(SchemaIds.artifactEnvelope, canonicalEnvelope);
  if (
    canonicalEnvelope.artifactId !== canonicalArtifact.artifactId ||
    canonicalEnvelope.artifactType !== 'canonical-json' ||
    canonicalEnvelope.contentHash !== canonicalArtifact.contentHash ||
    !Array.isArray(canonicalEnvelope.data.documents)
  ) {
    throw new HttpError(409, 'The immutable base canonical document export is invalid.');
  }
  const baseDocuments = canonicalEnvelope.data.documents.map((value) => {
    options.schemas.assert(SchemaIds.documentAst, value);
    return value as DocumentAst;
  });
  const campaign = await options.providers.campaigns.get(scope, baseRun.campaignId);
  const baseScenario = campaign?.scenarios.find(
    (item) =>
      item.workItemId === baseRun.workItemId ||
      (item.scenarioId === baseRun.scenarioId &&
        item.scenarioContentHash === baseRun.scenarioContentHash),
  )?.scenario;
  if (!baseScenario) {
    throw new HttpError(409, 'The immutable base scenario snapshot is unavailable.');
  }
  return {
    baseRun,
    baseDocuments,
    baseRunId: baseBundle.locator.runId,
    baseScenario,
  };
}

function targetedFailureForDocumentPair(
  context: Awaited<ReturnType<typeof completedBaseContext>>,
  triggerDocumentId: string | undefined,
  comparisonDocumentId: string | undefined,
) {
  if (!triggerDocumentId && !comparisonDocumentId) return undefined;
  if (!triggerDocumentId || !comparisonDocumentId) {
    throw new HttpError(400, 'Trigger and comparison document IDs must be supplied together.');
  }
  if (triggerDocumentId === comparisonDocumentId) {
    throw new HttpError(422, 'Choose two different base documents for a targeted failure.');
  }
  const triggerDocument = context.baseDocuments.find(
    (document) => document.documentId === triggerDocumentId,
  );
  const comparisonDocument = context.baseDocuments.find(
    (document) => document.documentId === comparisonDocumentId,
  );
  if (!triggerDocument || !comparisonDocument) {
    throw new HttpError(422, 'The selected document pair is not in the immutable base bundle.');
  }
  const capability = targetedVariantCapabilityForPair(
    triggerDocument.documentType,
    comparisonDocument.documentType,
  );
  if (!capability) {
    throw new HttpError(
      422,
      `No controlled failure compares ${triggerDocument.documentType} with ${comparisonDocument.documentType}.`,
    );
  }
  return capability;
}

export function createGeneratorApiServer(options: GeneratorApiOptions): Server {
  const localStudioSession = options.authenticate ? undefined : options.localStudioSession;
  const campaignPlanning = new CampaignPlanningService(
    options.providers.submissions,
    options.providers.telemetry,
    options.schemas,
  );
  const patientProfileService = new PatientProfileService(
    options.providers.archetypeDrafts,
    options.providers.telemetry,
    options.schemas,
    options.scenarioTemplates,
  );
  const humanReviews = new HumanReviewService(
    options.providers.reviews,
    options.providers.telemetry,
    options.schemas,
  );
  const retention = new RetentionPlanningService(
    options.providers.retention,
    options.providers.telemetry,
    options.schemas,
  );
  const patientProfiles = async (scope: AuthenticatedScope): Promise<PatientProfileRecord[]> => {
    const profiles = (await options.providers.archetypeDrafts.list(scope)).map((stored) =>
      normalizePatientProfile(stored, options.scenarioTemplates),
    );
    for (const profile of profiles) options.schemas.assert(SchemaIds.patientProfileRecord, profile);
    return profiles;
  };
  const patientProfile = async (
    scope: AuthenticatedScope,
    profileId: string,
  ): Promise<PatientProfileRecord | null> => {
    const direct = await options.providers.archetypeDrafts.get(scope, profileId);
    if (direct) {
      const normalized = normalizePatientProfile(direct, options.scenarioTemplates);
      options.schemas.assert(SchemaIds.patientProfileRecord, normalized);
      return normalized;
    }
    return (
      (await patientProfiles(scope)).find((profile) => profile.profileId === profileId) ?? null
    );
  };
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://service.local');
      if (request.method === 'GET' && url.pathname === '/health') {
        const dependencies = await Promise.all(
          (options.healthChecks ?? []).map(async (check) => check()),
        );
        const healthy = dependencies.every((dependency) => dependency.healthy);
        json(response, healthy ? 200 : 503, {
          status: healthy ? 'healthy' : 'unhealthy',
          service: 'synthetic-emr-generator-api',
          dataClassification: 'operational-metadata',
          dependencies,
        });
        return;
      }
      if (request.method === 'GET' && url.pathname.startsWith(monacoAssetPrefix)) {
        await monacoAsset(response, url.pathname);
        return;
      }
      if (request.method === 'GET' && url.pathname.startsWith(studioClientAssetPrefix)) {
        await studioClientAsset(response, url.pathname);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/generation-studio') {
        const studioCookie = localStudioSession?.issueCookie(request);
        if (studioCookie) response.setHeader('Set-Cookie', studioCookie);
        html(
          response,
          generationStudioHtml({
            automaticLocalSession: Boolean(studioCookie),
            canOpenBundleFolders: Boolean(studioCookie && options.bundleFolderOpener),
            ...(options.authoringAssistantProvider
              ? { authoringAssistantProvider: options.authoringAssistantProvider }
              : {}),
          }),
        );
        return;
      }
      let authenticatedScope: AuthenticatedScope | null = null;
      if (options.authenticate) {
        authenticatedScope = await options.authenticate(request);
      } else if (request.headers.authorization !== undefined) {
        authenticatedScope =
          options.token && authorized(request, options.token) ? scopeFrom(request) : null;
      } else {
        authenticatedScope = localStudioSession?.authenticate(request) ?? null;
      }
      if (!authenticatedScope) throw new HttpError(401, 'Unauthorized.');
      const scope = validatedScope(authenticatedScope);

      if (request.method === 'GET' && url.pathname === '/v1/coverage') {
        json(response, 200, options.coverage);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/v1/campaigns') {
        json(response, 200, await options.providers.campaigns.list(scope));
        return;
      }
      if (request.method === 'GET' && url.pathname === '/v1/generation-runs') {
        json(response, 200, (await options.providers.runs.list(scope)).map(browsableRun));
        return;
      }
      if (request.method === 'GET' && url.pathname === '/v1/scenario-templates') {
        json(response, 200, options.scenarioTemplates);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/v1/schemas/scenario') {
        json(response, 200, options.schemas.schema(SchemaIds.scenario));
        return;
      }
      if (request.method === 'GET' && url.pathname === '/v1/catalog/document-types') {
        json(response, 200, options.catalogs?.documentTypes ?? []);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/v1/catalog/archetypes') {
        json(response, 200, options.catalogs?.archetypes ?? []);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/v1/vendor-profiles') {
        json(response, 200, options.catalogs?.vendorProfiles ?? []);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/v1/coverage/dashboard') {
        html(response, coverageDashboardHtml(options.coverage));
        return;
      }
      if (request.method === 'GET' && url.pathname === '/template-studio') {
        html(response, templateStudioHtml());
        return;
      }
      if (request.method === 'POST' && url.pathname === '/v1/template-studio/validate') {
        const value = await body<{ readonly definitionSet: unknown }>(
          request,
          options.bodyLimitBytes,
        );
        const validation = options.schemas.validate(
          SchemaIds.industryDocumentDefinitionSet,
          value.definitionSet,
        );
        json(response, validation.valid ? 200 : 422, validation);
        return;
      }
      if (request.method === 'POST' && url.pathname === '/v1/scenarios/validate') {
        const value = await body<ScenarioSpecification>(request, options.bodyLimitBytes);
        const validation = options.schemas.validate(SchemaIds.scenario, value);
        if (!validation.valid) {
          json(response, 422, validation);
          return;
        }
        try {
          options.compileScenario(value);
          json(response, 200, validation);
        } catch (error) {
          json(response, 422, {
            valid: false,
            errors: [
              {
                keyword: 'controlledScenario',
                instancePath: '',
                schemaPath: '#/controlledScenario',
                params: {},
                message: error instanceof Error ? error.message : String(error),
              },
            ],
          });
        }
        return;
      }
      if (request.method === 'POST' && url.pathname === '/v1/authoring/scenario-suggestion') {
        if (!options.authoringAssistant) {
          throw new HttpError(503, 'The authoring assistant is not configured.');
        }
        const value = await body<ScenarioAuthoringRequest>(request, options.bodyLimitBytes);
        const validation = options.schemas.validate(SchemaIds.scenarioAuthoringRequest, value);
        if (!validation.valid) {
          json(response, 422, validation);
          return;
        }
        json(response, 200, await options.authoringAssistant.draftScenario(value));
        return;
      }
      if (request.method === 'POST' && url.pathname === '/v1/campaigns') {
        const idempotencyKey = request.headers['idempotency-key'];
        if (typeof idempotencyKey !== 'string') {
          throw new HttpError(400, 'Idempotency-Key header is required.');
        }
        const value = await body<{
          readonly scenarios: readonly ScenarioSpecification[];
          readonly createdBy: string;
        }>(request, options.bodyLimitBytes);
        for (const scenario of value.scenarios) options.compileScenario(scenario);
        const plan = await campaignPlanning.planAndEnqueue({
          policy: policy(scope, options),
          scenarios: value.scenarios,
          createdBy: value.createdBy,
          createdAt: options.now(),
          idempotencyKey,
        });
        const items = await options.providers.queue.list(scope, plan.campaignId);
        for (const item of items) {
          const run = queuedGenerationRunRecord(item);
          options.schemas.assert(SchemaIds.generationRunRecord, run);
          if (!(await options.providers.runs.get(scope, run.generationRunRecordId))) {
            await options.providers.runs.save(run);
          }
        }
        json(response, 202, plan);
        return;
      }
      if (request.method === 'POST' && url.pathname === '/v1/generation-runs') {
        const idempotencyKey = request.headers['idempotency-key'];
        if (typeof idempotencyKey !== 'string') {
          throw new HttpError(400, 'Idempotency-Key header is required.');
        }
        const value = await body<{
          readonly scenario: ScenarioSpecification;
          readonly createdBy: string;
        }>(request, options.bodyLimitBytes);
        options.compileScenario(value.scenario);
        const plan = await campaignPlanning.planAndEnqueue({
          policy: policy(scope, options),
          scenarios: [value.scenario],
          createdBy: value.createdBy,
          createdAt: options.now(),
          idempotencyKey,
        });
        const item = (await options.providers.queue.list(scope, plan.campaignId))[0];
        if (!item) throw new Error('Generation work was not created.');
        const run = queuedGenerationRunRecord(item);
        options.schemas.assert(SchemaIds.generationRunRecord, run);
        await options.providers.runs.save(run);
        json(response, 202, run);
        return;
      }
      const targetedVariantParts = routeParts(
        url.pathname,
        /^\/v1\/generation-runs\/([^/]+)\/targeted-variants$/,
      );
      const targetedVariantSuggestionParts = routeParts(
        url.pathname,
        /^\/v1\/generation-runs\/([^/]+)\/targeted-variant-suggestion$/,
      );
      if (request.method === 'POST' && targetedVariantSuggestionParts) {
        if (!options.authoringAssistant) {
          throw new HttpError(503, 'The authoring assistant is not configured.');
        }
        const value = await body<TargetedVariantAuthoringRequest>(request, options.bodyLimitBytes);
        const validation = options.schemas.validate(
          SchemaIds.targetedVariantAuthoringRequest,
          value,
        );
        if (!validation.valid) {
          json(response, 422, validation);
          return;
        }
        const context = await completedBaseContext(
          options,
          scope,
          targetedVariantSuggestionParts[0]!,
        );
        const pairFailure = targetedFailureForDocumentPair(
          context,
          value.triggerDocumentId,
          value.comparisonDocumentId,
        );
        const availableFailures = pairFailure
          ? [{ ruleId: pairFailure.ruleId, mutation: pairFailure.mutation }]
          : context.baseScenario.mistakes.map((mistake) => ({
              ruleId: mistake.targetRule,
              mutation: mistake.mutation,
            }));
        json(
          response,
          200,
          await options.authoringAssistant.suggestTargetedVariant({
            request: value,
            availableFailures,
          }),
        );
        return;
      }
      if (request.method === 'POST' && targetedVariantParts) {
        const idempotencyKey = request.headers['idempotency-key'];
        if (typeof idempotencyKey !== 'string') {
          throw new HttpError(400, 'Idempotency-Key header is required.');
        }
        const context = await completedBaseContext(options, scope, targetedVariantParts[0]!);
        const { baseRun, baseScenario } = context;
        const value = await body<unknown>(request, options.bodyLimitBytes);
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          throw new HttpError(400, 'Targeted variant request must be an object.');
        }
        const allowedKeys = new Set([
          'name',
          'explanation',
          'targetRuleIds',
          'triggerDocumentId',
          'comparisonDocumentId',
          'requestedBy',
        ]);
        if (Object.keys(value).some((key) => !allowedKeys.has(key))) {
          throw new HttpError(400, 'Targeted variant request contains unsupported fields.');
        }
        const candidate = value as {
          readonly name?: unknown;
          readonly explanation?: unknown;
          readonly targetRuleIds?: unknown;
          readonly triggerDocumentId?: unknown;
          readonly comparisonDocumentId?: unknown;
          readonly requestedBy?: unknown;
        };
        if (
          typeof candidate.name !== 'string' ||
          typeof candidate.explanation !== 'string' ||
          !Array.isArray(candidate.targetRuleIds) ||
          !candidate.targetRuleIds.every((ruleId) => typeof ruleId === 'string') ||
          (candidate.triggerDocumentId !== undefined &&
            typeof candidate.triggerDocumentId !== 'string') ||
          (candidate.comparisonDocumentId !== undefined &&
            typeof candidate.comparisonDocumentId !== 'string') ||
          typeof candidate.requestedBy !== 'string'
        ) {
          throw new HttpError(400, 'Targeted variant request fields are invalid.');
        }
        const pairFailure = targetedFailureForDocumentPair(
          context,
          candidate.triggerDocumentId as string | undefined,
          candidate.comparisonDocumentId as string | undefined,
        );
        const availableRules = new Set(
          pairFailure
            ? [pairFailure.ruleId]
            : baseScenario.mistakes.map((mistake) => mistake.targetRule),
        );
        const unavailableRules = candidate.targetRuleIds.filter(
          (ruleId) =>
            !availableRules.has(ruleId as TargetedVariantRequest['targetRuleIds'][number]),
        );
        if (unavailableRules.length) {
          throw new HttpError(
            422,
            `The selected document pair does not support: ${unavailableRules.join(', ')}.`,
          );
        }
        const requestedAt = options.now();
        const targetedVariantRequest = createTargetedVariantRequest({
          name: candidate.name,
          explanation: candidate.explanation,
          baseGenerationRunRecordId: baseRun.generationRunRecordId,
          baseRunId: context.baseRunId,
          ...(candidate.triggerDocumentId && candidate.comparisonDocumentId
            ? {
                triggerDocumentId: candidate.triggerDocumentId as string,
                comparisonDocumentId: candidate.comparisonDocumentId as string,
              }
            : {}),
          targetRuleIds: candidate.targetRuleIds as TargetedVariantRequest['targetRuleIds'],
          requestedBy: candidate.requestedBy,
          requestedAt,
        });
        const validation = options.schemas.validate(
          SchemaIds.targetedVariantRequest,
          targetedVariantRequest,
        );
        if (!validation.valid) {
          json(response, 422, validation);
          return;
        }
        const targetedScenario = deriveTargetedVariantScenario(
          baseScenario,
          targetedVariantRequest.targetRuleIds,
        );
        options.compileScenario(targetedScenario);
        let plan;
        try {
          plan = await campaignPlanning.planAndEnqueue({
            policy: policy(scope, options),
            scenarios: [targetedScenario],
            createdBy: targetedVariantRequest.requestedBy,
            createdAt: requestedAt,
            idempotencyKey,
            targetedVariantRequest,
          });
        } catch (error) {
          throw new HttpError(422, error instanceof Error ? error.message : String(error));
        }
        const item = (await options.providers.queue.list(scope, plan.campaignId))[0];
        if (!item) throw new Error('Targeted variant generation work was not created.');
        const queued = queuedGenerationRunRecord(item);
        const existing = await options.providers.runs.get(scope, queued.generationRunRecordId);
        if (!existing) await options.providers.runs.save(queued);
        json(response, 202, existing ?? queued);
        return;
      }
      const manifestParts = routeParts(
        url.pathname,
        /^\/v1\/generation-runs\/([^/]+)\/bundles\/([^/]+)\/manifest$/,
      );
      if (request.method === 'GET' && manifestParts) {
        const [generationRunRecordId, runId] = manifestParts;
        const run = await options.providers.runs.get(scope, generationRunRecordId!);
        if (!run) throw new HttpError(404, 'Generation run not found.');
        if (run.status !== 'completed') throw new HttpError(409, 'Generation bundle is not ready.');
        const locator = run.bundleLocators.find((candidate) => candidate.runId === runId);
        if (!locator) throw new HttpError(404, 'Published run bundle not found.');
        const manifest = await options.bundleReader.readManifest({ ...scope, locator });
        options.schemas.assert(SchemaIds.artifactEnvelope, manifest);
        options.schemas.assert(SchemaIds.runBundleManifest, manifest.data);
        json(response, 200, manifest);
        return;
      }
      const documentIndexParts = routeParts(
        url.pathname,
        /^\/v1\/generation-runs\/([^/]+)\/bundles\/([^/]+)\/documents$/,
      );
      if (request.method === 'GET' && documentIndexParts) {
        const [generationRunRecordId, runId] = documentIndexParts;
        const run = await options.providers.runs.get(scope, generationRunRecordId!);
        if (!run) throw new HttpError(404, 'Generation run not found.');
        if (run.status !== 'completed') throw new HttpError(409, 'Generation bundle is not ready.');
        const locator = run.bundleLocators.find((candidate) => candidate.runId === runId);
        if (!locator) throw new HttpError(404, 'Published run bundle not found.');
        const manifest = await options.bundleReader.readManifest({ ...scope, locator });
        options.schemas.assert(SchemaIds.artifactEnvelope, manifest);
        options.schemas.assert(SchemaIds.runBundleManifest, manifest.data);
        const canonicalArtifact = manifest.data.artifacts.find(
          (artifact) => artifact.artifactType === 'canonical-json',
        );
        if (!canonicalArtifact) {
          throw new Error('The completed bundle has no canonical document export.');
        }
        const canonicalRead = await options.bundleReader.readArtifact({
          ...scope,
          locator,
          artifactId: canonicalArtifact.artifactId,
        });
        const canonicalEnvelope = JSON.parse(
          Buffer.from(canonicalRead.bytes).toString('utf8'),
        ) as ArtifactEnvelope<{ readonly documents?: readonly unknown[] }>;
        options.schemas.assert(SchemaIds.artifactEnvelope, canonicalEnvelope);
        if (
          canonicalEnvelope.artifactId !== canonicalArtifact.artifactId ||
          canonicalEnvelope.artifactType !== 'canonical-json' ||
          canonicalEnvelope.contentHash !== canonicalArtifact.contentHash ||
          !Array.isArray(canonicalEnvelope.data.documents)
        ) {
          throw new Error(
            'The canonical document export does not match its bundle manifest entry.',
          );
        }
        const documents = canonicalEnvelope.data.documents.map((value) => {
          options.schemas.assert(SchemaIds.documentAst, value);
          const document = value as DocumentAst;
          const astPathSuffix =
            document.occurrenceId && document.occurrenceId !== 'default'
              ? `${document.documentType}--${document.occurrenceId}.json`
              : `${document.documentType}.json`;
          const astArtifact = manifest.data.artifacts.find(
            (artifact) =>
              artifact.artifactType === 'document-ast' &&
              artifact.relativePath.replaceAll('\\', '/').endsWith(`/ast/${astPathSuffix}`),
          );
          if (!astArtifact) {
            throw new Error(`The canonical document ${document.documentId} has no AST artifact.`);
          }
          const stem = documentArtifactStem(astArtifact);
          if (!stem) throw new Error('The document AST path has no document identity.');
          return {
            documentId: document.documentId,
            documentType: document.documentType,
            ...(document.occurrenceId ? { occurrenceId: document.occurrenceId } : {}),
            ...(document.occurrenceSequence
              ? { occurrenceSequence: document.occurrenceSequence }
              : {}),
            ...(document.eventType ? { eventType: document.eventType } : {}),
            title: document.title,
            canonicalOccurrenceAt: document.authoredAt,
            formats: documentFormats(manifest.data.artifacts, stem),
          };
        });
        const index: DocumentBrowserIndex = {
          schemaVersion: '1.0',
          runId: manifest.data.runId,
          documents: documents.sort(
            (left, right) =>
              Date.parse(left.canonicalOccurrenceAt) - Date.parse(right.canonicalOccurrenceAt) ||
              (left.occurrenceSequence ?? 0) - (right.occurrenceSequence ?? 0) ||
              left.title.localeCompare(right.title),
          ),
        };
        options.schemas.assert(SchemaIds.documentBrowserIndex, index);
        json(response, 200, index);
        return;
      }
      const documentArchiveParts = routeParts(
        url.pathname,
        /^\/v1\/generation-runs\/([^/]+)\/bundles\/([^/]+)\/documents\.zip$/,
      );
      if (request.method === 'GET' && documentArchiveParts) {
        const [generationRunRecordId, runId] = documentArchiveParts;
        const requestedArtifactType = url.searchParams.get('artifactType');
        const artifactType = requestedArtifactType
          ? previewArtifactType(requestedArtifactType)
          : undefined;
        if (!artifactType) {
          throw new HttpError(400, 'A supported document artifactType is required.');
        }
        const run = await options.providers.runs.get(scope, generationRunRecordId!);
        if (!run) throw new HttpError(404, 'Generation run not found.');
        if (run.status !== 'completed') throw new HttpError(409, 'Generation bundle is not ready.');
        const locator = run.bundleLocators.find((candidate) => candidate.runId === runId);
        if (!locator) throw new HttpError(404, 'Published run bundle not found.');
        const manifest = await options.bundleReader.readManifest({ ...scope, locator });
        options.schemas.assert(SchemaIds.artifactEnvelope, manifest);
        options.schemas.assert(SchemaIds.runBundleManifest, manifest.data);
        const selectedArtifacts = manifest.data.artifacts.filter(
          (artifact) =>
            artifact.artifactType === artifactType && documentArtifactStem(artifact) !== null,
        );
        if (!selectedArtifacts.length) {
          throw new HttpError(404, `This bundle has no documents in ${artifactType} format.`);
        }
        const archiveEntries = await Promise.all(
          selectedArtifacts.map(async (artifact) => {
            const read = await options.bundleReader.readArtifact({
              ...scope,
              locator,
              artifactId: artifact.artifactId,
            });
            if (
              read.artifactId !== artifact.artifactId ||
              read.relativePath !== artifact.relativePath ||
              read.contentHash !== artifact.contentHash
            ) {
              throw new Error(
                `Document artifact ${artifact.artifactId} does not match its bundle manifest.`,
              );
            }
            return { name: artifact.relativePath, bytes: read.bytes };
          }),
        );
        bytes(
          response,
          createZipArchive(archiveEntries),
          'application/zip',
          `synthetic-${runId}-${artifactType}.zip`,
          'attachment',
        );
        return;
      }
      const revealDocumentsParts = routeParts(
        url.pathname,
        /^\/v1\/generation-runs\/([^/]+)\/bundles\/([^/]+)\/reveal-documents$/,
      );
      if (request.method === 'POST' && revealDocumentsParts) {
        const localScope = localStudioSession?.authenticate(request);
        if (
          !localScope ||
          localScope.tenantId !== scope.tenantId ||
          localScope.workspaceId !== scope.workspaceId
        ) {
          throw new HttpError(
            403,
            'Opening a local document folder requires the loopback Studio session.',
          );
        }
        if (!options.bundleFolderOpener) {
          throw new HttpError(
            409,
            'This publication provider does not expose a local document folder.',
          );
        }
        const [generationRunRecordId, runId] = revealDocumentsParts;
        const run = await options.providers.runs.get(scope, generationRunRecordId!);
        if (!run) throw new HttpError(404, 'Generation run not found.');
        if (run.status !== 'completed') throw new HttpError(409, 'Generation bundle is not ready.');
        const locator = run.bundleLocators.find((candidate) => candidate.runId === runId);
        if (!locator) throw new HttpError(404, 'Published run bundle not found.');
        await options.bundleFolderOpener.open({ ...scope, locator });
        noContent(response);
        return;
      }
      const artifactParts = routeParts(
        url.pathname,
        /^\/v1\/generation-runs\/([^/]+)\/bundles\/([^/]+)\/artifacts\/([^/]+)$/,
      );
      if (request.method === 'GET' && artifactParts) {
        const [generationRunRecordId, runId, artifactId] = artifactParts;
        const run = await options.providers.runs.get(scope, generationRunRecordId!);
        if (!run) throw new HttpError(404, 'Generation run not found.');
        if (run.status !== 'completed') throw new HttpError(409, 'Generation bundle is not ready.');
        const locator = run.bundleLocators.find((candidate) => candidate.runId === runId);
        if (!locator) throw new HttpError(404, 'Published run bundle not found.');
        const artifact = await options.bundleReader.readArtifact({
          ...scope,
          locator,
          artifactId: artifactId!,
        });
        const fileName =
          artifact.relativePath
            .split('/')
            .at(-1)
            ?.replace(/[^A-Za-z0-9._-]/g, '_') ?? 'synthetic-artifact';
        bytes(response, artifact.bytes, artifact.contentType, fileName);
        return;
      }
      const campaignId = routeId(url.pathname, '/v1/campaigns/');
      if (request.method === 'GET' && campaignId) {
        const campaign = await options.providers.campaigns.get(scope, campaignId);
        if (!campaign) throw new HttpError(404, 'Campaign not found.');
        json(response, 200, campaign);
        return;
      }
      const campaignWorkId = routeId(url.pathname, '/v1/campaigns/', '/work-items');
      if (request.method === 'GET' && campaignWorkId) {
        const campaign = await options.providers.campaigns.get(scope, campaignWorkId);
        if (!campaign) throw new HttpError(404, 'Campaign not found.');
        json(response, 200, await options.providers.queue.list(scope, campaignWorkId));
        return;
      }
      const campaignRunsId = routeId(url.pathname, '/v1/campaigns/', '/generation-runs');
      if (request.method === 'GET' && campaignRunsId) {
        const campaign = await options.providers.campaigns.get(scope, campaignRunsId);
        if (!campaign) throw new HttpError(404, 'Campaign not found.');
        json(response, 200, await options.providers.runs.listForCampaign(scope, campaignRunsId));
        return;
      }
      const bundleRunId = routeId(url.pathname, '/v1/generation-runs/', '/bundle');
      if (request.method === 'GET' && bundleRunId) {
        const run = await options.providers.runs.get(scope, bundleRunId);
        if (!run) throw new HttpError(404, 'Generation run not found.');
        if (run.status !== 'completed') throw new HttpError(409, 'Generation bundle is not ready.');
        json(response, 200, { runId: run.generationRunRecordId, bundles: run.bundleLocators });
        return;
      }
      const resumeRunId = routeId(url.pathname, '/v1/generation-runs/', '/resume');
      if (request.method === 'POST' && resumeRunId) {
        const run = await options.providers.runs.get(scope, resumeRunId);
        if (!run) throw new HttpError(404, 'Generation run not found.');
        const resumed = await options.providers.queue.resume(scope, run.workItemId, options.now());
        const updated = {
          ...queuedGenerationRunRecord(resumed),
          generationRunRecordId: generationRunRecordId(resumed.workItemId),
        };
        options.schemas.assert(SchemaIds.generationRunRecord, updated);
        await options.providers.runs.save(updated);
        json(response, 202, updated);
        return;
      }
      const generationRunId = routeId(url.pathname, '/v1/generation-runs/');
      if (request.method === 'GET' && generationRunId) {
        const run = await options.providers.runs.get(scope, generationRunId);
        if (!run) throw new HttpError(404, 'Generation run not found.');
        json(response, 200, run);
        return;
      }
      if (request.method === 'POST' && url.pathname === '/v1/reviews') {
        const value = await body<{
          readonly targetType: HumanReviewTargetType;
          readonly targetId: string;
          readonly targetContentHash: string;
          readonly submittedBy: string;
        }>(request, options.bodyLimitBytes);
        const record = await humanReviews.submit({
          scope,
          ...value,
          submittedAt: options.now(),
        });
        json(response, 201, record);
        return;
      }
      if (
        request.method === 'GET' &&
        ['/v1/patient-profiles', '/v1/clinical-archetype-drafts'].includes(url.pathname)
      ) {
        json(response, 200, await patientProfiles(scope));
        return;
      }
      if (request.method === 'POST' && url.pathname === '/v1/patient-profiles') {
        if (!options.authoringAssistant) {
          throw new HttpError(503, 'The patient-profile assistant is not configured.');
        }
        const value = await body<PatientProfileAuthoringRequest>(request, options.bodyLimitBytes);
        const validation = options.schemas.validate(
          SchemaIds.patientProfileAuthoringRequest,
          value,
        );
        if (!validation.valid) {
          json(response, 422, validation);
          return;
        }
        const suggestion = await options.authoringAssistant.draftPatientProfile(
          value,
          options.scenarioTemplates,
          await patientProfiles(scope),
        );
        let record: PatientProfileRecord;
        try {
          record = await patientProfileService.create({
            scope,
            authoringRequest: value,
            suggestion,
            createdBy: 'syn-user-generation-studio',
            createdAt: options.now(),
          });
        } catch (error) {
          if (!(error instanceof DuplicateClinicalArchetypeError)) throw error;
          throw new HttpError(409, error.message);
        }
        json(response, 201, record);
        return;
      }
      const profileScenarioId =
        routeId(url.pathname, '/v1/patient-profiles/', '/scenario-suggestion') ??
        routeId(url.pathname, '/v1/clinical-archetype-drafts/', '/scenario-suggestion');
      if (request.method === 'POST' && profileScenarioId) {
        if (!options.authoringAssistant) {
          throw new HttpError(503, 'The authoring assistant is not configured.');
        }
        const value = await body<ProfileScenarioAuthoringRequest>(request, options.bodyLimitBytes);
        const validation = options.schemas.validate(
          SchemaIds.profileScenarioAuthoringRequest,
          value,
        );
        if (!validation.valid) {
          json(response, 422, validation);
          return;
        }
        const profile = await patientProfile(scope, profileScenarioId);
        if (!profile) throw new HttpError(404, 'Patient profile not found.');
        try {
          json(
            response,
            200,
            await options.authoringAssistant.draftScenarioFromProfile(value, profile),
          );
        } catch (error) {
          if (!(error instanceof ProfileScenarioAuthoringError)) throw error;
          throw new HttpError(422, error.message);
        }
        return;
      }
      const patientProfileId =
        routeId(url.pathname, '/v1/patient-profiles/') ??
        routeId(url.pathname, '/v1/clinical-archetype-drafts/');
      if (request.method === 'GET' && patientProfileId) {
        const record = await patientProfile(scope, patientProfileId);
        if (!record) throw new HttpError(404, 'Patient profile not found.');
        json(response, 200, record);
        return;
      }
      const reviewDecisionId = routeId(url.pathname, '/v1/reviews/', '/decisions');
      if (request.method === 'POST' && reviewDecisionId) {
        const value = await body<{
          readonly role: HumanReviewRole;
          readonly reviewerId: string;
          readonly disposition: 'approved' | 'rejected';
          readonly comment: string;
        }>(request, options.bodyLimitBytes);
        const record = await humanReviews.decide({
          scope,
          reviewId: reviewDecisionId,
          ...value,
          decidedAt: options.now(),
        });
        json(response, 200, record);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/v1/reviews') {
        json(response, 200, await options.providers.reviews.list(scope));
        return;
      }
      if (request.method === 'POST' && url.pathname === '/v1/retention/evaluate') {
        const value = await body<{
          readonly artifacts: readonly RetentionArtifactDescriptor[];
          readonly legalHold?: boolean;
        }>(request, options.bodyLimitBytes);
        const evaluation = await retention.evaluate({
          policy: { ...policy(scope, options), legalHold: value.legalHold ?? false },
          artifacts: value.artifacts,
          evaluatedAt: options.now(),
        });
        json(response, 200, evaluation);
        return;
      }
      if (request.method === 'GET' && url.pathname === '/v1/retention/evaluations') {
        json(response, 200, await options.providers.retention.list(scope));
        return;
      }
      throw new HttpError(404, 'Route not found.');
    } catch (error) {
      const statusCode =
        error instanceof HttpError
          ? error.statusCode
          : error instanceof Error && error.message.toLowerCase().includes('idempotency conflict')
            ? 409
            : error instanceof Error && error.message.includes('was not found')
              ? 404
              : 400;
      json(response, statusCode, {
        error: error instanceof Error ? error.message : 'Request failed.',
        dataClassification: 'operational-metadata',
      });
    }
  });
}
