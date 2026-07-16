#!/usr/bin/env node
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { loadConfiguration, loadServiceSecrets } from '@synthetic-emr/configuration';
import { composeGenerationApplication } from '@synthetic-emr/generator-cli';
import { OtlpHttpTelemetryProvider } from '@synthetic-emr/observability-opentelemetry';
import { createPostgresServiceProviders } from '@synthetic-emr/persistence-postgres';
import { GenerationWorkCoordinator } from '@synthetic-emr/productization';
import { FilesystemRunBundlePublisher } from '@synthetic-emr/run-bundle-publisher-filesystem';
import { MinioRunBundlePublisher } from '@synthetic-emr/run-bundle-publisher-minio';
import { SchemaRegistry } from '@synthetic-emr/schema-registry';

import { executeOne } from './worker.js';

function required(value: string | null, name: string): string {
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

async function delay(milliseconds: number, signal: AbortSignal): Promise<void> {
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, milliseconds);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

export async function main(): Promise<void> {
  const repositoryRoot = process.cwd();
  const configuration = await loadConfiguration(repositoryRoot);
  if (!configuration.service.enabled) throw new Error('Service mode is disabled.');
  if (configuration.service.persistence.provider !== 'postgres') {
    throw new Error('The standalone worker requires shared PostgreSQL service state.');
  }
  const secrets = await loadServiceSecrets(configuration);
  const state = createPostgresServiceProviders(
    required(secrets.postgresConnectionString, 'PostgreSQL connection string secret'),
  );
  const telemetry =
    configuration.service.telemetry.provider === 'opentelemetry'
      ? new OtlpHttpTelemetryProvider(
          required(configuration.service.telemetry.otlpEndpoint, 'OTLP endpoint'),
          'synthetic-emr-generator-worker',
        )
      : (() => {
          throw new Error('The standalone worker requires the OpenTelemetry service provider.');
        })();
  const schemas = await SchemaRegistry.load(repositoryRoot);
  const outputRootDirectory = path.resolve(
    repositoryRoot,
    configuration.service.worker.scratchRootDirectory,
    configuration.service.tenancy.defaultTenantId,
    configuration.service.tenancy.defaultWorkspaceId,
    'runs',
  );
  const workerConfiguration = {
    ...configuration,
    output: { ...configuration.output, rootDirectory: outputRootDirectory },
  };
  const application = await composeGenerationApplication(
    repositoryRoot,
    workerConfiguration,
    schemas,
  );
  const publication = configuration.service.bundlePublication;
  const publisher =
    publication.provider === 'minio'
      ? (() => {
          const endpoint = new URL(required(publication.endpoint, 'MinIO endpoint'));
          return new MinioRunBundlePublisher({
            endPoint: endpoint.hostname,
            port: endpoint.port ? Number(endpoint.port) : endpoint.protocol === 'https:' ? 443 : 80,
            useSSL: endpoint.protocol === 'https:',
            accessKey: required(secrets.minioAccessKey, 'MinIO access key secret'),
            secretKey: required(secrets.minioSecretKey, 'MinIO secret key secret'),
            bucket: publication.bucket,
          });
        })()
      : new FilesystemRunBundlePublisher(
          path.resolve(
            repositoryRoot,
            configuration.service.worker.scratchRootDirectory,
            'published',
          ),
        );
  const coordinator = new GenerationWorkCoordinator(state.queue, state.runs, telemetry, schemas);
  const abort = new AbortController();
  const stop = (): void => abort.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const workerBaseId = `syn-worker-${process.pid}`;
  try {
    while (!abort.signal.aborted) {
      const results = await Promise.all(
        Array.from({ length: configuration.service.worker.concurrency }, (_, index) =>
          executeOne({
            application,
            coordinator,
            queue: state.queue,
            publisher,
            schemas,
            scope: {
              tenantId: configuration.service.tenancy.defaultTenantId,
              workspaceId: configuration.service.tenancy.defaultWorkspaceId,
            },
            workerId: `${workerBaseId}-${index + 1}`,
            outputRootDirectory,
            leaseSeconds: configuration.service.worker.leaseSeconds,
            heartbeatSeconds: configuration.service.worker.heartbeatSeconds,
            now: () => new Date().toISOString(),
          }),
        ),
      );
      if (results.every((result) => result === 'idle')) {
        await delay(configuration.service.worker.pollingIntervalMs, abort.signal);
      }
    }
  } finally {
    await state.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
