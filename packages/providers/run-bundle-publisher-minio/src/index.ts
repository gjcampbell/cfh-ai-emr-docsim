import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

import type {
  ArtifactEnvelope,
  RunBundleCompletionMarker,
  RunBundleLocator,
  RunBundleManifest,
} from '@synthetic-emr/contracts';
import { sha256 } from '@synthetic-emr/domain-kernel';
import {
  RunBundleReader,
  RunBundlePublisher,
  type RunBundleArtifactReadResult,
  type RunBundlePublishRequest,
  type RunBundleReadRequest,
} from '@synthetic-emr/provider-contracts';
import { Client } from 'minio';

export interface MinioRunBundlePublisherOptions {
  readonly endPoint: string;
  readonly port?: number;
  readonly useSSL?: boolean;
  readonly accessKey: string;
  readonly secretKey: string;
  readonly bucket: string;
  readonly region?: string;
}

interface LocalFile {
  readonly absolutePath: string;
  readonly relativePath: string;
  readonly size: number;
  readonly sha256: string;
}

function objectSegment(value: string, label: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)) {
    throw new Error(`${label} is not a safe object-key segment.`);
  }
  return value;
}

async function sha256File(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function localFiles(root: string, current = root): Promise<readonly LocalFile[]> {
  const files: LocalFile[] = [];
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const absolutePath = path.join(current, entry.name);
    if (entry.isDirectory()) files.push(...(await localFiles(root, absolutePath)));
    else if (entry.isFile()) {
      files.push({
        absolutePath,
        relativePath: path.relative(root, absolutePath).replaceAll('\\', '/'),
        size: (await stat(absolutePath)).size,
        sha256: await sha256File(absolutePath),
      });
    }
  }
  return files.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
}

async function streamText(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream)
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

async function streamBytes(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream)
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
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

