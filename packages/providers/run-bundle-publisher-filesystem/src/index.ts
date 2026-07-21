import {
  access,
  cp,
  mkdir,
  readFile,
  realpath,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

import type {
  ArtifactEnvelope,
  CampaignPlan,
  GenerationRunRecord,
  RunBundleCompletionMarker,
  RunBundleLocator,
  RunBundleManifest,
  ScenarioSpecification,
  ScenarioVariant,
} from '@synthetic-emr/contracts';
import { sha256, syntheticId } from '@synthetic-emr/domain-kernel';
import {
  CampaignRepository,
  RunBundleReader,
  RunBundleFolderOpener,
  RunBundlePublisher,
  RunRepository,
  type RunBundleArtifactReadResult,
  type RunBundlePublishRequest,
  type RunBundleReadRequest,
  type TenantWorkspaceScope,
} from '@synthetic-emr/provider-contracts';

async function directoryBytes(directory: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) total += await directoryBytes(target);
    else if (entry.isFile()) total += (await stat(target)).size;
  }
  return total;
}

function safeSegment(value: string, label: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)) {
    throw new Error(`${label} is not a safe publication path segment.`);
  }
  return value;
}

const browseableArtifactTypes = new Map([
  ['pdf', 'application/pdf'],
  ['image-only-pdf', 'application/pdf'],
  ['page-image-png', 'image/png'],
  ['overlay-image-png', 'image/png'],
  ['degraded-image-jpeg', 'image/jpeg'],
  ['canonical-json', 'application/json; charset=utf-8'],
  ['document-ast', 'application/json; charset=utf-8'],
  ['vendor-document-presentation', 'application/json; charset=utf-8'],
  ['fhir-r4-document-bundle', 'application/json; charset=utf-8'],
  ['ccda-document-export', 'application/json; charset=utf-8'],
  ['ccda-xml', 'application/xml; charset=utf-8'],
  ['expected-qa-ledger', 'application/json; charset=utf-8'],
]);
const envelopedBrowseableArtifactTypes = new Set([
  'canonical-json',
  'document-ast',
  'vendor-document-presentation',
  'fhir-r4-document-bundle',
  'ccda-document-export',
  'expected-qa-ledger',
]);

function rawSha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function artifactContentHashMatches(
  bytes: Uint8Array,
  artifact: {
    readonly artifactId: string;
    readonly artifactType: string;
    readonly contentHash: string;
  },
): boolean {
  if (!envelopedBrowseableArtifactTypes.has(artifact.artifactType)) {
    return rawSha256(bytes) === artifact.contentHash;
  }
  try {
    const envelope = JSON.parse(Buffer.from(bytes).toString('utf8')) as ArtifactEnvelope<unknown>;
    return (
      envelope.schemaVersion === '1.0' &&
      envelope.artifactId === artifact.artifactId &&
      envelope.artifactType === artifact.artifactType &&
      envelope.dataClassification === 'synthetic' &&
      envelope.contentHash === artifact.contentHash &&
      sha256(envelope.data) === envelope.contentHash
    );
  } catch {
    return false;
  }
}

async function markerAt(directory: string): Promise<RunBundleCompletionMarker | null> {
  try {
    return JSON.parse(
      await readFile(path.join(directory, 'COMPLETED.json'), 'utf8'),
    ) as RunBundleCompletionMarker;
  } catch {
    return null;
  }
}

interface IndexedBundle {
  readonly envelope: ArtifactEnvelope<RunBundleManifest>;
  readonly locator: RunBundleLocator;
  readonly scenario: ScenarioSpecification;
  readonly scenarioContentHash: string;
}

interface FilesystemIndexSnapshot {
  readonly campaigns: readonly CampaignPlan[];
  readonly runs: readonly GenerationRunRecord[];
}

const variantOrder: readonly ScenarioVariant[] = [
  'base',
  'positive',
  'matched-negative',
  'repaired',
  'incomplete-packet',
  'historical-distractor',
  'source-authority',
];

function variantRank(variant: ScenarioVariant): number {
  const legacyRank = variantOrder.indexOf(variant);
  if (variant === 'base') return 0;
  return legacyRank >= 0 ? legacyRank + 10 : 1;
}

function sameScope(left: TenantWorkspaceScope, right: TenantWorkspaceScope): boolean {
  return left.tenantId === right.tenantId && left.workspaceId === right.workspaceId;
}

