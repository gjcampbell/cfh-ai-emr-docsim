import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type {
  ArtifactEnvelope,
  CampaignPlan,
  GenerationRunRecord,
  RunBundleManifest,
  ScenarioSpecification,
} from '@synthetic-emr/contracts';
import { sha256 } from '@synthetic-emr/domain-kernel';
import {
  CampaignRepository,
  RunRepository,
  type TenantWorkspaceScope,
} from '@synthetic-emr/provider-contracts';

import {
  FilesystemIndexedCampaignRepository,
  FilesystemIndexedRunRepository,
  FilesystemRunBundleIndex,
  FilesystemRunBundleFolderOpener,
  FilesystemRunBundlePublisher,
  FilesystemRunBundleReader,
  isCompletedRunBundleDirectoryName,
} from './index.js';

const temporaryDirectories: string[] = [];

class EmptyRunRepository extends RunRepository {
  override async save(_record: GenerationRunRecord): Promise<void> {}
  override async get(
    _scope: TenantWorkspaceScope,
    _generationRunRecordId: string,
  ): Promise<GenerationRunRecord | null> {
    return null;
  }
  override async listForCampaign(
    _scope: TenantWorkspaceScope,
    _campaignId: string,
  ): Promise<readonly GenerationRunRecord[]> {
    return [];
  }
  override async list(_scope: TenantWorkspaceScope): Promise<readonly GenerationRunRecord[]> {
    return [];
  }
}

