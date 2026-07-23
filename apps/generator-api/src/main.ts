#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { parse as parseYaml } from 'yaml';

import { CodexCliLanguageModelProvider } from '@synthetic-emr/ai-codex-cli';
import { RecordedLanguageModelProvider } from '@synthetic-emr/ai-recorded';
import { loadConfiguration, loadServiceSecrets } from '@synthetic-emr/configuration';
import type { ArtifactEnvelope, ScenarioSpecification } from '@synthetic-emr/contracts';
import { buildCoverageReport, type CoverageReport } from '@synthetic-emr/evaluation';
import { OtlpHttpTelemetryProvider } from '@synthetic-emr/observability-opentelemetry';
import { createPostgresServiceProviders } from '@synthetic-emr/persistence-postgres';
import { AuthoringAssistantService } from '@synthetic-emr/productization';
import {
  FilesystemIndexedCampaignRepository,
  FilesystemIndexedRunRepository,
  FilesystemRunBundleFolderOpener,
  FilesystemRunBundleIndex,
  FilesystemRunBundleReader,
} from '@synthetic-emr/run-bundle-publisher-filesystem';
import { MinioRunBundleReader } from '@synthetic-emr/run-bundle-publisher-minio';
import { SchemaRegistry } from '@synthetic-emr/schema-registry';
import { ScenarioCompiler } from '@synthetic-emr/scenarios';
import { createMemoryServiceProviders } from '@synthetic-emr/service-state-memory';

import { createOidcAuthenticator } from './auth.js';
import { HostBridgeLanguageModelProvider } from './host-language-model.js';
import { createGeneratorApiServer } from './server.js';
import { createLocalStudioSession } from './studio-session.js';

async function scenarioTemplates(
  repositoryRoot: string,
): Promise<readonly ScenarioSpecification[]> {
  const fixtureRoot = path.join(repositoryRoot, 'fixtures', 'cases');
  const files = (await readdir(fixtureRoot)).filter((file) => /\.ya?ml$/.test(file)).sort();
  return Promise.all(
    files.map(
      async (file) =>
        parseYaml(await readFile(path.join(fixtureRoot, file), 'utf8')) as ScenarioSpecification,
    ),
  );
}