export function isCompletedRunBundleDirectoryName(name: string): boolean {
  return (
    /^syn-run-[A-Za-z0-9._-]+$/.test(name) && !name.startsWith('.') && !name.includes('.staging-')
  );
}

function outputFormats(
  manifest: RunBundleManifest,
): CampaignPlan['scenarios'][number]['outputFormats'] {
  const artifactTypes = new Set(manifest.artifacts.map((artifact) => artifact.artifactType));
  return [
    ...(artifactTypes.has('ccda-xml') ? (['c-cda'] as const) : []),
    ...(artifactTypes.has('canonical-json') ? (['canonical-json'] as const) : []),
    ...(artifactTypes.has('dicom') ? (['dicom'] as const) : []),
    ...(artifactTypes.has('expected-qa-ledger') ? (['expected-qa-ledger'] as const) : []),
    ...(artifactTypes.has('fhir-r4-document-bundle') ? (['fhir-r4'] as const) : []),
    ...(artifactTypes.has('page-image-png') ? (['page-images'] as const) : []),
    ...(artifactTypes.has('pdf') ? (['pdf'] as const) : []),
    ...(artifactTypes.has('degraded-image-jpeg') || artifactTypes.has('image-only-pdf')
      ? (['scanner-artifacts'] as const)
      : []),
  ];
}

/**
 * Discovers atomically completed CLI bundles and filesystem-published service bundles below one
 * output root. Unscoped CLI paths are exposed only to the explicitly configured local scope.
 */
export class FilesystemRunBundleIndex {
  private readonly bundleCache = new Map<
    string,
    { readonly manifestModifiedAt: number; readonly bundle: IndexedBundle }
  >();
  private cachedSnapshot: FilesystemIndexSnapshot | null = null;
  private cachedUntil = 0;

  public constructor(
    private readonly repositoryRoot: string,
    private readonly localScope: TenantWorkspaceScope,
    private readonly cacheMilliseconds = 2_000,
  ) {}

  async snapshot(scope: TenantWorkspaceScope): Promise<FilesystemIndexSnapshot> {
    if (!sameScope(scope, this.localScope)) return { campaigns: [], runs: [] };
    if (this.cachedSnapshot && Date.now() < this.cachedUntil) return this.cachedSnapshot;
    const bundles = await this.bundles(scope);
    const grouped = new Map<string, IndexedBundle[]>();
    for (const bundle of bundles) {
      const groupKey = sha256({
        scenarioContentHash: bundle.scenarioContentHash,
        configurationHash: bundle.envelope.configurationHash,
        producerVersion: bundle.envelope.producerVersion,
      });
      grouped.set(groupKey, [...(grouped.get(groupKey) ?? []), bundle]);
    }
    const campaigns: CampaignPlan[] = [];
    const runs: GenerationRunRecord[] = [];
    for (const [groupKey, candidates] of grouped) {
      const ordered = [...candidates].sort(
        (left, right) =>
          variantRank(left.envelope.data.variant) - variantRank(right.envelope.data.variant) ||
          left.envelope.data.variant.localeCompare(right.envelope.data.variant),
      );
      const first = ordered[0]!;
      const variants = ordered.map((bundle) => bundle.envelope.data.variant);
      const publishedAt = ordered
        .map((bundle) => bundle.locator.publishedAt)
        .sort()
        .at(-1)!;
      const campaignId = syntheticId('campaign', { source: 'filesystem', groupKey });
      const workItemId = syntheticId('work-item', { source: 'filesystem', groupKey });
      const generationRunRecordId = syntheticId('generation-run-record', {
        source: 'filesystem',
        groupKey,
      });
      const idempotencyKey = sha256({ source: 'filesystem', groupKey });
      const planScenario = {
        workItemId,
        scenarioId: first.scenario.scenarioId,
        scenarioContentHash: first.scenarioContentHash,
        scenario: first.scenario,
        variants,
        outputFormats: outputFormats(first.envelope.data),
        priority: 0,
        idempotencyKey,
      } satisfies CampaignPlan['scenarios'][number];
      const requestContentHash = sha256({ source: 'filesystem', scenario: first.scenario });
      const campaign = {
        schemaVersion: '1.0',
        campaignId,
        ...scope,
        createdAt: publishedAt,
        createdBy: 'syn-user-filesystem',
        requestIdempotencyKey: `filesystem:${groupKey}`,
        status: 'planned',
        dataClassification: 'synthetic',
        maximumConcurrency: 1,
        scenarios: [planScenario],
        requestContentHash,
        planContentHash: sha256({
          campaignId,
          scope,
          planScenario,
          requestContentHash,
        }),
      } satisfies CampaignPlan;
      campaigns.push(campaign);
      runs.push({
        schemaVersion: '1.0',
        generationRunRecordId,
        campaignId,
        workItemId,
        ...scope,
        scenarioId: first.scenario.scenarioId,
        scenarioContentHash: first.scenarioContentHash,
        status: 'completed',
        requestedAt: publishedAt,
        startedAt: publishedAt,
        completedAt: publishedAt,
        attempt: 0,
        bundleLocators: ordered.map((bundle) => bundle.locator),
        lastError: null,
      });
    }
    this.cachedSnapshot = {
      campaigns: campaigns.sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
      runs: runs.sort((left, right) => right.requestedAt.localeCompare(left.requestedAt)),
    };
    this.cachedUntil = Date.now() + this.cacheMilliseconds;
    return this.cachedSnapshot;
  }

