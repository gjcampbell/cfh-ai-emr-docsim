import type { GenerationStudioBootstrap } from './index.js';

export interface ConnectionCredentials {
  readonly tenant: string;
  readonly token: string;
  readonly workspace: string;
}

export interface StudioApiClient {
  readonly api: <T>(path: string, options?: RequestInit) => Promise<T>;
  readonly blob: (path: string) => Promise<Blob>;
}

function responseError(value: unknown, status: number): string {
  if (
    typeof value === 'object' &&
    value !== null &&
    'error' in value &&
    typeof value.error === 'string'
  ) {
    return value.error;
  }
  return typeof value === 'string' ? value : `Request failed with status ${status}`;
}

async function responseValue(response: Response): Promise<unknown> {
  const type = response.headers.get('content-type') ?? '';
  return type.includes('json') ? response.json() : response.text();
}

export function storedCredentials(): ConnectionCredentials {
  return {
    token: sessionStorage.getItem('syntheticBearer')?.replace(/^Bearer /, '') ?? '',
    tenant: sessionStorage.getItem('syntheticTenant') ?? 'syn-tenant-local',
    workspace: sessionStorage.getItem('syntheticWorkspace') ?? 'syn-workspace-default',
  };
}

export function rememberCredentials(credentials: ConnectionCredentials): void {
  sessionStorage.setItem('syntheticBearer', `Bearer ${credentials.token.replace(/^Bearer /, '')}`);
  sessionStorage.setItem('syntheticTenant', credentials.tenant);
  sessionStorage.setItem('syntheticWorkspace', credentials.workspace);
}

export function createStudioApiClient(
  bootstrap: GenerationStudioBootstrap,
  credentials: () => ConnectionCredentials,
): StudioApiClient {
  let studioSessionRefreshPromise: Promise<void> | null = null;

  function authHeaders(json: boolean): Record<string, string> {
    if (bootstrap.automaticLocalSession) {
      return {
        'x-synthetic-studio-request': '1',
        ...(json ? { 'content-type': 'application/json' } : {}),
      };
    }
    const current = credentials();
    const token = current.token.trim();
    return {
      authorization: token.startsWith('Bearer ') ? token : `Bearer ${token}`,
      'x-synthetic-tenant-id': current.tenant.trim(),
      'x-synthetic-workspace-id': current.workspace.trim(),
      ...(json ? { 'content-type': 'application/json' } : {}),
    };
  }

  async function refreshStudioSession(): Promise<void> {
    if (!studioSessionRefreshPromise) {
      studioSessionRefreshPromise = (async () => {
        const response = await fetch('/generation-studio', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('The local Studio session could not be renewed.');
        await response.text();
      })().finally(() => {
        studioSessionRefreshPromise = null;
      });
    }
    return studioSessionRefreshPromise;
  }

  async function studioFetch(path: string, options: RequestInit = {}): Promise<Response> {
    const request = (): Promise<Response> =>
      fetch(path, {
        ...options,
        ...(bootstrap.automaticLocalSession ? { credentials: 'same-origin' as const } : {}),
        headers: {
          ...authHeaders(options.body !== undefined),
          ...(options.headers ?? {}),
        },
      });
    let response = await request();
    if (bootstrap.automaticLocalSession && response.status === 401) {
      await refreshStudioSession();
      response = await request();
    }
    return response;
  }

  return {
    async api<T>(path: string, options: RequestInit = {}): Promise<T> {
      const response = await studioFetch(path, options);
      const value = await responseValue(response);
      if (!response.ok) throw new Error(responseError(value, response.status));
      return value as T;
    },
    async blob(path: string): Promise<Blob> {
      const response = await studioFetch(path);
      if (!response.ok) {
        const value = await responseValue(response);
        throw new Error(responseError(value, response.status));
      }
      return response.blob();
    },
  };
}
