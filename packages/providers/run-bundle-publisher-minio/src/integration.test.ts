import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { ArtifactEnvelope, RunBundleManifest } from '@synthetic-emr/contracts';

import { MinioRunBundlePublisher, MinioRunBundleReader } from './index.js';

const enabled = process.env['SYNTHETICEMR_SERVICE_INTEGRATION'] === '1';
const integration = enabled ? describe : describe.skip;

integration('MinIO run-bundle publication integration', () => {
  it('uploads the completion marker after a synthetic bundle', async () => {
    const repositoryRoot = path.resolve(import.meta.dirname, '../../../..');
    const secrets = path.join(repositoryRoot, 'deployments/local/secrets');
    const options = {
      endPoint: '127.0.0.1',
      port: 9000,
      useSSL: false,
      accessKey: (await readFile(path.join(secrets, 'minio_access_key'), 'utf8')).trim(),
      secretKey: (await readFile(path.join(secrets, 'minio_secret_key'), 'utf8')).trim(),
      bucket: 'synthetic-emr-bundles',
    } as const;
    const publisher = new MinioRunBundlePublisher(options);
    const local = await mkdtemp(path.join(os.tmpdir(), 'synthetic-minio-integration-'));
    const runId = `syn-run-minio-${Date.now()}-${process.pid}`;
    await mkdir(local, { recursive: true });
    const relativePdf = 'documents/pdf/rn-visit-note.pdf';
    const pdfBytes = Buffer.from('%PDF-1.7\nSYNTHETIC - NOT FOR CLINICAL USE\n%%EOF');
    await mkdir(path.join(local, 'documents', 'pdf'), { recursive: true });
    await writeFile(path.join(local, relativePdf), pdfBytes);
    const data = {
      runId,
      scenarioId: 'MINIO-INTEGRATION-001',
      variant: 'positive',
      generatedAt: '2026-07-16T12:00:00.000Z',
      synthetic: true,
      watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
      semanticHash: 'a'.repeat(64),
      artifacts: [
        {
          artifactId: 'syn-artifact-minio-preview-pdf',
          artifactType: 'pdf',
          relativePath: relativePdf,
          contentHash: createHash('sha256').update(pdfBytes).digest('hex'),
        },
      ],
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
      artifactId: 'syn-artifact-minio-integration',
      artifactType: 'run-bundle-manifest',
      createdAt: data.generatedAt,
      contentHash: 'e'.repeat(64),
      producer: 'synthetic-emr-factory',
      producerVersion: '0.8.1',
      sourceArtifactIds: [],
      configurationHash: 'f'.repeat(64),
      scenarioId: data.scenarioId,
      generationSeed: 1,
      catalogReleaseIds: ['catalog-integration'],
      dataClassification: 'synthetic',
      data,
    } satisfies ArtifactEnvelope<RunBundleManifest>;
    try {
      await writeFile(path.join(local, 'manifest.json'), JSON.stringify(envelope));
      await writeFile(path.join(local, 'artifact.txt'), 'SYNTHETIC - NOT FOR CLINICAL USE');
      expect(await publisher.healthCheck()).toMatchObject({ healthy: true });
      const locator = await publisher.publish({
        tenantId: 'syn-tenant-minio-integration',
        workspaceId: 'syn-workspace-default',
        runId,
        localBundleDirectory: local,
        manifestContentHash: envelope.contentHash,
        publishedAt: data.generatedAt,
      });
      expect(locator.objectKey).toBe(
        `syn-tenant-minio-integration/syn-workspace-default/${runId}/COMPLETED.json`,
      );
      expect(
        await publisher.publish({
          tenantId: 'syn-tenant-minio-integration',
          workspaceId: 'syn-workspace-default',
          runId,
          localBundleDirectory: local,
          manifestContentHash: envelope.contentHash,
          publishedAt: data.generatedAt,
        }),
      ).toEqual(locator);
      const reader = new MinioRunBundleReader(options);
      const scope = {
        tenantId: 'syn-tenant-minio-integration',
        workspaceId: 'syn-workspace-default',
      };
      await expect(reader.readManifest({ ...scope, locator })).resolves.toEqual(envelope);
      const artifact = await reader.readArtifact({
        ...scope,
        locator,
        artifactId: 'syn-artifact-minio-preview-pdf',
      });
      expect(Buffer.from(artifact.bytes)).toEqual(pdfBytes);
      await expect(
        reader.readManifest({ ...scope, workspaceId: 'syn-workspace-isolated', locator }),
      ).rejects.toThrow('outside the authenticated scope');
    } finally {
      await rm(local, { recursive: true, force: true });
    }
  });
});
