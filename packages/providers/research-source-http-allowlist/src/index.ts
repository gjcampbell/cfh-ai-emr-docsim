import { lookup } from 'node:dns/promises';
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';

import type { ResearchSource } from '@synthetic-emr/contracts';
import {
  ProviderError,
  ResearchSourceProvider,
  type ResearchSourceCaptureRequest,
} from '@synthetic-emr/provider-contracts';

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
type ResolveHost = (hostname: string) => Promise<readonly string[]>;

const allowedMediaTypes = ['application/json', 'application/pdf', 'text/html', 'text/plain'];

function publicIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false;
  const [a = 0, b = 0] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && (b === 0 || b === 168)) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  return true;
}

function publicIp(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) return publicIpv4(address);
  if (kind !== 6) return false;
  const normalized = address.toLowerCase();
  if (
    normalized === '::' ||
    normalized === '::1' ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb')
  ) {
    return false;
  }
  const mapped = normalized.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  return mapped ? publicIpv4(mapped) : true;
}

function normalizedMediaType(value: string | null): string {
  return (value ?? 'application/octet-stream').split(';')[0]!.trim().toLowerCase();
}

export class AllowlistedHttpResearchSourceProvider extends ResearchSourceProvider {
  public constructor(
    private readonly fetcher: FetchLike = fetch,
    private readonly resolveHost: ResolveHost = async (hostname) =>
      (await lookup(hostname, { all: true })).map((entry) => entry.address),
  ) {
    super();
  }

  private async assertUrl(url: URL, allowedDomains: readonly string[]): Promise<void> {
    if (url.protocol !== 'https:' || url.username || url.password) {
      throw new ProviderError(
        'ResearchPolicyError',
        'Research URLs must be credential-free HTTPS.',
        false,
      );
    }
    if (
      !allowedDomains.map((domain) => domain.toLowerCase()).includes(url.hostname.toLowerCase())
    ) {
      throw new ProviderError(
        'ResearchPolicyError',
        `Research domain is not explicitly allowlisted: ${url.hostname}.`,
        false,
      );
    }
    const addresses = await this.resolveHost(url.hostname);
    if (addresses.length === 0 || addresses.some((address) => !publicIp(address))) {
      throw new ProviderError(
        'ResearchPolicyError',
        `Research domain resolved to a non-public address: ${url.hostname}.`,
        false,
      );
    }
  }

  override async capture(request: ResearchSourceCaptureRequest): Promise<ResearchSource> {
    let current = new URL(request.source.url);
    let response: Response | undefined;
    for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
      await this.assertUrl(current, request.allowedDomains);
      response = await this.fetcher(current.href, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(request.timeoutMs),
        headers: {
          accept: 'text/html,application/pdf,application/json,text/plain;q=0.9',
          'user-agent': 'Synthetic-EMR-Research/0.3 (public-evidence-capture)',
        },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) {
          throw new ProviderError('ProviderExecutionError', 'Redirect omitted Location.', false);
        }
        current = new URL(location, current);
        continue;
      }
      break;
    }
    if (!response || [301, 302, 303, 307, 308].includes(response.status)) {
      throw new ProviderError('ResearchPolicyError', 'Research redirect limit exceeded.', false);
    }
    if (!response.ok) {
      throw new ProviderError(
        'ProviderExecutionError',
        `Research source returned HTTP ${response.status}.`,
        response.status >= 500,
      );
    }
    const declaredLength = Number(response.headers.get('content-length') ?? '0');
    if (declaredLength > request.maximumBytes) {
      throw new ProviderError(
        'ResearchPolicyError',
        'Research source exceeds maximum bytes.',
        false,
      );
    }
    const mediaType = normalizedMediaType(response.headers.get('content-type'));
    if (!allowedMediaTypes.includes(mediaType)) {
      throw new ProviderError(
        'ResearchPolicyError',
        `Unsupported research media type: ${mediaType}.`,
        false,
      );
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > request.maximumBytes) {
      throw new ProviderError(
        'ResearchPolicyError',
        'Research source byte size is invalid.',
        false,
      );
    }
    const contentHash = createHash('sha256').update(bytes).digest('hex');
    return {
      schemaVersion: '1.0',
      sourceId: request.source.sourceId,
      canonicalUrl: current.href,
      publisher: request.source.publisher,
      sourceType: request.source.sourceType,
      officialDomain: current.hostname.toLowerCase(),
      retrievedAt: request.retrievedAt,
      licenseNote: request.source.licenseNote,
      redistributionPolicy: 'metadata-and-hash-only',
      accessStatus: 'captured',
      snapshot: {
        snapshotId: `snapshot-${contentHash.slice(0, 16)}`,
        contentHash,
        mediaType,
        byteLength: bytes.byteLength,
        contentStored: false,
      },
    };
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    return {
      healthy: true,
      detail: 'Allowlisted public-source capture is configured; no network request was made.',
    };
  }
}