  private async bundles(scope: TenantWorkspaceScope): Promise<readonly IndexedBundle[]> {
    await mkdir(this.repositoryRoot, { recursive: true });
    const candidates: {
      readonly directory: string;
      readonly objectKey: string;
      readonly scoped: boolean;
    }[] = [];
    for (const first of await readdir(this.repositoryRoot, { withFileTypes: true })) {
      if (!first.isDirectory()) continue;
      if (first.name.startsWith('syn-tenant-')) {
        if (first.name !== scope.tenantId) continue;
        const workspaceDirectory = path.join(this.repositoryRoot, first.name, scope.workspaceId);
        let runEntries;
        try {
          runEntries = await readdir(workspaceDirectory, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const run of runEntries) {
          if (!run.isDirectory() || !isCompletedRunBundleDirectoryName(run.name)) continue;
          candidates.push({
            directory: path.join(workspaceDirectory, run.name),
            objectKey: [scope.tenantId, scope.workspaceId, run.name].join('/'),
            scoped: true,
          });
        }
        continue;
      }
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(first.name)) continue;
      const scenarioDirectory = path.join(this.repositoryRoot, first.name);
      for (const run of await readdir(scenarioDirectory, { withFileTypes: true })) {
        if (!run.isDirectory() || !isCompletedRunBundleDirectoryName(run.name)) continue;
        candidates.push({
          directory: path.join(scenarioDirectory, run.name),
          objectKey: [first.name, run.name].join('/'),
          scoped: false,
        });
      }
    }
    const results = await Promise.all(
      candidates.map((candidate) => this.indexedBundle(candidate).catch(() => null)),
    );
    return results.filter((candidate): candidate is IndexedBundle => candidate !== null);
  }