async function coverage(
  repositoryRoot: string,
  scenarios: readonly ScenarioSpecification[],
): Promise<CoverageReport> {
  try {
    const wrapped = JSON.parse(
      await readFile(path.join(repositoryRoot, 'output/runs/coverage/coverage.json'), 'utf8'),
    ) as ArtifactEnvelope<CoverageReport>;
    return wrapped.data;
  } catch {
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

async function revealInFileBrowser(directory: string): Promise<void> {
  const command =
    process.platform === 'win32'
      ? { executable: 'explorer.exe', arguments: [directory] }
      : process.platform === 'darwin'
        ? { executable: 'open', arguments: [directory] }
        : { executable: 'xdg-open', arguments: [directory] };
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command.executable, command.arguments, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

export function publicationRelativeDirectory(publicationRoot: string, directory: string): string {
  const root = path.resolve(publicationRoot);
  const target = path.resolve(directory);
  const relative = path.relative(root, target);
  if (
    !relative ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error('The document directory is outside the filesystem publication root.');
  }
  return relative.replaceAll(path.sep, '/');
}

function localFolderReveal(
  endpointValue: string,
  apiToken: string,
  publicationRoot: string,
): (directory: string) => Promise<void> {
  const endpoint = new URL('/reveal', endpointValue);
  if (
    endpoint.protocol !== 'http:' ||
    !['host.docker.internal', '127.0.0.1', 'localhost'].includes(endpoint.hostname)
  ) {
    throw new Error('The local folder reveal endpoint must be a trusted loopback host bridge.');
  }
  return async (directory: string): Promise<void> => {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        relativePath: publicationRelativeDirectory(publicationRoot, directory),
      }),
    });
    if (!response.ok) {
      const detail = (await response.text()).trim();
      throw new Error(detail || `The host folder bridge returned ${response.status}.`);
    }
  };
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
  const templates = await scenarioTemplates(repositoryRoot);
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
  const publication = configuration.service.bundlePublication;
  const localScope = {
    tenantId: configuration.service.tenancy.defaultTenantId,
    workspaceId: configuration.service.tenancy.defaultWorkspaceId,
  };
  const filesystemRepositoryRoot = path.resolve(repositoryRoot, configuration.output.rootDirectory);
  const filesystemIndex =
    publication.provider === 'filesystem'
      ? new FilesystemRunBundleIndex(filesystemRepositoryRoot, localScope)
      : null;
  const bundleReader =
    publication.provider === 'minio'
      ? (() => {
          const endpoint = new URL(required(publication.endpoint, 'MinIO endpoint'));
          return new MinioRunBundleReader({
            endPoint: endpoint.hostname,
            port: endpoint.port ? Number(endpoint.port) : endpoint.protocol === 'https:' ? 443 : 80,
            useSSL: endpoint.protocol === 'https:',
            accessKey: required(secrets.minioAccessKey, 'MinIO access key secret'),
            secretKey: required(secrets.minioSecretKey, 'MinIO secret key secret'),
            bucket: publication.bucket,
          });
        })()
      : new FilesystemRunBundleReader(filesystemRepositoryRoot, localScope);
  const compiler = new ScenarioCompiler(schemas);
  const languageModel =
    configuration.ai.provider === 'codex-cli'
      ? configuration.service.api.localFolderRevealEndpoint
        ? new HostBridgeLanguageModelProvider({
            endpoint: configuration.service.api.localFolderRevealEndpoint,
            apiToken: required(secrets.apiToken, 'Local service API token secret'),
          })
        : new CodexCliLanguageModelProvider(configuration.ai.codexCli)
      : new RecordedLanguageModelProvider();
  const [
    patientProfileAuthoringPrompt,
    scenarioAuthoringPrompt,
    profileScenarioAuthoringPrompt,
    targetedVariantAuthoringPrompt,
  ] = await Promise.all([
    readFile(path.join(repositoryRoot, 'prompts', 'patient-profile-authoring', 'v1.md'), 'utf8'),
    readFile(path.join(repositoryRoot, 'prompts', 'scenario-authoring', 'v1.md'), 'utf8'),
    readFile(path.join(repositoryRoot, 'prompts', 'profile-scenario-authoring', 'v1.md'), 'utf8'),
    readFile(path.join(repositoryRoot, 'prompts', 'targeted-variant-authoring', 'v1.md'), 'utf8'),
  ]);
  const authoringAssistant = new AuthoringAssistantService(
    languageModel,
    {
      id: 'patient-profile-authoring',
      version: '1.0.2',
      content: patientProfileAuthoringPrompt,
    },
    { id: 'scenario-authoring', version: '1.0.0', content: scenarioAuthoringPrompt },
    {
      id: 'profile-scenario-authoring',
      version: '1.0.0',
      content: profileScenarioAuthoringPrompt,
    },
    {
      id: 'targeted-variant-authoring',
      version: '1.0.0',
      content: targetedVariantAuthoringPrompt,
    },
    schemas,
    (scenario) => {
      compiler.compile(scenario);
    },
    configuration.ai.codexCli.timeoutMs,
  );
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
  const localStudioSession =
    configuration.service.api.authentication === 'local-bearer' &&
    configuration.service.api.automaticLocalStudioSession
      ? createLocalStudioSession({
          scope: localScope,
        })
      : undefined;
  const revealDirectory = configuration.service.api.localFolderRevealEndpoint
    ? localFolderReveal(
        configuration.service.api.localFolderRevealEndpoint,
        required(secrets.apiToken, 'Local service API token secret'),
        filesystemRepositoryRoot,
      )
    : revealInFileBrowser;
  const server = createGeneratorApiServer({
    ...(authenticate
      ? { authenticate }
      : { token: required(secrets.apiToken, 'Local service API token secret') }),
    ...(localStudioSession ? { localStudioSession } : {}),
    ...(localStudioSession && publication.provider === 'filesystem'
      ? {
          bundleFolderOpener: new FilesystemRunBundleFolderOpener(
            filesystemRepositoryRoot,
            revealDirectory,
            localScope,
          ),
        }
      : {}),
    bodyLimitBytes: configuration.service.api.bodyLimitBytes,
    providers: {
      archetypeDrafts: state.archetypeDrafts,
      campaigns: filesystemIndex
        ? new FilesystemIndexedCampaignRepository(state.campaigns, filesystemIndex)
        : state.campaigns,
      submissions: state.submissions,
      reviews: state.reviews,
      runs: filesystemIndex
        ? new FilesystemIndexedRunRepository(state.runs, filesystemIndex)
        : state.runs,
      queue: state.queue,
      retention: state.retention,
      telemetry,
    },
    bundleReader,
    healthChecks: [
      ...(postgres ? [postgres.healthCheck] : []),
      () => telemetry.healthCheck(),
      () => languageModel.healthCheck(),
    ],
    schemas,
    coverage: await coverage(repositoryRoot, templates),
    catalogs: {
      documentTypes: await jsonCatalog(path.join(repositoryRoot, 'catalogs/document-definitions')),
      archetypes: await jsonCatalog(path.join(repositoryRoot, 'catalogs/clinical-archetypes')),
      vendorProfiles: await jsonCatalog(path.join(repositoryRoot, 'catalogs/vendor-profiles')),
    },
    scenarioTemplates: templates,
    authoringAssistant,
    authoringAssistantProvider: configuration.ai.provider,
    compileScenario: (scenario) => {
      compiler.compile(scenario);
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
