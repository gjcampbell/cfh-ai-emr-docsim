#!/usr/bin/env node
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { parse as parseYaml } from 'yaml';

import { loadConfiguration, loadServiceSecrets } from '@synthetic-emr/configuration';
import type { ArtifactEnvelope, ScenarioSpecification } from '@synthetic-emr/contracts';
import { buildCoverageReport, type CoverageReport } from '@synthetic-emr/evaluation';
import { OtlpHttpTelemetryProvider } from '@synthetic-emr/observability-opentelemetry';
import { createPostgresServiceProviders } from '@synthetic-emr/persistence-postgres';
import { SchemaRegistry } from '@synthetic-emr/schema-registry';
import { createMemoryServiceProviders } from '@synthetic-emr/service-state-memory';

import { createOidcAuthenticator } from './auth.js';
import { createGeneratorApiServer } from './server.js';

async function coverage(repositoryRoot: string): Promise<CoverageReport> {
  try {
    const wrapped = JSON.parse(
      await readFile(path.join(repositoryRoot, 'output/runs/coverage/coverage.json'), 'utf8'),
    ) as ArtifactEnvelope<CoverageReport>;
    return wrapped.data;
  } catch {
    const fixtureRoot = path.join(repositoryRoot, 'fixtures', 'cases');
    const files = (await readdir(fixtureRoot)).filter((file) => /\.ya?ml$/.test(file)).sort();
    const scenarios = await Promise.all(
      files.map(
        async (file) =>
          parseYaml(await readFile(path.join(fixtureRoot, file), 'utf8')) as ScenarioSpecification,
      ),
    );
    return buildCoverageReport(scenarios);
  }
}

async function jsonCatalog(directory: string): Promise<readonly unknown[]> {
  const files = (await readdir(directory)).filter((file) => file.endsWith('.json')).sort();
  return Promise.all(
    files.map(async (file) => JSON.parse(await readFile(path.join(directory, file), 'utf8'))),
  );
}

function required(value: string | null, name: string): string {
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

export async function main(): Promise<void> {
  const repositoryRoot = process.cwd();
  const configuration = await loadConfiguration(repositoryRoot);
  if (!configuration.service.enabled) {
    throw new Error(
      'Service mode is disabled. Set SYNTHETICEMR__ENVIRONMENT=Service and mount the configured secret files.',
    );
  }
  const secrets = await loadServiceSecrets(configuration);
  const schemas = await SchemaRegistry.load(repositoryRoot);
  const recorded = createMemoryServiceProviders();
  const telemetry =
    configuration.service.telemetry.provider === 'opentelemetry'
      ? new OtlpHttpTelemetryProvider(
          configuration.service.telemetry.otlpEndpoint ??
            (() => {
              throw new Error('Service telemetry OTLP endpoint is required.');
            })(),
          'synthetic-emr-generator-api',
        )
      : recorded.telemetry;
  const postgres =
    configuration.service.persistence.provider === 'postgres'
      ? createPostgresServiceProviders(
          secrets.postgresConnectionString ??
            (() => {
              throw new Error('PostgreSQL connection string secret is required.');
            })(),
        )
      : null;
  const state = postgres ?? recorded;
  const oidc = configuration.service.api.oidc;
  const authenticate =
    configuration.service.api.authentication === 'oidc-jwt'
      ? createOidcAuthenticator({
          issuer: required(oidc.issuer, 'OIDC issuer'),
          audience: required(oidc.audience, 'OIDC audience'),
          jwksUri: required(oidc.jwksUri, 'OIDC JWKS URI'),
          tenantClaim: oidc.tenantClaim,
          workspaceClaim: oidc.workspaceClaim,
        })
      : undefined;
  const server = createGeneratorApiServer({
    ...(authenticate
      ? { authenticate }
      : { token: required(secrets.apiToken, 'Local service API token secret') }),
    bodyLimitBytes: configuration.service.api.bodyLimitBytes,
    providers: {
      campaigns: state.campaigns,
      submissions: state.submissions,
      reviews: state.reviews,
      runs: state.runs,
      queue: state.queue,
      retention: state.retention,
      telemetry,
    },
    healthChecks: [...(postgres ? [postgres.healthCheck] : []), () => telemetry.healthCheck()],
    schemas,
    coverage: await coverage(repositoryRoot),
    catalogs: {
      documentTypes: await jsonCatalog(path.join(repositoryRoot, 'catalogs/document-definitions')),
      archetypes: await jsonCatalog(path.join(repositoryRoot, 'catalogs/clinical-archetypes')),
      vendorProfiles: await jsonCatalog(path.join(repositoryRoot, 'catalogs/vendor-profiles')),
    },
    now: () => new Date().toISOString(),
    tenancy: {
      ...configuration.service.tenancy,
      maximumAttempts: configuration.service.worker.maximumAttempts,
    },
  });
  server.listen(configuration.service.api.port, configuration.service.api.host, () => {
    process.stdout.write(
      `Synthetic EMR generator API listening on ${configuration.service.api.host}:${configuration.service.api.port}.\n`,
    );
  });
  const shutdown = (): void => {
    server.close(() => {
      void postgres?.close().finally(() => {
        process.exitCode = 0;
      });
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}

export { createGeneratorApiServer } from './server.js';