  private async indexedBundle(candidate: {
    readonly directory: string;
    readonly objectKey: string;
    readonly scoped: boolean;
  }): Promise<IndexedBundle | null> {
    const manifestPath = path.join(candidate.directory, 'manifest.json');
    const manifestStat = await stat(manifestPath);
    const cached = this.bundleCache.get(candidate.objectKey);
    if (cached?.manifestModifiedAt === manifestStat.mtimeMs) return cached.bundle;
    const envelope = JSON.parse(
      await readFile(manifestPath, 'utf8'),
    ) as ArtifactEnvelope<RunBundleManifest>;
    if (
      envelope.schemaVersion !== '1.0' ||
      envelope.artifactType !== 'run-bundle-manifest' ||
      envelope.dataClassification !== 'synthetic' ||
      sha256(envelope.data) !== envelope.contentHash ||
      envelope.data.synthetic !== true ||
      envelope.data.watermark !== 'SYNTHETIC - NOT FOR CLINICAL USE' ||
      envelope.data.runId !== path.basename(candidate.directory)
    ) {
      return null;
    }
    const marker = await markerAt(candidate.directory);
    if (
      candidate.scoped &&
      (!marker ||
        marker.runId !== envelope.data.runId ||
        marker.manifestContentHash !== envelope.contentHash ||
        marker.synthetic !== true ||
        marker.dataClassification !== 'synthetic')
    ) {
      return null;
    }
    const sourceArtifact = envelope.data.artifacts.find(
      (artifact) => artifact.artifactType === 'scenario-specification',
    );
    if (!sourceArtifact) return null;
    const sourcePath = path.resolve(candidate.directory, sourceArtifact.relativePath);
    const resolvedDirectory = await realpath(candidate.directory);
    const resolvedSource = await realpath(sourcePath);
    if (!resolvedSource.startsWith(`${resolvedDirectory}${path.sep}`)) return null;
    const sourceEnvelope = JSON.parse(
      await readFile(resolvedSource, 'utf8'),
    ) as ArtifactEnvelope<ScenarioSpecification>;
    if (
      sourceEnvelope.artifactId !== sourceArtifact.artifactId ||
      sourceEnvelope.artifactType !== 'scenario-specification' ||
      sourceEnvelope.contentHash !== sourceArtifact.contentHash ||
      sourceEnvelope.dataClassification !== 'synthetic' ||
      sha256(sourceEnvelope.data) !== sourceEnvelope.contentHash ||
      sourceEnvelope.data.scenarioId !== envelope.data.scenarioId
    ) {
      return null;
    }
    const locator: RunBundleLocator = {
      runId: envelope.data.runId,
      artifactUri: `file://${candidate.directory.replaceAll('\\', '/')}`,
      objectKey: candidate.objectKey,
      totalBytes: marker?.totalBytes ?? (await directoryBytes(candidate.directory)),
      manifestContentHash: envelope.contentHash,
      publishedAt: marker?.publishedAt ?? manifestStat.mtime.toISOString(),
      synthetic: true,
      dataClassification: 'synthetic',
    };
    const bundle = {
      envelope,
      locator,
      scenario: sourceEnvelope.data,
      scenarioContentHash: sha256(sourceEnvelope.data),
    } satisfies IndexedBundle;
    this.bundleCache.set(candidate.objectKey, {
      manifestModifiedAt: manifestStat.mtimeMs,
      bundle,
    });
    return bundle;
  }
}

export class FilesystemIndexedRunRepository extends RunRepository {
  public constructor(
    private readonly primary: RunRepository,
    private readonly index: FilesystemRunBundleIndex,
  ) {
    super();
  }

  override async save(record: GenerationRunRecord): Promise<void> {
    await this.primary.save(record);
  }

  override async get(
    scope: TenantWorkspaceScope,
    generationRunRecordId: string,
  ): Promise<GenerationRunRecord | null> {
    const view = await this.repositoryView(scope);
    return (
      [...view.primary, ...view.indexed].find(
        (run) => run.generationRunRecordId === generationRunRecordId,
      ) ?? null
    );
  }

  override async listForCampaign(
    scope: TenantWorkspaceScope,
    campaignId: string,
  ): Promise<readonly GenerationRunRecord[]> {
    const view = await this.repositoryView(scope);
    return [...view.primary, ...view.indexed].filter((run) => run.campaignId === campaignId);
  }

  override async list(scope: TenantWorkspaceScope): Promise<readonly GenerationRunRecord[]> {
    const view = await this.repositoryView(scope);
    return [...view.primary, ...view.indexed].sort((left, right) =>
      right.requestedAt.localeCompare(left.requestedAt),
    );
  }

  private async repositoryView(scope: TenantWorkspaceScope): Promise<{
    readonly primary: readonly GenerationRunRecord[];
    readonly indexed: readonly GenerationRunRecord[];
  }> {
    const [rawPrimary, snapshot] = await Promise.all([
      this.primary.list(scope),
      this.index.snapshot(scope),
    ]);
    const availableLocators = new Map(
      snapshot.runs.flatMap((run) =>
        run.bundleLocators.map((locator) => [locator.runId, locator] as const),
      ),
    );
    const primary = rawPrimary.map((run) => ({
      ...run,
      bundleLocators: run.bundleLocators.flatMap((locator) => {
        const available = availableLocators.get(locator.runId);
        return available && available.manifestContentHash === locator.manifestContentHash
          ? [available]
          : [];
      }),
    }));
    const representedRunIds = new Set(
      primary.flatMap((run) => run.bundleLocators.map((locator) => locator.runId)),
    );
    const indexed = snapshot.runs.flatMap((run) => {
      const bundleLocators = run.bundleLocators.filter(
        (locator) => !representedRunIds.has(locator.runId),
      );
      return bundleLocators.length ? [{ ...run, bundleLocators }] : [];
    });
    return { primary, indexed };
  }
}

