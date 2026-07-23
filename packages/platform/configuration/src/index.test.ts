import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  generationConfigurationSnapshot,
  loadConfiguration,
  type ApplicationConfiguration,
} from './index.js';

const repositoryRoot = path.resolve(import.meta.dirname, '../../../..');

describe('generationConfigurationSnapshot', () => {
  it('excludes deployment paths and service topology from generation provenance', async () => {
    const configuration = await loadConfiguration(repositoryRoot);
    const operationallyRelocated: ApplicationConfiguration = {
      ...configuration,
      environment: 'hosted-relocated',
      output: { ...configuration.output, rootDirectory: '/different/scratch/root' },
      service: {
        ...configuration.service,
        worker: {
          ...configuration.service.worker,
          scratchRootDirectory: '/another/worker/root',
        },
      },
      research: {
        ...configuration.research,
        evidenceRootDirectory: '/mounted/read-only/evidence',
      },
    };

    expect(generationConfigurationSnapshot(operationallyRelocated)).toEqual(
      generationConfigurationSnapshot(configuration),
    );
  });

  it('retains settings that can alter generated artifacts', async () => {
    const configuration = await loadConfiguration(repositoryRoot);
    const changed: ApplicationConfiguration = {
      ...configuration,
      imageArtifacts: {
        ...configuration.imageArtifacts,
        scanner: {
          ...configuration.imageArtifacts.scanner,
          skewDegrees: configuration.imageArtifacts.scanner.skewDegrees + 0.1,
        },
      },
    };

    expect(generationConfigurationSnapshot(changed)).not.toEqual(
      generationConfigurationSnapshot(configuration),
    );
  });
});

describe('service API configuration', () => {
  it('enables automatic Studio sessions only in explicit loopback service profiles', async () => {
    const development = await loadConfiguration(repositoryRoot);
    const service = await loadConfiguration(
      repositoryRoot,
      {},
      {
        SYNTHETICEMR__ENVIRONMENT: 'Service',
      },
    );
    const tilt = await loadConfiguration(
      repositoryRoot,
      {},
      {
        SYNTHETICEMR__ENVIRONMENT: 'Tilt',
      },
    );
    const hosted = await loadConfiguration(
      repositoryRoot,
      {},
      {
        SYNTHETICEMR__ENVIRONMENT: 'Hosted',
      },
    );

    expect(development.service.api.automaticLocalStudioSession).toBe(false);
    expect(development.service.api.localFolderRevealEndpoint).toBeNull();
    expect(service.service.api.authentication).toBe('local-bearer');
    expect(service.service.api.automaticLocalStudioSession).toBe(true);
    expect(service.service.api.localFolderRevealEndpoint).toBe('http://host.docker.internal:4312');
    expect(tilt.environment).toBe('Tilt');
    expect(tilt.ai.provider).toBe('codex-cli');
    expect(tilt.service.persistence.connectionStringSecretFile).toBe(
      'deployments/local/secrets/postgres_connection_host',
    );
    expect(tilt.service.api.host).toBe('127.0.0.1');
    expect(tilt.service.api.automaticLocalStudioSession).toBe(true);
    expect(tilt.service.api.localFolderRevealEndpoint).toBeNull();
    expect(tilt.service.api.tokenSecretFile).toBe('deployments/local/secrets/api_token');
    expect(tilt.service.telemetry.otlpEndpoint).toBe('http://127.0.0.1:4318');
    expect(hosted.service.api.authentication).toBe('oidc-jwt');
    expect(hosted.service.api.automaticLocalStudioSession).toBe(false);
    expect(hosted.service.api.localFolderRevealEndpoint).toBeNull();
  });
});