function artifactContentHashMatches(
  bytes: Uint8Array,
  artifact: {
    readonly artifactId: string;
    readonly artifactType: string;
    readonly contentHash: string;
  },
): boolean {
  if (!envelopedBrowseableArtifactTypes.has(artifact.artifactType)) {
    return createHash('sha256').update(bytes).digest('hex') === artifact.contentHash;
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

function minioClient(options: MinioRunBundlePublisherOptions): Client {
  return new Client({
    endPoint: options.endPoint,
    accessKey: options.accessKey,
    secretKey: options.secretKey,
    ...(options.port === undefined ? {} : { port: options.port }),
    ...(options.useSSL === undefined ? {} : { useSSL: options.useSSL }),
    ...(options.region === undefined ? {} : { region: options.region }),
  });
}

export class MinioRunBundlePublisher extends RunBundlePublisher {
  private readonly client: Client;

  public constructor(private readonly options: MinioRunBundlePublisherOptions) {
    super();
    this.client = minioClient(options);
  }

  override async publish(request: RunBundlePublishRequest): Promise<RunBundleLocator> {
    const manifest = JSON.parse(
      await readFile(path.join(request.localBundleDirectory, 'manifest.json'), 'utf8'),
    ) as ArtifactEnvelope<RunBundleManifest>;
    if (manifest.contentHash !== request.manifestContentHash) {
      throw new Error(
        'The requested manifest hash does not identify the local run bundle manifest.',
      );
    }
    if (
      manifest.dataClassification !== 'synthetic' ||
      manifest.data.synthetic !== true ||
      manifest.data.watermark !== 'SYNTHETIC - NOT FOR CLINICAL USE' ||
      manifest.data.runId !== request.runId
    ) {
      throw new Error('Only correctly labeled synthetic run bundles can be published.');
    }

    await this.ensureBucket();
    const prefix = [request.tenantId, request.workspaceId, request.runId]
      .map((value, index) => objectSegment(value, ['tenantId', 'workspaceId', 'runId'][index]!))
      .join('/');
    const markerKey = `${prefix}/COMPLETED.json`;
    const existing = await this.readMarker(markerKey);
    if (existing) {
      if (existing.manifestContentHash !== request.manifestContentHash) {
        throw new Error('A different bundle is already published for this scoped run identifier.');
      }
      return this.locator(markerKey, existing);
    }

    const files = await localFiles(request.localBundleDirectory);
    for (const file of files) {
      await this.client.putObject(
        this.options.bucket,
        `${prefix}/${file.relativePath}`,
        createReadStream(file.absolutePath),
        file.size,
        {
          'Content-Type': 'application/octet-stream',
          'X-Amz-Meta-Sha256': file.sha256,
          'X-Amz-Meta-Data-Classification': 'synthetic',
        },
      );
    }
    const marker: RunBundleCompletionMarker = {
      schemaVersion: '1.0',
      runId: request.runId,
      manifestContentHash: request.manifestContentHash,
      publishedAt: request.publishedAt,
      totalBytes: files.reduce((sum, file) => sum + file.size, 0),
      objectCount: files.length,
      synthetic: true,
      dataClassification: 'synthetic',
    };
    const markerBytes = Buffer.from(`${JSON.stringify(marker, null, 2)}\n`);
    await this.client.putObject(this.options.bucket, markerKey, markerBytes, markerBytes.length, {
      'Content-Type': 'application/json',
      'X-Amz-Meta-Data-Classification': 'synthetic',
    });
    return this.locator(markerKey, marker);
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    try {
      await this.ensureBucket();
      return { healthy: true, detail: `MinIO bucket ${this.options.bucket} is accessible.` };
    } catch (error) {
      return { healthy: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  private async ensureBucket(): Promise<void> {
    if (!(await this.client.bucketExists(this.options.bucket))) {
      await this.client.makeBucket(this.options.bucket, this.options.region ?? 'us-east-1');
    }
  }

  private async readMarker(objectKey: string): Promise<RunBundleCompletionMarker | null> {
    try {
      return JSON.parse(
        await streamText(await this.client.getObject(this.options.bucket, objectKey)),
      ) as RunBundleCompletionMarker;
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        ['NoSuchKey', 'NotFound'].includes(String(error.code))
      ) {
        return null;
      }
      throw error;
    }
  }

  private locator(objectKey: string, marker: RunBundleCompletionMarker): RunBundleLocator {
    return {
      runId: marker.runId,
      artifactUri: `s3://${this.options.bucket}/${objectKey.slice(0, -'/COMPLETED.json'.length)}`,
      objectKey,
      totalBytes: marker.totalBytes,
      manifestContentHash: marker.manifestContentHash,
      publishedAt: marker.publishedAt,
      synthetic: true,
      dataClassification: 'synthetic',
    };
  }
}

export class MinioRunBundleReader extends RunBundleReader {
  private readonly client: Client;

  public constructor(private readonly options: MinioRunBundlePublisherOptions) {
    super();
    this.client = minioClient(options);
  }

  override async readManifest(
    request: RunBundleReadRequest,
  ): Promise<ArtifactEnvelope<RunBundleManifest>> {
    const prefix = this.bundlePrefix(request);
    const marker = JSON.parse(
      await streamText(
        await this.client.getObject(this.options.bucket, `${prefix}/COMPLETED.json`),
      ),
    ) as RunBundleCompletionMarker;
    if (
      marker.runId !== request.locator.runId ||
      marker.manifestContentHash !== request.locator.manifestContentHash ||
      marker.synthetic !== true ||
      marker.dataClassification !== 'synthetic'
    ) {
      throw new Error('The requested MinIO bundle is not completed or does not match its locator.');
    }
    const manifest = JSON.parse(
      await streamText(await this.client.getObject(this.options.bucket, `${prefix}/manifest.json`)),
    ) as ArtifactEnvelope<RunBundleManifest>;
    if (
      manifest.contentHash !== marker.manifestContentHash ||
      manifest.dataClassification !== 'synthetic' ||
      manifest.data.runId !== marker.runId ||
      manifest.data.synthetic !== true ||
      manifest.data.watermark !== 'SYNTHETIC - NOT FOR CLINICAL USE'
    ) {
      throw new Error('The completed MinIO bundle manifest failed identity checks.');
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
    const relativePath = artifact.relativePath.replaceAll('\\', '/');
    if (
      relativePath.startsWith('/') ||
      relativePath.split('/').some((segment) => !segment || segment === '.' || segment === '..')
    ) {
      throw new Error('The requested bundle artifact path is unsafe.');
    }
    const bytes = await streamBytes(
      await this.client.getObject(
        this.options.bucket,
        `${this.bundlePrefix(request)}/${relativePath}`,
      ),
    );
    if (!artifactContentHashMatches(bytes, artifact)) {
      throw new Error('The requested bundle artifact failed its content-hash check.');
    }
    return {
      artifactId: artifact.artifactId,
      relativePath,
      contentHash: artifact.contentHash,
      contentType,
      bytes,
    };
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    try {
      const exists = await this.client.bucketExists(this.options.bucket);
      return {
        healthy: exists,
        detail: exists
          ? `MinIO bucket ${this.options.bucket} is accessible.`
          : `MinIO bucket ${this.options.bucket} does not exist.`,
      };
    } catch (error) {
      return { healthy: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  private bundlePrefix(request: RunBundleReadRequest): string {
    const prefix = [request.tenantId, request.workspaceId, request.locator.runId]
      .map((value, index) => objectSegment(value, ['tenantId', 'workspaceId', 'runId'][index]!))
      .join('/');
    if (request.locator.objectKey !== `${prefix}/COMPLETED.json`) {
      throw new Error('The MinIO bundle locator is outside the authenticated scope.');
    }
    return prefix;
  }
}
