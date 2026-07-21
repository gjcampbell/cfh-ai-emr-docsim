import {
  LanguageModelProvider,
  ProviderError,
  type LanguageModelRequest,
  type LanguageModelResponse,
  type ProviderCapabilities,
} from '@synthetic-emr/provider-contracts';

export interface HostLanguageModelConfiguration {
  readonly endpoint: string;
  readonly apiToken: string;
}

function trustedEndpoint(value: string): URL {
  const endpoint = new URL('/language-model', value);
  if (
    endpoint.protocol !== 'http:' ||
    !['host.docker.internal', '127.0.0.1', 'localhost'].includes(endpoint.hostname)
  ) {
    throw new Error('The host language-model bridge must use a trusted loopback host.');
  }
  return endpoint;
}

export class HostBridgeLanguageModelProvider extends LanguageModelProvider {
  private readonly endpoint: URL;

  public constructor(private readonly configuration: HostLanguageModelConfiguration) {
    super();
    this.endpoint = trustedEndpoint(configuration.endpoint);
  }

  override async generateStructured<T>(
    request: LanguageModelRequest,
  ): Promise<LanguageModelResponse<T>> {
    try {
      const response = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.configuration.apiToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(request.timeoutMs + 5_000),
      });
      const contentType = response.headers.get('content-type') ?? '';
      const value = contentType.includes('json')
        ? ((await response.json()) as LanguageModelResponse<T> | { readonly error: string })
        : { error: (await response.text()).trim() };
      if (!response.ok) {
        throw new ProviderError(
          'ProviderExecutionError',
          'error' in value
            ? value.error
            : `Host language-model bridge returned ${response.status}.`,
          response.status >= 500,
        );
      }
      return value as LanguageModelResponse<T>;
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      throw new ProviderError(
        'ProviderUnavailableError',
        error instanceof Error ? error.message : String(error),
        true,
      );
    }
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    try {
      const endpoint = new URL('/language-model/health', this.endpoint);
      const response = await fetch(endpoint, {
        headers: { authorization: `Bearer ${this.configuration.apiToken}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok)
        return { healthy: false, detail: `Host bridge returned ${response.status}.` };
      return (await response.json()) as { readonly healthy: boolean; readonly detail: string };
    } catch (error) {
      return { healthy: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  override getCapabilities(): ProviderCapabilities {
    return {
      structuredOutput: true,
      textOutput: true,
      deterministic: false,
      networkPolicy: ['offline'],
    };
  }
}
