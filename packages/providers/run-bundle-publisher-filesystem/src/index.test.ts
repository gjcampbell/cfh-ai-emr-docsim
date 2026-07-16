import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { ArtifactEnvelope, RunBundleManifest } from '@synthetic-emr/contracts';

import { FilesystemRunBundlePublisher } from './index.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('filesystem run-bundle publication', () => {
  it('publishes atomically and treats an identical retry as idempotent', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'synthetic-publisher-'));
    temporaryDirectories.push(root);
    const local = path.join(root, 'local');
    const published = path.join(root, 'published');
    await mkdir(local, { recursive: true });
    const data = {
      runId: 'syn-run-publisher-test',
      scenarioId: 'SYN-PUBLISH-001',
      variant: 'positive',
      generatedAt: '2026-07-16T12:00:00.000Z',
      synthetic: true,
      watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
      semanticHash: 'a'.repeat(64),
      artifacts: [],
      stages: [],
      validation: {
        schemaValid: true,
        referentialValid: true,
        temporalValid: true,
        mutationPrecisionValid: true,
        renderValid: true,
      },
    } satisfies RunBundleManifest;
    const envelope = {
      schemaVersion: '1.0',
      artifactId: 'syn-artifact-publisher-test',
      artifactType: 'run-bundle-manifest',
      createdAt: data.generatedAt,
      contentHash: 'b'.repeat(64),
      producer: 'synthetic-emr-factory',
      producerVersion: '0.7.0',
      sourceArtifactIds: [],
      configurationHash: 'c'.repeat(64),
      scenarioId: data.scenarioId,
      generationSeed: 1,
      catalogReleaseIds: ['catalog-test'],
      dataClassification: 'synthetic',
      data,
    } satisfies ArtifactEnvelope<RunBundleManifest>;
    await writeFile(path.join(local, 'manifest.json'), JSON.stringify(envelope));
    await writeFile(path.join(local, 'artifact.txt'), 'SYNTHETIC - NOT FOR CLINICAL USE');
    const publisher = new FilesystemRunBundlePublisher(published);
    const request = {
      tenantId: 'syn-tenant-publisher-test',
      workspaceId: 'syn-workspace-default',
      runId: data.runId,
      localBundleDirectory: local,
      manifestContentHash: envelope.contentHash,
      publishedAt: data.generatedAt,
    };
    const first = await publisher.publish(request);
    const repeated = await publisher.publish(request);
    expect(repeated).toEqual(first);
    expect(first.objectKey).toBe(
      'syn-tenant-publisher-test/syn-workspace-default/syn-run-publisher-test',
    );
    const marker = JSON.parse(
      await readFile(path.join(published, first.objectKey, 'COMPLETED.json'), 'utf8'),
    ) as { readonly manifestContentHash: string; readonly synthetic: boolean };
    expect(marker).toMatchObject({
      manifestContentHash: envelope.contentHash,
      synthetic: true,
    });
    const changed = { ...envelope, contentHash: 'd'.repeat(64) };
    await writeFile(path.join(local, 'manifest.json'), JSON.stringify(changed));
    await expect(
      publisher.publish({ ...request, manifestContentHash: changed.contentHash }),
    ).rejects.toThrow('different bundle is already published');
  });
});
