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
  RunBundleLocator,
  RunBundleManifest,
} from '@synthetic-emr/contracts';
import { sha256 } from '@synthetic-emr/domain-kernel';
import {
  RunBundleReader,
  RunBundleFolderOpener,
  RunBundlePublisher,
  type RunBundleArtifactReadResult,
  type RunBundlePublishRequest,
  type RunBundleReadRequest,
} from '@synthetic-emr/provider-contracts';

interface CompletionMarker {
  readonly schemaVersion: '1.0';
  readonly runId: string;
  readonly manifestContentHash: string;
  readonly publishedAt: string;
  readonly totalBytes: number;
  readonly synthetic: true;
  readonly dataClassification: 'synthetic';
}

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
  ['expected-qa-ledger', 'application/json; charset=utf-8'],
]);
const envelopedBrowseableArtifactTypes = new Set(['expected-qa-ledger']);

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

async function markerAt(directory: string): Promise<CompletionMarker | null> {
  try {
    return JSON.parse(
      await readFile(path.join(directory, 'COMPLETED.json'), 'utf8'),
    ) as CompletionMarker;
  } catch {
    return null;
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

export class FilesystemRunBundlePublisher extends RunBundlePublisher {
  public constructor(private readonly publicationRoot: string) {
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
      const marker: CompletionMarker = {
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
        await rename(staging, target);
      } catch (error) {
        const raced = await markerAt(target);
        if (!raced || raced.manifestContentHash !== request.manifestContentHash) throw error;
        await rm(staging, { recursive: true, force: true });
        return this.locator(relativeDirectory, raced);
      }
      return this.locator(relativeDirectory, marker);
    } catch (error) {
      await rm(staging, { recursive: true, force: true });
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

  private locator(relativeDirectory: string, marker: CompletionMarker): RunBundleLocator {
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
  public constructor(private readonly publicationRoot: string) {
    super();
  }

  override async readManifest(
    request: RunBundleReadRequest,
  ): Promise<ArtifactEnvelope<RunBundleManifest>> {
    const directory = this.bundleDirectory(request);
    const marker = await markerAt(directory);
    if (
      !marker ||
      marker.runId !== request.locator.runId ||
      marker.manifestContentHash !== request.locator.manifestContentHash ||
      marker.synthetic !== true ||
      marker.dataClassification !== 'synthetic'
    ) {
      throw new Error(
        'The requested filesystem bundle is not completed or does not match its locator.',
      );
    }
    const manifest = JSON.parse(
      await readFile(path.join(directory, 'manifest.json'), 'utf8'),
    ) as ArtifactEnvelope<RunBundleManifest>;
    if (
      manifest.contentHash !== marker.manifestContentHash ||
      manifest.dataClassification !== 'synthetic' ||
      manifest.data.runId !== marker.runId ||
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
    const directory = this.bundleDirectory(request);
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

  private bundleDirectory(request: RunBundleReadRequest): string {
    const expected = [request.tenantId, request.workspaceId, request.locator.runId]
      .map((value, index) => safeSegment(value, ['tenantId', 'workspaceId', 'runId'][index]!))
      .join('/');
    if (request.locator.objectKey.replaceAll('\\', '/') !== expected) {
      throw new Error('The filesystem bundle locator is outside the authenticated scope.');
    }
    return this.safePath(expected);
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
  ) {
    super();
    this.reader = new FilesystemRunBundleReader(publicationRoot);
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