class EmptyCampaignRepository extends CampaignRepository {
  override async save(_plan: CampaignPlan): Promise<void> {}
  override async get(
    _scope: TenantWorkspaceScope,
    _campaignId: string,
  ): Promise<CampaignPlan | null> {
    return null;
  }
  override async list(_scope: TenantWorkspaceScope): Promise<readonly CampaignPlan[]> {
    return [];
  }
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('filesystem run-bundle publication', () => {
  it('keeps in-progress staging directories out of the shared bundle index', () => {
    expect(isCompletedRunBundleDirectoryName('syn-run-a1b2c3d4e5f6')).toBe(true);
    expect(isCompletedRunBundleDirectoryName('syn-run-a1b2c3d4e5f6.staging-34-1784643813659')).toBe(
      false,
    );
    expect(isCompletedRunBundleDirectoryName('.syn-run-a1b2c3d4e5f6.staging-34')).toBe(false);
  });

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
      contentHash: sha256(data),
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
    const fallbackPublished = path.join(root, 'fallback-published');
    const fallbackPublisher = new FilesystemRunBundlePublisher(fallbackPublished, async () => {
      throw Object.assign(new Error('Controlled Windows bind-mount rename failure.'), {
        code: 'EACCES',
      });
    });
    const fallback = await fallbackPublisher.publish(request);
    expect(
      JSON.parse(
        await readFile(path.join(fallbackPublished, fallback.objectKey, 'COMPLETED.json'), 'utf8'),
      ),
    ).toMatchObject({
      manifestContentHash: envelope.contentHash,
      synthetic: true,
    });
    await expect(
      readFile(path.join(fallbackPublished, fallback.objectKey, 'artifact.txt'), 'utf8'),
    ).resolves.toBe('SYNTHETIC - NOT FOR CLINICAL USE');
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
    const canonicalData = { documents: [], synthetic: true };
    const canonicalEnvelope = {
      ...expectedQaEnvelope,
      artifactId: 'syn-artifact-reader-canonical-json',
      artifactType: 'canonical-json',
      contentHash: sha256(canonicalData),
      data: canonicalData,
    } satisfies ArtifactEnvelope<typeof canonicalData>;
    const canonicalBytes = Buffer.from(JSON.stringify(canonicalEnvelope, null, 2));
    const relativeCanonical = 'exports/canonical-json/case.json';
    await mkdir(path.join(local, 'documents', 'pdf'), { recursive: true });
    await mkdir(path.join(local, 'expected'), { recursive: true });
    await mkdir(path.join(local, 'exports', 'canonical-json'), { recursive: true });
    await writeFile(path.join(local, relativePdf), pdfBytes);
    await writeFile(path.join(local, relativeExpectedQa), expectedQaBytes);
    await writeFile(path.join(local, relativeCanonical), canonicalBytes);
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
        {
          artifactId: canonicalEnvelope.artifactId,
          artifactType: canonicalEnvelope.artifactType,
          relativePath: relativeCanonical,
          contentHash: canonicalEnvelope.contentHash,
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
      contentHash: sha256(data),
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
    const canonical = await reader.readArtifact({
      ...scope,
      locator,
      artifactId: canonicalEnvelope.artifactId,
    });
    expect(Buffer.from(canonical.bytes)).toEqual(canonicalBytes);
    expect(canonical.contentType).toBe('application/json; charset=utf-8');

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

  it('indexes atomic CLI bundles as completed local Studio runs without copying them', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'synthetic-cli-index-'));
    temporaryDirectories.push(root);
    const output = path.join(root, 'output', 'runs');
    const scenario = {
      schemaVersion: '1.0',
      scenarioId: 'CLI-LIBRARY-001',
      seed: 17,
      purpose: 'qa-evaluation',
      dataClassification: 'synthetic',
      patient: {
        archetype: 'older-adult-heart-failure-post-hospital',
        ageRange: [76, 84],
        sexAtBirth: 'female',
        complexity: 'high',
      },
      episode: {
        program: 'home-health',
        careSetting: 'home',
        startDate: '2026-07-20',
        durationDays: 30,
      },
      staff: [
        {
          actorId: 'rn-case-manager',
          role: 'registered-nurse',
          documentationStyle: 'concise',
        },
      ],
      documents: {
        vendorProfile: 'generic-post-acute-v1',
        include: ['rn-visit-note'],
      },
      mistakes: [],
      variants: ['positive'],
      outputs: {
        formats: ['pdf'],
        pdf: { watermark: 'SYNTHETIC - NOT FOR CLINICAL USE' },
      },
    } satisfies ScenarioSpecification;
    const scenarioDataHash = sha256(scenario);
    const scenarioEnvelope = {
      schemaVersion: '1.0',
      artifactId: 'syn-artifact-cli-scenario',
      artifactType: 'scenario-specification',
      createdAt: '2026-07-20T12:00:00.000Z',
      contentHash: scenarioDataHash,
      producer: 'synthetic-emr-factory',
      producerVersion: '0.11.0',
      sourceArtifactIds: [],
      configurationHash: 'c'.repeat(64),
      scenarioId: scenario.scenarioId,
      generationSeed: scenario.seed,
      catalogReleaseIds: ['catalog-test'],
      dataClassification: 'synthetic',
      data: scenario,
    } satisfies ArtifactEnvelope<ScenarioSpecification>;
    const runId = 'syn-run-cli-library-test';
    const relativeScenario = 'scenario/source.json';
    const relativePdf = 'documents/pdf/rn-visit-note.pdf';
    const pdf = Buffer.from('%PDF-1.7\nSYNTHETIC - NOT FOR CLINICAL USE\n%%EOF');
    const data = {
      runId,
      scenarioId: scenario.scenarioId,
      variant: 'positive',
      generatedAt: '2026-07-20T12:00:00.000Z',
      synthetic: true,
      watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
      semanticHash: 'a'.repeat(64),
      artifacts: [
        {
          artifactId: scenarioEnvelope.artifactId,
          artifactType: scenarioEnvelope.artifactType,
          relativePath: relativeScenario,
          contentHash: scenarioEnvelope.contentHash,
        },
        {
          artifactId: 'syn-artifact-cli-pdf',
          artifactType: 'pdf',
          relativePath: relativePdf,
          contentHash: createHash('sha256').update(pdf).digest('hex'),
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
    const manifest = {
      schemaVersion: '1.0',
      artifactId: 'syn-artifact-cli-manifest',
      artifactType: 'run-bundle-manifest',
      createdAt: data.generatedAt,
      contentHash: sha256(data),
      producer: 'synthetic-emr-factory',
      producerVersion: '0.11.0',
      sourceArtifactIds: [],
      configurationHash: 'c'.repeat(64),
      scenarioId: scenario.scenarioId,
      generationSeed: scenario.seed,
      catalogReleaseIds: ['catalog-test'],
      dataClassification: 'synthetic',
      data,
    } satisfies ArtifactEnvelope<RunBundleManifest>;
    const directory = path.join(output, scenario.scenarioId, runId);
    await mkdir(path.join(directory, 'scenario'), { recursive: true });
    await mkdir(path.join(directory, 'documents', 'pdf'), { recursive: true });
    await writeFile(path.join(directory, relativeScenario), JSON.stringify(scenarioEnvelope));
    await writeFile(path.join(directory, relativePdf), pdf);
    await writeFile(path.join(directory, 'manifest.json'), JSON.stringify(manifest));

    const scope = {
      tenantId: 'syn-tenant-local',
      workspaceId: 'syn-workspace-default',
    };
    const index = new FilesystemRunBundleIndex(output, scope);
    const runs = new FilesystemIndexedRunRepository(new EmptyRunRepository(), index);
    const campaigns = new FilesystemIndexedCampaignRepository(new EmptyCampaignRepository(), index);
    const [run] = await runs.list(scope);
    expect(run).toMatchObject({
      scenarioId: scenario.scenarioId,
      scenarioContentHash: scenarioDataHash,
      status: 'completed',
      attempt: 0,
    });
    expect(run?.bundleLocators).toHaveLength(1);
    expect(run?.bundleLocators[0]?.objectKey).toBe(`${scenario.scenarioId}/${runId}`);
    expect((await campaigns.get(scope, run!.campaignId))?.scenarios[0]?.scenario).toEqual(scenario);

    const reader = new FilesystemRunBundleReader(output, scope);
    await expect(
      reader.readArtifact({
        ...scope,
        locator: run!.bundleLocators[0]!,
        artifactId: 'syn-artifact-cli-pdf',
      }),
    ).resolves.toMatchObject({ contentType: 'application/pdf' });
    await expect(
      reader.readManifest({
        tenantId: 'syn-tenant-other',
        workspaceId: scope.workspaceId,
        locator: run!.bundleLocators[0]!,
      }),
    ).rejects.toThrow('outside the authenticated scope');
  });
});
