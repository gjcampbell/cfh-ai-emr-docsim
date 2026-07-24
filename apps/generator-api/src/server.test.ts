import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RecordedLanguageModelProvider } from '@synthetic-emr/ai-recorded';
import type {
  ArtifactEnvelope,
  CampaignPlan,
  ClinicalArchetypeDraftRecord,
  DocumentAst,
  DocumentBrowserIndex,
  GenerationRunRecord,
  HumanReviewRecord,
  PatientProfileAuthoringSuggestion,
  PatientProfileRecord,
  RunBundleManifest,
  ScenarioSpecification,
} from '@synthetic-emr/contracts';
import { buildCoverageReport } from '@synthetic-emr/evaluation';
import {
  AuthoringAssistantService,
  GenerationWorkCoordinator,
} from '@synthetic-emr/productization';
import {
  type LanguageModelRequest,
  type LanguageModelResponse,
  RunBundleFolderOpener,
  RunBundleReader,
  type RunBundleReadRequest,
} from '@synthetic-emr/provider-contracts';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';
import { ScenarioCompiler } from '@synthetic-emr/scenarios';
import {
  createMemoryServiceProviders,
  type MemoryServiceProviders,
} from '@synthetic-emr/service-state-memory';

import { createGeneratorApiServer } from './server.js';
import { createLocalStudioSession } from './studio-session.js';

const repositoryRoot = path.resolve(import.meta.dirname, '../../..');
const token = 'local-test-bearer-token';
const tenantId = 'syn-tenant-api-test';
const workspaceId = 'syn-workspace-primary';

class RecordedBundleReader extends RunBundleReader {
  manifest: ArtifactEnvelope<RunBundleManifest> | null = null;
  artifact: {
    readonly artifactId: string;
    readonly relativePath: string;
    readonly contentHash: string;
    readonly contentType: string;
    readonly bytes: Uint8Array;
  } | null = null;
  readonly artifacts = new Map<
    string,
    {
      readonly artifactId: string;
      readonly relativePath: string;
      readonly contentHash: string;
      readonly contentType: string;
      readonly bytes: Uint8Array;
    }
  >();

  override async readManifest(): Promise<ArtifactEnvelope<RunBundleManifest>> {
    if (!this.manifest) throw new Error('No bundle fixture was configured for this API test.');
    return this.manifest;
  }

  override async readArtifact(
    request: RunBundleReadRequest & { readonly artifactId: string },
  ): Promise<NonNullable<RecordedBundleReader['artifact']>> {
    const recorded = this.artifacts.get(request.artifactId);
    if (recorded) return recorded;
    if (!this.artifact) throw new Error('No artifact fixture was configured for this API test.');
    return this.artifact;
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    return { healthy: true, detail: 'Test bundle reader is available.' };
  }
}

class RecordedBundleFolderOpener extends RunBundleFolderOpener {
  readonly requests: RunBundleReadRequest[] = [];

  override async open(request: RunBundleReadRequest): Promise<void> {
    this.requests.push(request);
  }
}

class AuthoringTestLanguageModelProvider extends RecordedLanguageModelProvider {
  omitProfileScenarioMistakes = false;
  changeProfileScenarioVendor = false;
  omitRequiredHomeHealthDocument = false;
  verbosePatientProfile = false;

  override async generateStructured<T>(
    request: LanguageModelRequest,
  ): Promise<LanguageModelResponse<T>> {
    const response = await super.generateStructured<T>(request);
    const input = request.structuredInput as { readonly patientProfile?: unknown };
    const value = response.value as { readonly scenarioJson?: string };
    if (request.taskType === 'patient-profile-authoring' && this.omitRequiredHomeHealthDocument) {
      const suggestion = response.value as PatientProfileAuthoringSuggestion;
      return {
        ...response,
        value: {
          ...suggestion,
          clinicalDefinition: {
            ...suggestion.clinicalDefinition,
            documentTypes: suggestion.clinicalDefinition.documentTypes.filter(
              (documentType) => documentType !== 'oasis-e2-assessment',
            ),
          },
        } as T,
      };
    }
    if (request.taskType === 'patient-profile-authoring' && this.verbosePatientProfile) {
      const suggestion = response.value as PatientProfileAuthoringSuggestion;
      const definition = suggestion.clinicalDefinition;
      return {
        ...response,
        value: {
          ...suggestion,
          description: `${suggestion.description} ${'detail '.repeat(200)}`,
          clinicalDefinition: {
            ...definition,
            orders: [
              ...definition.orders,
              ...Array.from({ length: 9 }, (_, index) => ({
                name: `Additional order ${index + 1}`,
                instructions: `Perform controlled synthetic care step ${index + 1}. ${'detail '.repeat(50)}`,
                indication: 'Additional coordinated home-health need',
              })),
            ],
            assessmentFindings: definition.assessmentFindings.map((finding, index) =>
              index === 0 ? { ...finding, key: 'Systolic_Blood_Pressure' } : finding,
            ),
          },
          originality: {
            ...suggestion.originality,
            differentiationSummary: 'Distinct clinical pathway. '.repeat(30),
            materialDifferences: suggestion.originality.materialDifferences.map(
              (difference) => `${difference} ${'detail '.repeat(40)}`,
            ),
          },
        } as T,
      };
    }
    if (
      (this.omitProfileScenarioMistakes || this.changeProfileScenarioVendor) &&
      input.patientProfile &&
      typeof value.scenarioJson === 'string'
    ) {
      const scenarioJson = JSON.parse(value.scenarioJson) as ScenarioSpecification;
      const changedScenario = {
        ...scenarioJson,
        ...(this.omitProfileScenarioMistakes ? { mistakes: [] } : {}),
        ...(this.changeProfileScenarioVendor
          ? {
              documents: {
                ...scenarioJson.documents,
                vendorProfile: 'wellsky-inspired-public-v1' as const,
              },
            }
          : {}),
      };
      return {
        ...response,
        value: {
          scenarioJson: JSON.stringify(changedScenario),
        } as T,
      };
    }
    return response;
  }
}