export class FilesystemIndexedCampaignRepository extends CampaignRepository {
  public constructor(
    private readonly primary: CampaignRepository,
    private readonly index: FilesystemRunBundleIndex,
  ) {
    super();
  }

  override async save(plan: CampaignPlan): Promise<void> {
    await this.primary.save(plan);
  }

  override async get(
    scope: TenantWorkspaceScope,
    campaignId: string,
  ): Promise<CampaignPlan | null> {
    return (
      (await this.primary.get(scope, campaignId)) ??
      (await this.index.snapshot(scope)).campaigns.find(
        (campaign) => campaign.campaignId === campaignId,
      ) ??
      null
    );
  }

  override async list(scope: TenantWorkspaceScope): Promise<readonly CampaignPlan[]> {
    const primary = await this.primary.list(scope);
    const primaryIds = new Set(primary.map((campaign) => campaign.campaignId));
    return [
      ...primary,
      ...(await this.index.snapshot(scope)).campaigns.filter(
        (campaign) => !primaryIds.has(campaign.campaignId),
      ),
    ].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }
}

async function assertPublishable(request: RunBundlePublishRequest): Promise<void> {
  const manifest = JSON.parse(
    await readFile(path.join(request.localBundleDirectory, 'manifest.json'), 'utf8'),
  ) as ArtifactEnvelope<RunBundleManifest>;
  if (manifest.contentHash !== request.manifestContentHash) {
    throw new Error('The requested manifest hash does not identify the local run bundle manifest.');
  }
  if (
    manifest.dataClassification !== 'synthetic' ||
    manifest.data.synthetic !== true ||
    manifest.data.watermark !== 'SYNTHETIC - NOT FOR CLINICAL USE' ||
    manifest.data.runId !== request.runId
  ) {
    throw new Error('Only correctly labeled synthetic run bundles can be published.');
  }
}

type DirectoryRename = (source: string, target: string) => Promise<void>;

function requiresCompletionMarkerFallback(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === 'EACCES' || code === 'EPERM' || code === 'EXDEV';
}

export class FilesystemRunBundlePublisher extends RunBundlePublisher {
  public constructor(
    private readonly publicationRoot: string,
    private readonly renameDirectory: DirectoryRename = rename,
  ) {
    super();
  }

  override async publish(request: RunBundlePublishRequest): Promise<RunBundleLocator> {
    await assertPublishable(request);
    const relativeDirectory = path.join(
      safeSegment(request.tenantId, 'tenantId'),
      safeSegment(request.workspaceId, 'workspaceId'),
      safeSegment(request.runId, 'runId'),
    );
    const target = this.safePath(relativeDirectory);
    const existing = await markerAt(target);
    if (existing) {
      if (existing.manifestContentHash !== request.manifestContentHash) {
        throw new Error('A different bundle is already published for this scoped run identifier.');
      }
      return this.locator(relativeDirectory, existing);
    }

    await rm(target, { recursive: true, force: true });
    await mkdir(path.dirname(target), { recursive: true });
    const staging = this.safePath(`${relativeDirectory}.staging-${process.pid}-${Date.now()}`);
    await rm(staging, { recursive: true, force: true });
    try {
      await cp(request.localBundleDirectory, staging, {
        recursive: true,
        force: false,
        errorOnExist: true,
      });
      const totalBytes = await directoryBytes(staging);
      const marker: RunBundleCompletionMarker = {
        schemaVersion: '1.0',
        runId: request.runId,
        manifestContentHash: request.manifestContentHash,
        publishedAt: request.publishedAt,
        totalBytes,
        synthetic: true,
        dataClassification: 'synthetic',
      };
      await writeFile(path.join(staging, 'COMPLETED.json'), `${JSON.stringify(marker, null, 2)}\n`);
      try {
        await this.renameDirectory(staging, target);
      } catch (error) {
        const raced = await markerAt(target);
        if (raced) {
          if (raced.manifestContentHash !== request.manifestContentHash) {
            throw new Error(
              'A different bundle is already published for this scoped run identifier.',
            );
          }
          await rm(staging, { recursive: true, force: true });
          return this.locator(relativeDirectory, raced);
        }
        if (!requiresCompletionMarkerFallback(error)) throw error;
        await this.publishWithCompletionMarker(staging, target, marker);
      }
      return this.locator(relativeDirectory, marker);
    } catch (error) {
      await rm(staging, { recursive: true, force: true });
      throw error;
    }
  }

