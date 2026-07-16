import {
  access,
  cp,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';

import type {
  ArtifactEnvelope,
  RunBundleLocator,
  RunBundleManifest,
} from '@synthetic-emr/contracts';
import {
  RunBundlePublisher,
  type RunBundlePublishRequest,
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