describe('generator service API', () => {
  let providers: MemoryServiceProviders;
  let server: ReturnType<typeof createGeneratorApiServer>;
  let baseUrl: string;
  let bundleFolderOpener: RecordedBundleFolderOpener;
  let bundleReader: RecordedBundleReader;
  let scenario: ScenarioSpecification;
  let scenarioTemplates: ScenarioSpecification[];
  let schemas: SchemaRegistry;
  let authoringModel: AuthoringTestLanguageModelProvider;

  beforeEach(async () => {
    schemas = await SchemaRegistry.load(repositoryRoot);
    scenario = parseYaml(
      await readFile(path.join(repositoryRoot, 'fixtures/cases/hh-heart-failure.yaml'), 'utf8'),
    ) as ScenarioSpecification;
    scenarioTemplates = (await Promise.all(
      [
        'hh-heart-failure.yaml',
        'hh-heart-failure-longitudinal.yaml',
        'hh-mvc-polytrauma-continuum.yaml',
        'hh-post-stroke-longitudinal.yaml',
        'hospice-dementia-longitudinal.yaml',
        'hospice-lung-cancer-longitudinal.yaml',
      ].map(async (fileName) =>
        parseYaml(await readFile(path.join(repositoryRoot, 'fixtures/cases', fileName), 'utf8')),
      ),
    )) as ScenarioSpecification[];
    providers = createMemoryServiceProviders();
    const compiler = new ScenarioCompiler(schemas);
    bundleReader = new RecordedBundleReader();
    bundleFolderOpener = new RecordedBundleFolderOpener();
    authoringModel = new AuthoringTestLanguageModelProvider();
    const authoringAssistant = new AuthoringAssistantService(
      authoringModel,
      {
        id: 'patient-profile-authoring',
        version: '1.0.0',
        content: 'Controlled patient profile prompt.',
      },
      { id: 'scenario-authoring', version: '1.0.0', content: 'Controlled scenario prompt.' },
      {
        id: 'profile-scenario-authoring',
        version: '1.0.0',
        content: 'Controlled profile scenario prompt.',
      },
      {
        id: 'targeted-variant-authoring',
        version: '1.0.0',
        content: 'Controlled targeted variant prompt.',
      },
      schemas,
      (value) => {
        compiler.compile(value);
      },
      1_000,
    );
    server = createGeneratorApiServer({
      token,
      bodyLimitBytes: 1_048_576,
      providers,
      bundleFolderOpener,
      bundleReader,
      schemas,
      coverage: buildCoverageReport([scenario]),
      scenarioTemplates,
      authoringAssistant,
      compileScenario: (value) => {
        compiler.compile(value);
      },
      localStudioSession: createLocalStudioSession({
        scope: { tenantId, workspaceId },
        sessionToken: 'synthetic-studio-session-server-test-token',
      }),
      now: () => '2026-07-16T12:00:00.000Z',
      tenancy: {
        maximumScenariosPerCampaign: 100,
        maximumConcurrentJobs: 2,
        maximumAttempts: 3,
        artifactRetentionDays: 90,
      },
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  function headers(workspace = workspaceId): Record<string, string> {
    return {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'x-synthetic-tenant-id': tenantId,
      'x-synthetic-workspace-id': workspace,
    };
  }

  it('opens Generation Studio with an automatic fixed-scope local session', async () => {
    const studio = await fetch(`${baseUrl}/generation-studio`);
    const cookieHeader = studio.headers.get('set-cookie');
    const studioHtml = await studio.text();
    expect(cookieHeader).toContain('HttpOnly');
    expect(cookieHeader).toContain('SameSite=Strict');
    expect(cookieHeader).toContain('Path=/v1');
    expect(studioHtml).toContain('Connected automatically');
    expect(studioHtml).toContain('"canOpenBundleFolders":true');
    expect(studioHtml).toContain('/assets/studio/app.js');
    expect(studioHtml).toContain('/assets/studio/style.css');
    expect(studioHtml).not.toContain('Local bearer token');
    expect(studioHtml).not.toContain('sessionStorage');
    const [studioApp, studioStyles] = await Promise.all([
      fetch(`${baseUrl}/assets/studio/app.js`),
      fetch(`${baseUrl}/assets/studio/style.css`),
    ]);
    expect(studioApp.status).toBe(200);
    expect(studioApp.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect((await studioApp.text()).length).toBeGreaterThan(100_000);
    expect(studioStyles.status).toBe(200);
    expect(studioStyles.headers.get('content-type')).toBe('text/css; charset=utf-8');
    expect(await studioStyles.text()).toContain('.bundle-summary');
    if (!cookieHeader) throw new Error('Expected the local Studio session cookie.');
    const cookie = cookieHeader.split(';', 1)[0]!;
    const studioHeaders = {
      cookie,
      origin: baseUrl,
      'x-synthetic-studio-request': '1',
    };
    const seededCampaignResponse = await submitCampaign(
      scenario,
      'automatic-session-scope-campaign',
    );
    expect(seededCampaignResponse.status).toBe(202);
    const seededCampaign = (await seededCampaignResponse.json()) as CampaignPlan;

    const automatic = await fetch(`${baseUrl}/v1/campaigns`, {
      headers: {
        ...studioHeaders,
        'x-synthetic-tenant-id': 'syn-tenant-ignored',
        'x-synthetic-workspace-id': 'syn-workspace-ignored',
      },
    });
    expect(automatic.status).toBe(200);
    expect(await automatic.json()).toEqual([seededCampaign]);

    const unmarked = await fetch(`${baseUrl}/v1/campaigns`, { headers: { cookie } });
    expect(unmarked.status).toBe(401);
    const wrongOrigin = await fetch(`${baseUrl}/v1/campaigns`, {
      headers: {
        cookie,
        origin: 'http://127.0.0.1:4311',
        'x-synthetic-studio-request': '1',
      },
    });
    expect(wrongOrigin.status).toBe(401);
    const invalidExplicitBearer = await fetch(`${baseUrl}/v1/campaigns`, {
      headers: {
        ...studioHeaders,
        authorization: 'Bearer synthetic-invalid-explicit-token',
      },
    });
    expect(invalidExplicitBearer.status).toBe(401);
  });

  it('does not issue or accept the local Studio session when external authentication is configured', async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    const compiler = new ScenarioCompiler(schemas);
    const externalTenantId = 'syn-tenant-hosted-test';
    const externalWorkspaceId = 'syn-workspace-hosted-test';
    const localSessionToken = 'synthetic-local-session-disabled-in-hosted-mode';
    server = createGeneratorApiServer({
      authenticate: async (request) =>
        request.headers.authorization === 'Bearer synthetic-oidc-test-token'
          ? { tenantId: externalTenantId, workspaceId: externalWorkspaceId }
          : null,
      localStudioSession: createLocalStudioSession({
        scope: { tenantId, workspaceId },
        sessionToken: localSessionToken,
      }),
      bodyLimitBytes: 1_048_576,
      providers,
      bundleReader,
      schemas,
      coverage: buildCoverageReport([scenario]),
      scenarioTemplates: [scenario],
      compileScenario: (value) => {
        compiler.compile(value);
      },
      now: () => '2026-07-16T12:00:00.000Z',
      tenancy: {
        maximumScenariosPerCampaign: 100,
        maximumConcurrentJobs: 2,
        maximumAttempts: 3,
        artifactRetentionDays: 90,
      },
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;

    const studio = await fetch(`${baseUrl}/generation-studio`);
    expect(studio.headers.get('set-cookie')).toBeNull();
    expect(await studio.text()).not.toContain('Connected automatically');

    const rejectedLocalCookie = await fetch(`${baseUrl}/v1/campaigns`, {
      headers: {
        cookie: `synthetic_emr_studio_session=${localSessionToken}`,
        origin: baseUrl,
        'x-synthetic-studio-request': '1',
      },
    });
    expect(rejectedLocalCookie.status).toBe(401);

    const externallyAuthenticated = await fetch(`${baseUrl}/v1/campaigns`, {
      headers: {
        authorization: 'Bearer synthetic-oidc-test-token',
        'x-synthetic-tenant-id': tenantId,
        'x-synthetic-workspace-id': workspaceId,
      },
    });
    expect(externallyAuthenticated.status).toBe(200);
    expect(await externallyAuthenticated.json()).toEqual([]);

    const submitted = await fetch(`${baseUrl}/v1/generation-runs`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer synthetic-oidc-test-token',
        'content-type': 'application/json',
        'idempotency-key': 'hosted-scope-request-0001',
        'x-synthetic-tenant-id': tenantId,
        'x-synthetic-workspace-id': workspaceId,
      },
      body: JSON.stringify({ scenario, createdBy: 'syn-user-hosted-test' }),
    });
    expect(submitted.status).toBe(202);
    expect(
      await providers.runs.list({
        tenantId: externalTenantId,
        workspaceId: externalWorkspaceId,
      }),
    ).toHaveLength(1);
    expect(await providers.runs.list({ tenantId, workspaceId })).toEqual([]);
  });

  async function submitCampaign(
    submittedScenario: ScenarioSpecification = scenario,
    idempotencyKey = 'campaign-request-0001',
  ): Promise<Response> {
    return fetch(`${baseUrl}/v1/campaigns`, {
      method: 'POST',
      headers: { ...headers(), 'idempotency-key': idempotencyKey },
      body: JSON.stringify({ scenarios: [submittedScenario], createdBy: 'syn-user-planner' }),
    });
  }

  it('enforces authentication, idempotency, workspace isolation, and leased recovery', async () => {
    await expect(fetch(`${baseUrl}/health`).then((response) => response.status)).resolves.toBe(200);
    const monacoLoader = await fetch(`${baseUrl}/assets/monaco/vs/loader.js`);
    expect(monacoLoader.status).toBe(200);
    expect(monacoLoader.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(await monacoLoader.text()).toContain('define.amd');
    await expect(fetch(`${baseUrl}/v1/coverage`).then((response) => response.status)).resolves.toBe(
      401,
    );

    const cleanScenario = { ...scenario, mistakes: [] };
    const firstResponse = await submitCampaign(cleanScenario);
    expect(firstResponse.status).toBe(202);
    const first = (await firstResponse.json()) as CampaignPlan;
    schemas.assert(SchemaIds.campaignPlan, first);

    const repeatedResponse = await submitCampaign(cleanScenario);
    expect(repeatedResponse.status).toBe(202);
    const repeated = (await repeatedResponse.json()) as CampaignPlan;
    expect(repeated).toEqual(first);
    const campaigns = await fetch(`${baseUrl}/v1/campaigns`, { headers: headers() });
    expect((await campaigns.json()) as CampaignPlan[]).toEqual([first]);

    const conflictResponse = await submitCampaign({ ...scenario, seed: scenario.seed + 1 });
    expect(conflictResponse.status).toBe(409);

    const isolated = await fetch(`${baseUrl}/v1/campaigns/${first.campaignId}`, {
      headers: headers('syn-workspace-other'),
    });
    expect(isolated.status).toBe(404);

    const coordinator = new GenerationWorkCoordinator(
      providers.queue,
      providers.runs,
      providers.telemetry,
      schemas,
    );
    const scope = { tenantId, workspaceId };
    const initial = await coordinator.claim({
      scope,
      workerId: 'syn-worker-primary',
      now: '2026-07-16T12:00:00.000Z',
      leaseSeconds: 10,
    });
    expect(initial?.item.attempt).toBe(1);
    const recovered = await coordinator.claim({
      scope,
      workerId: 'syn-worker-recovery',
      now: '2026-07-16T12:00:11.000Z',
      leaseSeconds: 10,
    });
    expect(recovered?.item.attempt).toBe(2);
    if (!recovered) throw new Error('Expected an expired lease to be recovered.');
    const completed = await coordinator.complete({
      claimed: recovered,
      workerId: 'syn-worker-recovery',
      now: '2026-07-16T12:00:12.000Z',
      bundleLocators: [
        {
          runId: 'syn-run-service-test',
          artifactUri: 'file://bundle/syn-run-service-test',
          objectKey: `${tenantId}/${workspaceId}/syn-run-service-test`,
          totalBytes: 1024,
          manifestContentHash: 'b'.repeat(64),
          publishedAt: '2026-07-16T12:00:12.000Z',
          synthetic: true,
          dataClassification: 'synthetic',
        },
      ],
    });
    expect(completed.status).toBe('completed');
    const previewArtifactTypes = [
      'pdf',
      'document-ast',
      'vendor-document-presentation',
      'fhir-r4-document-bundle',
      'ccda-document-export',
      'ccda-xml',
    ] as const;
    const previewArtifactPaths = [
      'documents/pdf/rn-visit-note--rn-visit-01.pdf',
      'documents/ast/rn-visit-note--rn-visit-01.json',
      'documents/presentation/rn-visit-note--rn-visit-01.json',
      'exports/fhir-r4/rn-visit-note--rn-visit-01.json',
      'exports/ccda/rn-visit-note--rn-visit-01.json',
      'exports/ccda/rn-visit-note--rn-visit-01.xml',
    ] as const;
    const previewArtifacts: Array<RunBundleManifest['artifacts'][number]> = Array.from(
      { length: 10 },
      (_, index) => ({
        artifactId: `syn-artifact-api-preview-${index + 1}`,
        artifactType: previewArtifactTypes[index] ?? 'canonical-json',
        relativePath: previewArtifactPaths[index] ?? `canonical/artifact-${index + 1}.json`,
        contentHash: String((index % 9) + 1).repeat(64),
      }),
    );
    const medicationAstArtifact = {
      artifactId: 'syn-artifact-api-medication-profile-ast',
      artifactType: 'document-ast',
      relativePath: 'documents/ast/medication-profile--medication-profile-01.json',
      contentHash: 'd'.repeat(64),
    };
    previewArtifacts.push(medicationAstArtifact);
    const manifestData = {
      runId: 'syn-run-service-test',
      scenarioId: scenario.scenarioId,
      variant: 'base',
      generatedAt: '2026-07-16T12:00:12.000Z',
      synthetic: true,
      watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
      semanticHash: 'a'.repeat(64),
      artifacts: previewArtifacts,
      stages: [
        {
          stageId: 'syn-stage-api-preview',
          stageType: 'run-bundle-export',
          implementationVersion: '0.8.1',
          inputArtifacts: [],
          outputArtifacts: [
            {
              artifactId: previewArtifacts[0]!.artifactId,
              contentHash: previewArtifacts[0]!.contentHash,
            },
          ],
          configurationHash: 'c'.repeat(64),
          providerIdentity: null,
          promptTemplateVersion: null,
          startedAt: '2026-07-16T12:00:11.000Z',
          completedAt: '2026-07-16T12:00:12.000Z',
          attempts: 1,
          cacheDisposition: 'not-applicable',
          status: 'completed',
          error: null,
        },
      ],
      validation: {
        schemaValid: true,
        referentialValid: true,
        temporalValid: true,
        mutationPrecisionValid: true,
        renderValid: true,
      },
    } satisfies RunBundleManifest;
    bundleReader.manifest = {
      schemaVersion: '1.0',
      artifactId: 'syn-artifact-api-preview-manifest',
      artifactType: 'run-bundle-manifest',
      createdAt: manifestData.generatedAt,
      contentHash: 'b'.repeat(64),
      producer: 'synthetic-emr-factory',
      producerVersion: '0.8.1',
      sourceArtifactIds: [],
      configurationHash: 'c'.repeat(64),
      scenarioId: scenario.scenarioId,
      generationSeed: scenario.seed,
      catalogReleaseIds: ['catalog-post-acute-1.0.0'],
      dataClassification: 'synthetic',
      data: manifestData,
    };
    bundleReader.artifact = {
      ...previewArtifacts[0]!,
      contentType: 'application/pdf',
      bytes: Buffer.from('%PDF-1.7\nSYNTHETIC - NOT FOR CLINICAL USE\n%%EOF'),
    };
    const documentData = {
      schemaVersion: '1.0',
      documentId: 'syn-document-api-preview',
      documentType: 'rn-visit-note',
      occurrenceId: 'rn-visit-01',
      occurrenceSequence: 1,
      eventType: 'routine-visit',
      title: 'RN Visit Note',
      status: 'final',
      patientId: 'syn-patient-api-preview',
      episodeId: 'syn-episode-api-preview',
      encounterId: 'syn-encounter-api-preview',
      authorId: 'syn-actor-api-preview',
      authoredAt: '2026-07-10T10:00:00-05:00',
      signedAt: '2026-07-10T10:05:00-05:00',
      synthetic: true,
      watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
      sourceFactIds: [],
      sections: [
        {
          sectionId: 'visit-summary',
          heading: 'Visit summary',
          blocks: [
            {
              type: 'narrative',
              text: 'Controlled synthetic visit summary.',
              evidenceAnchorId: 'anchor-api-preview',
              sourceFactIds: [],
            },
          ],
        },
      ],
      addenda: [],
    } satisfies DocumentAst;
    const medicationDocumentData = {
      ...documentData,
      documentId: 'syn-document-api-medication-profile',
      documentType: 'medication-profile',
      occurrenceId: 'medication-profile-01',
      eventType: 'profile-update',
      title: 'Medication Profile',
      authoredAt: '2026-07-10T10:10:00-05:00',
      signedAt: '2026-07-10T10:15:00-05:00',
    } satisfies DocumentAst;
    const documentEnvelope = {
      schemaVersion: '1.0',
      artifactId: previewArtifacts[1]!.artifactId,
      artifactType: 'document-ast',
      createdAt: manifestData.generatedAt,
      contentHash: previewArtifacts[1]!.contentHash,
      producer: 'synthetic-emr-factory',
      producerVersion: '0.8.1',
      sourceArtifactIds: [],
      configurationHash: 'c'.repeat(64),
      scenarioId: scenario.scenarioId,
      generationSeed: scenario.seed,
      catalogReleaseIds: ['catalog-post-acute-1.0.0'],
      dataClassification: 'synthetic',
      data: documentData,
    } satisfies ArtifactEnvelope<DocumentAst>;
    bundleReader.artifacts.set(previewArtifacts[1]!.artifactId, {
      ...previewArtifacts[1]!,
      contentType: 'application/json; charset=utf-8',
      bytes: Buffer.from(JSON.stringify(documentEnvelope)),
    });
    const canonicalArtifact = previewArtifacts.find(
      (artifact) => artifact.artifactType === 'canonical-json',
    )!;
    const canonicalEnvelope = {
      ...documentEnvelope,
      artifactId: canonicalArtifact.artifactId,
      artifactType: 'canonical-json',
      contentHash: canonicalArtifact.contentHash,
      data: {
        caseLedger: {},
        documents: [documentData, medicationDocumentData],
        expectedQa: {},
        variantRecord: {},
      },
    };
    bundleReader.artifacts.set(canonicalArtifact.artifactId, {
      ...canonicalArtifact,
      contentType: 'application/json; charset=utf-8',
      bytes: Buffer.from(JSON.stringify(canonicalEnvelope)),
    });
    const browseResponse = await fetch(`${baseUrl}/v1/generation-runs`, {
      headers: headers(),
    });
    const browsableRuns = (await browseResponse.json()) as {
      readonly publishedBundles: readonly Record<string, unknown>[];
    }[];
    expect(browsableRuns[0]?.publishedBundles[0]).toMatchObject({
      runId: 'syn-run-service-test',
      manifestContentHash: 'b'.repeat(64),
    });
    expect(browsableRuns[0]?.publishedBundles[0]).not.toHaveProperty('artifactUri');
    expect(browsableRuns[0]?.publishedBundles[0]).not.toHaveProperty('objectKey');
    const runStatus = await fetch(
      `${baseUrl}/v1/generation-runs/${completed.generationRunRecordId}`,
      { headers: headers() },
    );
    expect((await runStatus.json()) as GenerationRunRecord).toEqual(completed);
    const manifest = await fetch(
      `${baseUrl}/v1/generation-runs/${completed.generationRunRecordId}/bundles/syn-run-service-test/manifest`,
      { headers: headers() },
    );
    expect(manifest.status).toBe(200);
    expect((await manifest.json()) as ArtifactEnvelope<RunBundleManifest>).toEqual(
      bundleReader.manifest,
    );
    const documentIndexResponse = await fetch(
      `${baseUrl}/v1/generation-runs/${completed.generationRunRecordId}/bundles/syn-run-service-test/documents`,
      { headers: headers() },
    );
    expect(documentIndexResponse.status).toBe(200);
    expect((await documentIndexResponse.json()) as DocumentBrowserIndex).toEqual({
      schemaVersion: '1.0',
      runId: 'syn-run-service-test',
      documents: [
        {
          documentId: documentData.documentId,
          documentType: documentData.documentType,
          occurrenceId: documentData.occurrenceId,
          occurrenceSequence: documentData.occurrenceSequence,
          eventType: documentData.eventType,
          title: documentData.title,
          canonicalOccurrenceAt: documentData.authoredAt,
          formats: [
            expect.objectContaining({ artifactType: 'pdf' }),
            expect.objectContaining({ artifactType: 'document-ast' }),
            expect.objectContaining({ artifactType: 'vendor-document-presentation' }),
            expect.objectContaining({ artifactType: 'fhir-r4-document-bundle' }),
            expect.objectContaining({ artifactType: 'ccda-xml' }),
            expect.objectContaining({ artifactType: 'ccda-document-export' }),
          ],
        },
        {
          documentId: medicationDocumentData.documentId,
          documentType: medicationDocumentData.documentType,
          occurrenceId: medicationDocumentData.occurrenceId,
          occurrenceSequence: medicationDocumentData.occurrenceSequence,
          eventType: medicationDocumentData.eventType,
          title: medicationDocumentData.title,
          canonicalOccurrenceAt: medicationDocumentData.authoredAt,
          formats: [expect.objectContaining({ artifactType: 'document-ast' })],
        },
      ],
    });
    const preview = await fetch(
      `${baseUrl}/v1/generation-runs/${completed.generationRunRecordId}/bundles/syn-run-service-test/artifacts/${previewArtifacts[0]!.artifactId}`,
      { headers: headers() },
    );
    expect(preview.headers.get('content-type')).toBe('application/pdf');
    expect(Buffer.from(await preview.arrayBuffer())).toEqual(bundleReader.artifact.bytes);
    const archive = await fetch(
      `${baseUrl}/v1/generation-runs/${completed.generationRunRecordId}/bundles/syn-run-service-test/documents.zip?artifactType=pdf`,
      { headers: headers() },
    );
    const archiveBytes = Buffer.from(await archive.arrayBuffer());
    expect(archive.status).toBe(200);
    expect(archive.headers.get('content-type')).toBe('application/zip');
    expect(archive.headers.get('content-disposition')).toBe(
      'attachment; filename="synthetic-syn-run-service-test-pdf.zip"',
    );
    expect(archiveBytes.readUInt32LE(0)).toBe(0x04034b50);
    expect(archiveBytes.includes(Buffer.from(previewArtifacts[0]!.relativePath))).toBe(true);

    const revealPath = `${baseUrl}/v1/generation-runs/${completed.generationRunRecordId}/bundles/syn-run-service-test/reveal-documents`;
    const bearerReveal = await fetch(revealPath, { method: 'POST', headers: headers() });
    expect(bearerReveal.status).toBe(403);
    const studio = await fetch(`${baseUrl}/generation-studio`);
    const cookie = studio.headers.get('set-cookie')?.split(';', 1)[0];
    if (!cookie) throw new Error('Expected the local Studio session cookie.');
    const localReveal = await fetch(revealPath, {
      method: 'POST',
      headers: {
        cookie,
        origin: baseUrl,
        'x-synthetic-studio-request': '1',
      },
    });
    expect(localReveal.status).toBe(204);
    expect(bundleFolderOpener.requests).toEqual([
      expect.objectContaining({
        tenantId,
        workspaceId,
        locator: expect.objectContaining({ runId: 'syn-run-service-test' }),
      }),
    ]);
    const bundle = await fetch(
      `${baseUrl}/v1/generation-runs/${completed.generationRunRecordId}/bundle`,
      { headers: headers() },
    );
    expect(bundle.status).toBe(200);
    const targetedSuggestion = await fetch(
      `${baseUrl}/v1/generation-runs/${completed.generationRunRecordId}/targeted-variant-suggestion`,
      {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          schemaVersion: '1.0',
          instruction: 'Create a medication reconciliation omission for QA.',
          triggerDocumentId: documentData.documentId,
          comparisonDocumentId: medicationDocumentData.documentId,
        }),
      },
    );
    expect(targetedSuggestion.status).toBe(200);
    expect(await targetedSuggestion.json()).toMatchObject({
      schemaVersion: '1.0',
      targetRuleIds: ['MED-001'],
    });
    const targeted = await fetch(
      `${baseUrl}/v1/generation-runs/${completed.generationRunRecordId}/targeted-variants`,
      {
        method: 'POST',
        headers: { ...headers(), 'idempotency-key': 'targeted-variant-request-0001' },
        body: JSON.stringify({
          name: 'Medication profile gap',
          explanation: 'Omit only the active medication from the profile for this QA case.',
          targetRuleIds: ['MED-001'],
          triggerDocumentId: documentData.documentId,
          comparisonDocumentId: medicationDocumentData.documentId,
          requestedBy: 'syn-user-variant-author',
        }),
      },
    );
    expect(targeted.status).toBe(202);
    const targetedRun = (await targeted.json()) as GenerationRunRecord;
    expect(targetedRun.targetedVariantRequest).toMatchObject({
      kind: 'targeted-failure',
      name: 'Medication profile gap',
      baseGenerationRunRecordId: completed.generationRunRecordId,
      baseRunId: 'syn-run-service-test',
      triggerDocumentId: documentData.documentId,
      comparisonDocumentId: medicationDocumentData.documentId,
      targetRuleIds: ['MED-001'],
      immutable: true,
    });
    expect(targetedRun.targetedVariantRequest?.variantId).toMatch(
      /^targeted-medication-profile-gap-[a-f0-9]{12}$/,
    );
    const targetedItems = await providers.queue.list(scope, targetedRun.campaignId);
    expect(targetedItems).toHaveLength(1);
    expect(targetedItems[0]?.scenario.variants).toEqual(['base']);
    expect(targetedItems[0]?.scenario.mistakes).toMatchObject([
      {
        targetRule: 'MED-001',
        mutation: 'omit-active-medication-from-profile',
      },
    ]);
    expect(cleanScenario.mistakes).toEqual([]);
    expect(targetedItems[0]?.targetedVariantRequest).toEqual(targetedRun.targetedVariantRequest);
    expect(providers.telemetry.events().some((event) => event.operation === 'work-recovered')).toBe(
      true,
    );
  });

  it('validates and submits a single asynchronous generation run with resumable status', async () => {
    const studio = await fetch(`${baseUrl}/generation-studio`);
    expect(studio.status).toBe(200);
    expect(await studio.text()).toContain('Generation Studio');
    const templates = await fetch(`${baseUrl}/v1/scenario-templates`, { headers: headers() });
    expect(await templates.json()).toEqual(scenarioTemplates);
    const scenarioSchema = await fetch(`${baseUrl}/v1/schemas/scenario`, {
      headers: headers(),
    });
    expect((await scenarioSchema.json())['$id']).toBe(SchemaIds.scenario);

    const validation = await fetch(`${baseUrl}/v1/scenarios/validate`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(scenario),
    });
    expect(validation.status).toBe(200);
    const assisted = await fetch(`${baseUrl}/v1/authoring/scenario-suggestion`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        schemaVersion: '1.0',
        instruction: 'Keep this controlled starting point for a new synthetic scenario.',
        scenario,
      }),
    });
    expect(assisted.status).toBe(200);
    expect(await assisted.json()).toEqual(scenario);
    const compilerInvalid = await fetch(`${baseUrl}/v1/scenarios/validate`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        ...scenario,
        mistakes: scenario.mistakes.map((mistake, index) =>
          index === 0 ? { ...mistake, introducedAt: '2026-07-11T10:00:00-05:00' } : mistake,
        ),
      }),
    });
    expect(compilerInvalid.status).toBe(422);
    expect(JSON.stringify(await compilerInvalid.json())).toContain('controlled obligation time');

    const submitted = await fetch(`${baseUrl}/v1/generation-runs`, {
      method: 'POST',
      headers: { ...headers(), 'idempotency-key': 'generation-request-0001' },
      body: JSON.stringify({ scenario, createdBy: 'syn-user-planner' }),
    });
    expect(submitted.status).toBe(202);
    const run = (await submitted.json()) as GenerationRunRecord;
    schemas.assert(SchemaIds.generationRunRecord, run);
    expect(run.status).toBe('queued');
    const runs = await fetch(`${baseUrl}/v1/generation-runs`, { headers: headers() });
    const listedRuns = (await runs.json()) as Record<string, unknown>[];
    expect(listedRuns).toHaveLength(1);
    expect(listedRuns[0]).toMatchObject({
      generationRunRecordId: run.generationRunRecordId,
      publishedBundles: [],
    });
    expect(listedRuns[0]).not.toHaveProperty('bundleLocators');

    const status = await fetch(`${baseUrl}/v1/generation-runs/${run.generationRunRecordId}`, {
      headers: headers(),
    });
    expect(await status.json()).toEqual(run);
    const bundle = await fetch(
      `${baseUrl}/v1/generation-runs/${run.generationRunRecordId}/bundle`,
      { headers: headers() },
    );
    expect(bundle.status).toBe(409);
    const resumed = await fetch(
      `${baseUrl}/v1/generation-runs/${run.generationRunRecordId}/resume`,
      { method: 'POST', headers: headers() },
    );
    expect(resumed.status).toBe(202);
    expect(((await resumed.json()) as GenerationRunRecord).status).toBe('queued');
  });

  it('plans the configured 100-scenario campaign within the local performance smoke budget', async () => {
    const scenarios = Array.from({ length: 100 }, (_, index) => ({
      ...scenario,
      scenarioId: `HH-SCALE-${String(index + 1).padStart(3, '0')}`,
      seed: scenario.seed + index,
    }));
    const started = performance.now();
    const response = await fetch(`${baseUrl}/v1/campaigns`, {
      method: 'POST',
      headers: { ...headers(), 'idempotency-key': 'campaign-performance-0001' },
      body: JSON.stringify({ scenarios, createdBy: 'syn-user-performance-test' }),
    });
    const elapsed = performance.now() - started;
    expect(response.status).toBe(202);
    const plan = (await response.json()) as CampaignPlan;
    expect(plan.scenarios).toHaveLength(100);
    expect(elapsed).toBeLessThan(10_000);
  });

  it('does not lease identical scenario content concurrently in one workspace', async () => {
    expect((await submitCampaign(scenario, 'duplicate-scenario-0001')).status).toBe(202);
    expect((await submitCampaign(scenario, 'duplicate-scenario-0002')).status).toBe(202);
    const coordinator = new GenerationWorkCoordinator(
      providers.queue,
      providers.runs,
      providers.telemetry,
      schemas,
    );
    const first = await coordinator.claim({
      scope: { tenantId, workspaceId },
      workerId: 'syn-worker-duplicate-one',
      now: '2026-07-16T12:00:00.000Z',
      leaseSeconds: 30,
    });
    expect(first).not.toBeNull();
    expect(
      await coordinator.claim({
        scope: { tenantId, workspaceId },
        workerId: 'syn-worker-duplicate-two',
        now: '2026-07-16T12:00:01.000Z',
        leaseSeconds: 30,
      }),
    ).toBeNull();
    if (!first) throw new Error('Expected the first duplicate scenario lease.');
    await coordinator.complete({
      claimed: first,
      workerId: 'syn-worker-duplicate-one',
      now: '2026-07-16T12:00:02.000Z',
      bundleLocators: [
        {
          runId: 'syn-run-duplicate-one',
          artifactUri: 'file://bundle/syn-run-duplicate-one',
          objectKey: `${tenantId}/${workspaceId}/syn-run-duplicate-one`,
          totalBytes: 1,
          manifestContentHash: 'f'.repeat(64),
          publishedAt: '2026-07-16T12:00:02.000Z',
          synthetic: true,
          dataClassification: 'synthetic',
        },
      ],
    });
    expect(
      await coordinator.claim({
        scope: { tenantId, workspaceId },
        workerId: 'syn-worker-duplicate-two',
        now: '2026-07-16T12:00:03.000Z',
        leaseSeconds: 30,
      }),
    ).not.toBeNull();
  });

  it('requires independent role decisions and keeps retention destructive action in dry-run', async () => {
    const submitResponse = await fetch(`${baseUrl}/v1/reviews`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        targetType: 'golden-artifact',
        targetId: 'syn-artifact-golden-test',
        targetContentHash: 'a'.repeat(64),
        submittedBy: 'syn-user-owner',
      }),
    });
    expect(submitResponse.status).toBe(201);
    const review = (await submitResponse.json()) as HumanReviewRecord;

    const selfDecision = await fetch(`${baseUrl}/v1/reviews/${review.reviewId}/decisions`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        role: 'clinical',
        reviewerId: 'syn-reviewer-owner',
        disposition: 'approved',
        comment: 'Synthetic self-review must be rejected.',
      }),
    });
    expect(selfDecision.status).toBe(400);

    const decide = async (role: 'clinical' | 'visual', reviewerId: string) =>
      fetch(`${baseUrl}/v1/reviews/${review.reviewId}/decisions`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          role,
          reviewerId,
          disposition: 'approved',
          comment: `Synthetic ${role} review approval.`,
        }),
      });
    const clinical = (await (
      await decide('clinical', 'syn-reviewer-clinical')
    ).json()) as HumanReviewRecord;
    expect(clinical.status).toBe('pending');
    const visual = (await (
      await decide('visual', 'syn-reviewer-visual')
    ).json()) as HumanReviewRecord;
    expect(visual.status).toBe('approved');

    const retention = await fetch(`${baseUrl}/v1/retention/evaluate`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        artifacts: [
          {
            artifactId: 'syn-artifact-legal-hold',
            artifactClass: 'golden',
            createdAt: '2020-01-01T00:00:00.000Z',
            contentHash: 'c'.repeat(64),
            legalHold: true,
            humanReviewStatus: 'approved',
          },
          {
            artifactId: 'syn-artifact-expired-approved',
            artifactClass: 'temporary',
            createdAt: '2020-01-01T00:00:00.000Z',
            contentHash: 'd'.repeat(64),
            legalHold: false,
            humanReviewStatus: 'not-required',
          },
        ],
      }),
    });
    const evaluation = (await retention.json()) as {
      readonly dryRun: boolean;
      readonly decisions: readonly { readonly action: string; readonly reason: string }[];
    };
    expect(evaluation.dryRun).toBe(true);
    expect(evaluation.decisions).toEqual([
      { artifactId: 'syn-artifact-legal-hold', action: 'retain', reason: 'legal-hold' },
      {
        artifactId: 'syn-artifact-expired-approved',
        action: 'delete-eligible',
        reason: 'approved-retention-expired',
      },
    ]);

    const dashboard = await fetch(`${baseUrl}/v1/coverage/dashboard`, { headers: headers() });
    expect(await dashboard.text()).toContain('SYNTHETIC - NOT FOR CLINICAL USE');
    const studio = await fetch(`${baseUrl}/template-studio`, { headers: headers() });
    expect(await studio.text()).toContain('validation workspace');
  });

  it('creates an immediately usable patient profile from layperson input', async () => {
    const authoringRequest = {
      schemaVersion: '1.0',
      name: 'Marta’s foot-wound recovery',
      description: 'An adult synthetic patient returning home with a diabetes-related foot wound.',
    } as const;
    const createdResponse = await fetch(`${baseUrl}/v1/patient-profiles`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(authoringRequest),
    });
    expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json()) as PatientProfileRecord;
    schemas.assert(SchemaIds.patientProfileRecord, created);
    expect(created.name).toBe(authoringRequest.name);
    expect(created.clinicalModel).toMatch(/^syn-archetype-[a-f0-9]{12}$/);
    expect(created.clinicalDefinition?.primaryCondition).toEqual({
      icd10Code: 'E11.621',
      display: 'Type 2 diabetes mellitus with foot ulcer',
    });
    expect(created.clinicalDefinition?.orders[0]?.visitSchedule).toEqual({
      documentType: 'rn-visit-note',
      segments: [{ visitsPerWeek: 3, weeks: 6 }],
    });
    expect(created.revision).toBe(1);
    expect(created).not.toHaveProperty('generationEligibility');
    expect(created).not.toHaveProperty('reviewRequirement');

    authoringModel.omitProfileScenarioMistakes = true;
    authoringModel.changeProfileScenarioVendor = true;
    const suggestionResponse = await fetch(
      `${baseUrl}/v1/patient-profiles/${created.profileId}/scenario-suggestion`,
      {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          schemaVersion: '1.0',
          instruction: '',
          scenario,
        }),
      },
    );
    expect(suggestionResponse.status).toBe(200);
    const suggestion = (await suggestionResponse.json()) as ScenarioSpecification;
    schemas.assert(SchemaIds.scenario, suggestion);
    expect(suggestion.patient.ageRange).toEqual(created.ageRange);
    expect(suggestion.patient.archetype).toBe(created.clinicalModel);
    expect(suggestion.patient.complexity).toBe(created.complexity);
    expect(suggestion.patient.clinicalDefinition).toEqual(created.clinicalDefinition);
    expect(suggestion.episode.durationDays).toBe(created.clinicalDefinition?.episodeDurationDays);
    expect(suggestion.documents.include).toEqual(created.clinicalDefinition?.documentTypes);
    expect(suggestion.mistakes).toEqual(scenario.mistakes);
    expect(suggestion.documents.vendorProfile).toBe(scenario.documents.vendorProfile);
    expect(suggestion.sourceProfile).toMatchObject({
      profileId: created.profileId,
      revision: created.revision,
      profileContentHash: created.profileContentHash,
      name: created.name,
      description: created.description,
    });
    expect(
      providers.archetypeDrafts.get({ tenantId, workspaceId }, created.profileId),
    ).resolves.toEqual(created);

    const isolatedSuggestion = await fetch(
      `${baseUrl}/v1/patient-profiles/${created.profileId}/scenario-suggestion`,
      {
        method: 'POST',
        headers: headers('syn-workspace-other'),
        body: JSON.stringify({ schemaVersion: '1.0', instruction: '', scenario }),
      },
    );
    expect(isolatedSuggestion.status).toBe(404);

    const repeated = await fetch(`${baseUrl}/v1/patient-profiles`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(authoringRequest),
    });
    expect((await repeated.json()) as PatientProfileRecord).toEqual(created);

    const duplicateClinicalDefinition = await fetch(`${baseUrl}/v1/patient-profiles`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        ...authoringRequest,
        name: 'A different name for the same clinical facts',
      }),
    });
    expect(duplicateClinicalDefinition.status).toBe(409);
    expect(await duplicateClinicalDefinition.text()).toContain('duplicates the primary condition');

    const list = await fetch(`${baseUrl}/v1/patient-profiles`, {
      headers: headers(),
    });
    expect((await list.json()) as PatientProfileRecord[]).toEqual([created]);
    const isolated = await fetch(`${baseUrl}/v1/patient-profiles`, {
      headers: headers('syn-workspace-other'),
    });
    expect(await isolated.json()).toEqual([]);
  });

  it('normalizes model verbosity and identifier style before strict persistence', async () => {
    authoringModel.verbosePatientProfile = true;
    const response = await fetch(`${baseUrl}/v1/patient-profiles`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        schemaVersion: '1.0',
        name: 'Marta’s concise diabetic wound profile',
        description: 'A synthetic adult recovering at home from a diabetic foot wound.',
      }),
    });
    expect(response.status).toBe(201);
    const profile = (await response.json()) as PatientProfileRecord;
    schemas.assert(SchemaIds.patientProfileRecord, profile);
    expect(profile.description.length).toBeLessThanOrEqual(1_000);
    expect(profile.clinicalDefinition?.orders).toHaveLength(12);
    expect(
      profile.clinicalDefinition?.orders.every((order) => order.instructions.length <= 240),
    ).toBe(true);
    expect(profile.clinicalDefinition?.assessmentFindings[0]?.key).toBe('systolic-blood-pressure');
  });

  it('restores required program documents omitted by the authoring model', async () => {
    authoringModel.omitRequiredHomeHealthDocument = true;
    const response = await fetch(`${baseUrl}/v1/patient-profiles`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        schemaVersion: '1.0',
        name: 'Marta’s complete diabetic wound profile',
        description: 'A synthetic adult recovering at home from a diabetic foot wound.',
      }),
    });

    expect(response.status).toBe(201);
    const profile = (await response.json()) as PatientProfileRecord;
    expect(profile.clinicalDefinition?.program).toBe('home-health');
    expect(profile.clinicalDefinition?.documentTypes).toContain('oasis-e2-assessment');
  });

  it('makes a legacy profile proposal usable without review or resubmission', async () => {
    const legacy: ClinicalArchetypeDraftRecord = {
      schemaVersion: '1.0',
      draftId: 'syn-clinical-archetype-draft-123456789abc',
      tenantId,
      workspaceId,
      revision: 1,
      candidate: {
        archetypeId: 'young-physical-therapy',
        displayName: 'Young Physical Therapy Recovery',
        summary:
          'A younger synthetic patient receiving physical therapy at home after traumatic injuries.',
        programs: ['home-health'],
        careSettings: ['home'],
        ageRange: [30, 40],
        complexity: 'high',
        documentObligations: [
          'physical-therapy-evaluation',
          'physical-therapy-progress-note',
          'therapy-visit-note',
          'rn-visit-note',
        ],
        contentTargets: {
          assessmentDomains: ['functional', 'pain', 'safety'],
          minimumAssessmentFindings: 10,
          minimumMedications: 2,
          minimumOrders: 2,
          minimumCarePlanProblems: 2,
          narrativeDensity: 'standard',
        },
        sourceProvenance: [
          {
            sourceId: 'legacy-profile-api-test',
            sourceType: 'synthetic-authoring-input',
            location: 'synthetic://legacy-profile-api-test',
            retrievedAt: '2026-07-16',
            licenseNote: 'Repository-authored synthetic migration fixture.',
          },
        ],
      },
      candidateContentHash: 'e'.repeat(64),
      authoredBy: 'syn-user-generation-studio',
      createdAt: '2026-07-16T12:00:00.000Z',
      reviewRequirement: 'clinical-and-visual',
      generationEligibility: 'not-published',
      synthetic: true,
      dataClassification: 'synthetic',
    };
    await providers.archetypeDrafts.save(legacy);

    const listResponse = await fetch(`${baseUrl}/v1/patient-profiles`, { headers: headers() });
    const profiles = (await listResponse.json()) as PatientProfileRecord[];
    expect(profiles).toHaveLength(1);
    const profile = profiles[0]!;
    schemas.assert(SchemaIds.patientProfileRecord, profile);
    expect(profile.name).toBe(legacy.candidate.displayName);
    expect(profile.clinicalModel).toBe('working-age-mvc-polytrauma-recovery');
    expect(profile).not.toHaveProperty('reviewRequirement');
    expect(profile).not.toHaveProperty('generationEligibility');

    const directResponse = await fetch(`${baseUrl}/v1/patient-profiles/${profile.profileId}`, {
      headers: headers(),
    });
    expect(await directResponse.json()).toEqual(profile);
  });
});