  private async publishWithCompletionMarker(
    staging: string,
    target: string,
    marker: RunBundleCompletionMarker,
  ): Promise<void> {
    await rm(target, { recursive: true, force: true });
    try {
      await cp(staging, target, {
        recursive: true,
        force: false,
        errorOnExist: true,
        filter: (source) => path.basename(source) !== 'COMPLETED.json',
      });
      await writeFile(path.join(target, 'COMPLETED.json'), `${JSON.stringify(marker, null, 2)}\n`, {
        flag: 'wx',
      });
      await rm(staging, { recursive: true, force: true });
    } catch (error) {
      const completed = await markerAt(target);
      if (completed?.manifestContentHash === marker.manifestContentHash) {
        await rm(staging, { recursive: true, force: true });
        return;
      }
      if (!completed) await rm(target, { recursive: true, force: true });
      throw error;
    }
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    try {
      await mkdir(this.safePath('.health'), { recursive: true });
      await access(this.safePath('.health'));
      return { healthy: true, detail: 'Filesystem publication root is accessible.' };
    } catch (error) {
      return { healthy: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  private safePath(relativePath: string): string {
    const root = path.resolve(this.publicationRoot);
    const target = path.resolve(root, relativePath);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
      throw new Error('Publication path escapes the configured root.');
    }
    return target;
  }

  private locator(relativeDirectory: string, marker: RunBundleCompletionMarker): RunBundleLocator {
    const directory = this.safePath(relativeDirectory);
    return {
      runId: marker.runId,
      artifactUri: `file://${directory.replaceAll('\\', '/')}`,
      objectKey: relativeDirectory.replaceAll('\\', '/'),
      totalBytes: marker.totalBytes,
      manifestContentHash: marker.manifestContentHash,
      publishedAt: marker.publishedAt,
      synthetic: true,
      dataClassification: 'synthetic',
    };
  }
}

export class FilesystemRunBundleReader extends RunBundleReader {
  public constructor(
    private readonly publicationRoot: string,
    private readonly localScope?: TenantWorkspaceScope,
  ) {
    super();
  }

  override async readManifest(
    request: RunBundleReadRequest,
  ): Promise<ArtifactEnvelope<RunBundleManifest>> {
    const { directory, completionMarkerRequired } = this.bundleLocation(request);
    const marker = await markerAt(directory);
    if (
      (completionMarkerRequired && !marker) ||
      (marker !== null &&
        (marker.runId !== request.locator.runId ||
          marker.manifestContentHash !== request.locator.manifestContentHash ||
          marker.synthetic !== true ||
          marker.dataClassification !== 'synthetic'))
    ) {
      throw new Error(
        'The requested filesystem bundle is not completed or does not match its locator.',
      );
    }
    const manifest = JSON.parse(
      await readFile(path.join(directory, 'manifest.json'), 'utf8'),
    ) as ArtifactEnvelope<RunBundleManifest>;
    if (
      manifest.contentHash !== request.locator.manifestContentHash ||
      sha256(manifest.data) !== manifest.contentHash ||
      manifest.dataClassification !== 'synthetic' ||
      manifest.data.runId !== request.locator.runId ||
      manifest.data.synthetic !== true ||
      manifest.data.watermark !== 'SYNTHETIC - NOT FOR CLINICAL USE'
    ) {
      throw new Error('The completed filesystem bundle manifest failed identity checks.');
    }
    return manifest;
  }

  override async readArtifact(
    request: RunBundleReadRequest & { readonly artifactId: string },
  ): Promise<RunBundleArtifactReadResult> {
    const manifest = await this.readManifest(request);
    const artifact = manifest.data.artifacts.find(
      (candidate) => candidate.artifactId === request.artifactId,
    );
    if (!artifact)
      throw new Error('The requested artifact is not declared by the bundle manifest.');
    const contentType = browseableArtifactTypes.get(artifact.artifactType);
    if (!contentType) throw new Error('The requested artifact type is not browser-previewable.');
    const directory = this.bundleLocation(request).directory;
    const target = path.resolve(directory, artifact.relativePath);
    if (!target.startsWith(`${directory}${path.sep}`)) {
      throw new Error('The requested bundle artifact path escapes the completed bundle.');
    }
    const [resolvedDirectory, resolvedTarget] = await Promise.all([
      realpath(directory),
      realpath(target),
    ]);
    if (!resolvedTarget.startsWith(`${resolvedDirectory}${path.sep}`)) {
      throw new Error('The requested bundle artifact resolves outside the completed bundle.');
    }
    const bytes = await readFile(resolvedTarget);
    if (!artifactContentHashMatches(bytes, artifact)) {
      throw new Error('The requested bundle artifact failed its content-hash check.');
    }
    return {
      artifactId: artifact.artifactId,
      relativePath: artifact.relativePath,
      contentHash: artifact.contentHash,
      contentType,
      bytes,
    };
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    try {
      await access(this.safePath('.'));
      return { healthy: true, detail: 'Filesystem bundle reader root is accessible.' };
    } catch (error) {
      return { healthy: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  private bundleLocation(request: RunBundleReadRequest): {
    readonly directory: string;
    readonly completionMarkerRequired: boolean;
  } {
    const expected = [request.tenantId, request.workspaceId, request.locator.runId]
      .map((value, index) => safeSegment(value, ['tenantId', 'workspaceId', 'runId'][index]!))
      .join('/');
    const objectKey = request.locator.objectKey.replaceAll('\\', '/');
    if (objectKey === expected) {
      return { directory: this.safePath(expected), completionMarkerRequired: true };
    }
    const segments = objectKey.split('/');
    if (
      !this.localScope ||
      !sameScope(request, this.localScope) ||
      segments.length !== 2 ||
      safeSegment(segments[0]!, 'scenarioId') !== segments[0] ||
      safeSegment(segments[1]!, 'runId') !== request.locator.runId
    ) {
      throw new Error('The filesystem bundle locator is outside the authenticated scope.');
    }
    return { directory: this.safePath(objectKey), completionMarkerRequired: false };
  }

  private safePath(relativePath: string): string {
    const root = path.resolve(this.publicationRoot);
    const target = path.resolve(root, relativePath);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
      throw new Error('Publication path escapes the configured root.');
    }
    return target;
  }
}

export class FilesystemRunBundleFolderOpener extends RunBundleFolderOpener {
  private readonly reader: FilesystemRunBundleReader;

  public constructor(
    private readonly publicationRoot: string,
    private readonly revealDirectory: (directory: string) => void | Promise<void>,
    localScope?: TenantWorkspaceScope,
  ) {
    super();
    this.reader = new FilesystemRunBundleReader(publicationRoot, localScope);
  }

  override async open(request: RunBundleReadRequest): Promise<void> {
    const manifest = await this.reader.readManifest(request);
    const documentDirectories = [
      ...new Set(
        manifest.data.artifacts
          .filter((artifact) => artifact.artifactType === 'pdf')
          .map((artifact) => path.dirname(artifact.relativePath)),
      ),
    ];
    if (documentDirectories.length === 0) {
      throw new Error('The completed bundle does not contain a PDF document folder.');
    }
    if (documentDirectories.length > 1) {
      throw new Error('The completed bundle declares PDF documents in more than one folder.');
    }

    const root = path.resolve(this.publicationRoot);
    const bundleDirectory = path.resolve(root, request.locator.objectKey);
    if (!bundleDirectory.startsWith(`${root}${path.sep}`)) {
      throw new Error('The filesystem bundle locator is outside the publication root.');
    }
    const target = path.resolve(bundleDirectory, documentDirectories[0]!);
    if (!target.startsWith(`${bundleDirectory}${path.sep}`)) {
      throw new Error('The PDF document folder escapes the completed bundle.');
    }
    const [resolvedBundle, resolvedTarget] = await Promise.all([
      realpath(bundleDirectory),
      realpath(target),
    ]);
    if (!resolvedTarget.startsWith(`${resolvedBundle}${path.sep}`)) {
      throw new Error('The PDF document folder resolves outside the completed bundle.');
    }
    await this.revealDirectory(resolvedTarget);
  }
}
