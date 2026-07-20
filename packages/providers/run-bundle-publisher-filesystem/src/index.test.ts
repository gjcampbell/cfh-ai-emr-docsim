import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { ArtifactEnvelope, RunBundleManifest } from '@synthetic-emr/contracts';
import { sha256 } from '@synthetic-emr/domain-kernel';

import {
  FilesystemRunBundleFolderOpener,
  FilesystemRunBundlePublisher,
  FilesystemRunBundleReader,
} from './index.js';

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
      producerVersion: '0.8.1',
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

  it('reads only manifest-declared, hash-valid preview artifacts from a completed scoped bundle', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'synthetic-bundle-reader-'));
    temporaryDirectories.push(root);
    const local = path.join(root, 'local');
    const published = path.join(root, 'published');
    const relativePdf = 'documents/pdf/rn-visit-note.pdf';
    const relativeExpectedQa = 'expected/qa-findings.json';
    const pdfBytes = Buffer.from('%PDF-1.7\nSYNTHETIC - NOT FOR CLINICAL USE\n%%EOF');
    const pdfHash = createHash('sha256').update(pdfBytes).digest('hex');
    const expectedQaData = {
      findings: [
        {
          ruleId: 'MED-001',
          disposition: 'finding',
          severity: 'high',
          summary: 'Synthetic expected issue.',
        },
      ],
    };
    const expectedQaEnvelope = {
      schemaVersion: '1.0',
      artifactId: 'syn-artifact-reader-expected-qa',
      artifactType: 'expected-qa-ledger',
      createdAt: '2026-07-16T12:00:00.000Z',
      contentHash: sha256(expectedQaData),
      producer: 'synthetic-emr-factory',
      producerVersion: '0.10.0',
      sourceArtifactIds: [],
      configurationHash: 'c'.repeat(64),
      scenarioId: 'SYN-READER-001',
      generationSeed: 1,
      catalogReleaseIds: ['catalog-test'],
      dataClassification: 'synthetic',
      data: expectedQaData,
    } satisfies ArtifactEnvelope<typeof expectedQaData>;
    const expectedQaBytes = Buffer.from(JSON.stringify(expectedQaEnvelope, null, 2));
    const expectedQaHash = expectedQaEnvelope.contentHash;
    await mkdir(path.join(local, 'documents', 'pdf'), { recursive: true });
    await mkdir(path.join(local, 'expected'), { recursive: true });
    await writeFile(path.join(local, relativePdf), pdfBytes);
    await writeFile(path.join(local, relativeExpectedQa), expectedQaBytes);
    const data = {
      runId: 'syn-run-reader-test',
      scenarioId: 'SYN-READER-001',
      variant: 'positive',
      generatedAt: '2026-07-16T12:00:00.000Z',
      synthetic: true,
      watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
      semanticHash: 'a'.repeat(64),
      artifacts: [
        {
          artifactId: 'syn-artifact-reader-pdf',
          artifactType: 'pdf',
          relativePath: relativePdf,
          contentHash: pdfHash,
        },
        {
          artifactId: 'syn-artifact-reader-expected-qa',
          artifactType: 'expected-qa-ledger',
          relativePath: relativeExpectedQa,
          contentHash: expectedQaHash,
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
      artifactId: 'syn-artifact-reader-manifest',
      artifactType: 'run-bundle-manifest',
      createdAt: data.generatedAt,
      contentHash: 'b'.repeat(64),
      producer: 'synthetic-emr-factory',
      producerVersion: '0.8.1',
      sourceArtifactIds: [],
      configurationHash: 'c'.repeat(64),
      scenarioId: data.scenarioId,
      generationSeed: 1,
      catalogReleaseIds: ['catalog-test'],
      dataClassification: 'synthetic',
      data,
    } satisfies ArtifactEnvelope<RunBundleManifest>;
    await writeFile(path.join(local, 'manifest.json'), JSON.stringify(envelope));
    const scope = {
      tenantId: 'syn-tenant-reader-test',
      workspaceId: 'syn-workspace-default',
    };
    const locator = await new FilesystemRunBundlePublisher(published).publish({
      ...scope,
      runId: data.runId,
      localBundleDirectory: local,
      manifestContentHash: envelope.contentHash,
      publishedAt: data.generatedAt,
    });
    const reader = new FilesystemRunBundleReader(published);

    await expect(reader.readManifest({ ...scope, locator })).resolves.toEqual(envelope);
    const artifact = await reader.readArtifact({
      ...scope,
      locator,
      artifactId: 'syn-artifact-reader-pdf',
    });
    expect(Buffer.from(artifact.bytes)).toEqual(pdfBytes);
    expect(artifact.contentType).toBe('application/pdf');
    const expectedQa = await reader.readArtifact({
      ...scope,
      locator,
      artifactId: 'syn-artifact-reader-expected-qa',
    });
    expect(Buffer.from(expectedQa.bytes)).toEqual(expectedQaBytes);
    expect(expectedQa.contentType).toBe('application/json; charset=utf-8');

    await writeFile(
      path.join(published, locator.objectKey, relativeExpectedQa),
      JSON.stringify({ ...expectedQaEnvelope, data: { findings: [] } }),
    );
    await expect(
      reader.readArtifact({
        ...scope,
        locator,
        artifactId: 'syn-artifact-reader-expected-qa',
      }),
    ).rejects.toThrow('content-hash');

    const openedDirectories: string[] = [];
    const folderOpener = new FilesystemRunBundleFolderOpener(published, (directory) => {
      openedDirectories.push(directory);
    });
    await folderOpener.open({ ...scope, locator });
    expect(openedDirectories).toEqual([
      await realpath(path.resolve(published, locator.objectKey, 'documents', 'pdf')),
    ]);
    await expect(
      reader.readManifest({ ...scope, workspaceId: 'syn-workspace-other', locator }),
    ).rejects.toThrow('outside the authenticated scope');
    await expect(
      reader.readArtifact({ ...scope, locator, artifactId: 'syn-artifact-not-declared' }),
    ).rejects.toThrow('not declared');

    await writeFile(path.join(published, locator.objectKey, relativePdf), Buffer.from('tampered'));
    await expect(
      reader.readArtifact({ ...scope, locator, artifactId: 'syn-artifact-reader-pdf' }),
    ).rejects.toThrow('content-hash');
  });
});
