import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';

import type {
  ArtifactEnvelope,
  RunBundleLocator,
  RunBundleManifest,
  ScenarioSpecification,
} from '@synthetic-emr/contracts';
import { CampaignPlanningService, GenerationWorkCoordinator } from '@synthetic-emr/productization';
import {
  RunBundlePublisher,
  type RunBundlePublishRequest,
} from '@synthetic-emr/provider-contracts';
import { SchemaRegistry } from '@synthetic-emr/schema-registry';
import { createMemoryServiceProviders } from '@synthetic-emr/service-state-memory';

import { executeOne } from './worker.js';

const repositoryRoot = path.resolve(import.meta.dirname, '../../..');
const scope = {
  tenantId: 'syn-tenant-worker-test',
  workspaceId: 'syn-workspace-default',
};

class RecordedPublisher extends RunBundlePublisher {
  readonly requests: RunBundlePublishRequest[] = [];

  override async publish(request: RunBundlePublishRequest): Promise<RunBundleLocator> {
    this.requests.push(request);
    return {
      runId: request.runId,
      artifactUri: `file://${request.localBundleDirectory.replaceAll('\\', '/')}`,
      objectKey: `${request.tenantId}/${request.workspaceId}/${request.runId}`,
      totalBytes: 1,
      manifestContentHash: request.manifestContentHash,
      publishedAt: request.publishedAt,
      synthetic: true,
      dataClassification: 'synthetic',
    };
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    return { healthy: true, detail: 'Recorded publisher ready.' };
  }
}

describe('generation worker', () => {
  it('leases, validates, publishes, and completes a queued run', async () => {
    const schemas = await SchemaRegistry.load(repositoryRoot);
    const providers = createMemoryServiceProviders();
    const scenario = parseYaml(
      await readFile(path.join(repositoryRoot, 'fixtures/cases/hh-heart-failure.yaml'), 'utf8'),
    ) as ScenarioSpecification;
    await new CampaignPlanningService(
      providers.submissions,
      providers.telemetry,
      schemas,
    ).planAndEnqueue({
      policy: {
        schemaVersion: '1.0',
        ...scope,
        enabled: true,
        dataClassification: 'synthetic',
        maximumScenariosPerCampaign: 10,
        maximumConcurrentJobs: 1,
        maximumAttempts: 3,
        allowedOutputFormats: [...scenario.outputs.formats],
        artifactRetentionDays: 90,
        legalHold: false,
        requireHumanReviewForNewGoldens: true,
        requireHumanReviewForNewProfiles: true,
      },
      scenarios: [scenario],
      createdAt: '2026-07-16T12:00:00.000Z',
      createdBy: 'syn-user-worker-test',
      idempotencyKey: 'worker-test-request-0001',
    });
    const runDirectory = (
      await readdir(path.join(repositoryRoot, 'output/runs/HH-LONG-HF-001'))
    ).sort()[0]!;
    const wrapped = JSON.parse(
      await readFile(
        path.join(repositoryRoot, 'output/runs/HH-LONG-HF-001', runDirectory, 'manifest.json'),
        'utf8',
      ),
    ) as ArtifactEnvelope<RunBundleManifest>;
    const publisher = new RecordedPublisher();
    let tick = 0;
    const result = await executeOne({
      application: {
        generate: async () => [
          {
            relativeDirectory: `HH-LONG-HF-001/${runDirectory}`,
            manifest: wrapped.data,
          },
        ],
      },
      coordinator: new GenerationWorkCoordinator(
        providers.queue,
        providers.runs,
        providers.telemetry,
        schemas,
      ),
      queue: providers.queue,
      publisher,
      schemas,
      scope,
      workerId: 'syn-worker-test-1',
      outputRootDirectory: path.join(repositoryRoot, 'output/runs'),
      leaseSeconds: 30,
      heartbeatSeconds: 10,
      now: () => new Date(Date.parse('2026-07-16T12:00:00.000Z') + tick++).toISOString(),
    });
    expect(result).toBe('completed');
    expect(publisher.requests).toHaveLength(1);
    expect(publisher.requests[0]?.manifestContentHash).toBe(wrapped.contentHash);
  });
});
