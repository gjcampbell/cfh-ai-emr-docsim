import { readFile } from 'node:fs/promises';
import path from 'node:path';

export interface ApplicationConfiguration {
  readonly environment: string;
  readonly ai: {
    readonly provider: 'codex-cli' | 'recorded';
    readonly codexCli: {
      readonly executable: string;
      readonly model: string | null;
      readonly reasoningEffort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
      readonly timeoutMs: number;
    };
  };
  readonly rendering: {
    readonly provider: 'playwright';
    readonly timeoutMs: number;
  };
  readonly output: {
    readonly rootDirectory: string;
    readonly watermarkEnabled: true;
  };
  readonly generation: {
    readonly networkPolicy: 'offline';
  };
  readonly structuredExport: {
    readonly fhirRelease: 'R4';
    readonly ccdaRelease: 'C-CDA R2.1';
    readonly externalCcdaSchematron: 'not-configured';
    readonly proprietaryAdapters: 'disabled-without-authorization';
  };
  readonly imageArtifacts: {
    readonly enabled: true;
    readonly rasterDpi: 96;
    readonly overlay: {
      readonly stampEnabled: true;
      readonly handwritingEnabled: true;
    };
    readonly scanner: {
      readonly skewDegrees: number;
      readonly jpegQuality: number;
      readonly scannerBandOpacity: number;
      readonly edgeShadowOpacity: number;
      readonly edgeClipPixels: number;
    };
    readonly dicom: {
      readonly sopClass: 'secondary-capture-image-storage';
      readonly transferSyntax: 'explicit-vr-little-endian';
      readonly rows: 256;
      readonly columns: 256;
    };
  };
  readonly service: {
    readonly enabled: boolean;
    readonly persistence: {
      readonly provider: 'memory' | 'postgres';
      readonly connectionStringSecretFile: string | null;
    };
    readonly bundlePublication: {
      readonly provider: 'filesystem' | 'minio';
      readonly endpoint: string | null;
      readonly bucket: string;
      readonly accessKeySecretFile: string | null;
      readonly secretKeySecretFile: string | null;
    };
    readonly api: {
      readonly host: string;
      readonly port: number;
      readonly bodyLimitBytes: number;
      readonly authentication: 'local-bearer' | 'oidc-jwt';
      readonly automaticLocalStudioSession: boolean;
      readonly localFolderRevealEndpoint: string | null;
      readonly tokenSecretFile: string | null;
      readonly oidc: {
        readonly issuer: string | null;
        readonly audience: string | null;
        readonly jwksUri: string | null;
        readonly tenantClaim: string;
        readonly workspaceClaim: string;
      };
    };
    readonly worker: {
      readonly pollingIntervalMs: number;
      readonly leaseSeconds: number;
      readonly heartbeatSeconds: number;
      readonly maximumAttempts: number;
      readonly concurrency: number;
      readonly scratchRootDirectory: string;
    };
    readonly tenancy: {
      readonly defaultTenantId: string;
      readonly defaultWorkspaceId: string;
      readonly maximumScenariosPerCampaign: number;
      readonly maximumConcurrentJobs: number;
      readonly artifactRetentionDays: number;
    };
    readonly retention: { readonly dryRun: true };
    readonly telemetry: {
      readonly provider: 'recorded' | 'opentelemetry';
      readonly otlpEndpoint: string | null;
    };
  };
  readonly research: {
    readonly enabled: false;
    readonly networkPolicy: 'research-allowlist';
    readonly evidenceRootDirectory: string;
    readonly allowedDomains: readonly string[];
    readonly timeoutMs: number;
    readonly maximumBytes: number;
  };
}

export interface GenerationConfigurationSnapshot {
  readonly schemaVersion: '1.0';
  readonly ai: {
    readonly provider: ApplicationConfiguration['ai']['provider'];
    readonly model: string | null;
    readonly reasoningEffort: ApplicationConfiguration['ai']['codexCli']['reasoningEffort'] | null;
  };
  readonly rendering: {
    readonly provider: ApplicationConfiguration['rendering']['provider'];
  };
  readonly output: {
    readonly watermarkEnabled: true;
  };
  readonly generation: ApplicationConfiguration['generation'];
  readonly structuredExport: ApplicationConfiguration['structuredExport'];
  readonly imageArtifacts: ApplicationConfiguration['imageArtifacts'];
}

/**
 * Selects settings that can affect generated artifact bytes or semantics. Deployment identity,
 * filesystem paths, credentials, timeouts, retention, and service topology are deliberately absent.
 */
