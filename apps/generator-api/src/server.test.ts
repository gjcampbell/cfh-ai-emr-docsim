import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type {
  CampaignPlan,
  GenerationRunRecord,
  HumanReviewRecord,
  ScenarioSpecification,
} from '@synthetic-emr/contracts';
import { buildCoverageReport } from '@synthetic-emr/evaluation';
import { GenerationWorkCoordinator } from '@synthetic-emr/productization';
import { SchemaIds, SchemaRegistry } from '@synthetic-emr/schema-registry';
import {
  createMemoryServiceProviders,
  type MemoryServiceProviders,
} from '@synthetic-emr/service-state-memory';

import { createGeneratorApiServer } from './server.js';

const repositoryRoot = path.resolve(import.meta.dirname, '../../..');
const token = 'local-test-bearer-token';
const tenantId = 'syn-tenant-api-test';
const workspaceId = 'syn-workspace-primary';

describe('generator service API', () => {
  let providers: MemoryServiceProviders;
  let server: ReturnType<typeof createGeneratorApiServer>;
  let baseUrl: string;
  let scenario: ScenarioSpecification;
  let schemas: SchemaRegistry;

  beforeEach(async () => {
    schemas = await SchemaRegistry.load(repositoryRoot);
    scenario = parseYaml(
      await readFile(path.join(repositoryRoot, 'fixtures/cases/hh-heart-failure.yaml'), 'utf8'),
    ) as ScenarioSpecification;
    providers = createMemoryServiceProviders();
    server = createGeneratorApiServer({
      token,
      bodyLimitBytes: 1_048_576,
      providers,
      schemas,
      coverage: buildCoverageReport([scenario]),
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
    await expect(fetch(`${baseUrl}/v1/coverage`).then((response) => response.status)).resolves.toBe(
      401,
    );

    const firstResponse = await submitCampaign();
    expect(firstResponse.status).toBe(202);
    const first = (await firstResponse.json()) as CampaignPlan;
    schemas.assert(SchemaIds.campaignPlan, first);

    const repeatedResponse = await submitCampaign();
    expect(repeatedResponse.status).toBe(202);
    const repeated = (await repeatedResponse.json()) as CampaignPlan;
    expect(repeated).toEqual(first);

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
    const runStatus = await fetch(
      `${baseUrl}/v1/generation-runs/${completed.generationRunRecordId}`,
      { headers: headers() },
    );
    expect((await runStatus.json()) as GenerationRunRecord).toEqual(completed);
    const bundle = await fetch(
      `${baseUrl}/v1/generation-runs/${completed.generationRunRecordId}/bundle`,
      { headers: headers() },
    );
    expect(bundle.status).toBe(200);
    expect(providers.telemetry.events().some((event) => event.operation === 'work-recovered')).toBe(
      true,
    );
  });

  it('validates and submits a single asynchronous generation run with resumable status', async () => {
    const validation = await fetch(`${baseUrl}/v1/scenarios/validate`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(scenario),
    });
    expect(validation.status).toBe(200);

    const submitted = await fetch(`${baseUrl}/v1/generation-runs`, {
      method: 'POST',
      headers: { ...headers(), 'idempotency-key': 'generation-request-0001' },
      body: JSON.stringify({ scenario, createdBy: 'syn-user-planner' }),
    });
    expect(submitted.status).toBe(202);
    const run = (await submitted.json()) as GenerationRunRecord;
    schemas.assert(SchemaIds.generationRunRecord, run);
    expect(run.status).toBe('queued');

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
});