export function generationConfigurationSnapshot(
  configuration: ApplicationConfiguration,
): GenerationConfigurationSnapshot {
  return {
    schemaVersion: '1.0',
    ai: {
      provider: configuration.ai.provider,
      model: configuration.ai.provider === 'codex-cli' ? configuration.ai.codexCli.model : null,
      reasoningEffort:
        configuration.ai.provider === 'codex-cli'
          ? configuration.ai.codexCli.reasoningEffort
          : null,
    },
    rendering: { provider: configuration.rendering.provider },
    output: { watermarkEnabled: configuration.output.watermarkEnabled },
    generation: configuration.generation,
    structuredExport: configuration.structuredExport,
    imageArtifacts: configuration.imageArtifacts,
  };
}

type DeepPartial<T> = {
  -readonly [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

function merge<T extends object>(base: T, overlay: DeepPartial<T>): T {
  const result = { ...base } as Record<string, unknown>;
  for (const [key, value] of Object.entries(overlay)) {
    const existing = result[key];
    if (value !== null && typeof value === 'object' && !Array.isArray(value) && existing) {
      result[key] = merge(existing as object, value as object);
    } else if (value !== undefined) {
      result[key] = value;
    }
  }
  return result as T;
}

function envOverlay(env: NodeJS.ProcessEnv): DeepPartial<ApplicationConfiguration> {
  const overlay: DeepPartial<ApplicationConfiguration> = {};
  const environment = env['SYNTHETICEMR__ENVIRONMENT'];
  if (environment) overlay.environment = environment;
  const provider = env['SYNTHETICEMR__AI__PROVIDER'];
  if (provider === 'codex-cli' || provider === 'recorded') {
    overlay.ai = { provider };
  }
  const model = env['SYNTHETICEMR__AI__CODEXCLI__MODEL'];
  if (model) {
    overlay.ai = merge(overlay.ai ?? {}, { codexCli: { model } });
  }
  const reasoningEffort = env['SYNTHETICEMR__AI__CODEXCLI__REASONINGEFFORT'];
  if (['low', 'medium', 'high', 'xhigh', 'max'].includes(reasoningEffort ?? '')) {
    overlay.ai = merge(overlay.ai ?? {}, {
      codexCli: {
        reasoningEffort:
          reasoningEffort as ApplicationConfiguration['ai']['codexCli']['reasoningEffort'],
      },
    });
  }
  const outputRoot = env['SYNTHETICEMR__OUTPUT__ROOTDIRECTORY'];
  if (outputRoot) {
    overlay.output = { rootDirectory: outputRoot };
  }
  return overlay;
}

export async function loadConfiguration(
  repositoryRoot: string,
  cliOverlay: DeepPartial<ApplicationConfiguration> = {},
  env: NodeJS.ProcessEnv = process.env,
): Promise<ApplicationConfiguration> {
  const file = path.join(repositoryRoot, 'config', 'appsettings.json');
  const base = JSON.parse(await readFile(file, 'utf8')) as ApplicationConfiguration;
  const environment = env['SYNTHETICEMR__ENVIRONMENT'] ?? base.environment;
  const environmentFile = path.join(repositoryRoot, 'config', `appsettings.${environment}.json`);
  let environmentSettings: DeepPartial<ApplicationConfiguration> = {};
  try {
    environmentSettings = JSON.parse(
      await readFile(environmentFile, 'utf8'),
    ) as DeepPartial<ApplicationConfiguration>;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  const defaults = merge(base, environmentSettings);
  return merge(merge(defaults, envOverlay(env)), cliOverlay);
}

export interface ServiceSecrets {
  readonly apiToken: string | null;
  readonly postgresConnectionString: string | null;
  readonly minioAccessKey: string | null;
  readonly minioSecretKey: string | null;
}

async function requiredSecret(file: string | null, name: string): Promise<string | null> {
  if (!file) return null;
  const value = (await readFile(path.resolve(file), 'utf8')).trim();
  if (!value) throw new Error(`${name} secret file is empty.`);
  return value;
}

export async function loadServiceSecrets(
  configuration: ApplicationConfiguration,
): Promise<ServiceSecrets> {
  const apiToken = await requiredSecret(
    configuration.service.api.tokenSecretFile,
    'Service API token',
  );
  if (configuration.service.api.authentication === 'local-bearer' && !apiToken) {
    throw new Error('Service API token secret file is required for local bearer authentication.');
  }
  return {
    apiToken,
    postgresConnectionString: await requiredSecret(
      configuration.service.persistence.connectionStringSecretFile,
      'PostgreSQL connection string',
    ),
    minioAccessKey: await requiredSecret(
      configuration.service.bundlePublication.accessKeySecretFile,
      'MinIO access key',
    ),
    minioSecretKey: await requiredSecret(
      configuration.service.bundlePublication.secretKeySecretFile,
      'MinIO secret key',
    ),
  };
}
