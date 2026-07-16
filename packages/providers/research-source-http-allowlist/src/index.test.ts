import { describe, expect, it } from 'vitest';

import type { ResearchSourceCaptureRequest } from '@synthetic-emr/provider-contracts';

import { AllowlistedHttpResearchSourceProvider } from './index.js';

const request: ResearchSourceCaptureRequest = {
  source: {
    sourceId: 'source-example',
    url: 'https://docs.example.test/page',
    publisher: 'Example',
    sourceType: 'official-product-documentation',
    licenseNote: 'Public documentation; metadata and hash only.',
  },
  allowedDomains: ['docs.example.test'],
  retrievedAt: '2026-07-16T00:00:00.000Z',
  timeoutMs: 1000,
  maximumBytes: 1024,
};

describe('allowlisted research HTTP provider', () => {
  it('hashes public bytes without retaining the source body', async () => {
    const provider = new AllowlistedHttpResearchSourceProvider(
      async () =>
        new Response('official documentation', { headers: { 'content-type': 'text/html' } }),
      async () => ['93.184.216.34'],
    );
    const captured = await provider.capture(request);
    expect(captured.snapshot.contentStored).toBe(false);
    expect(captured.snapshot.byteLength).toBe(22);
    expect(captured.snapshot.contentHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects private DNS resolutions', async () => {
    const provider = new AllowlistedHttpResearchSourceProvider(
      async () => new Response('not reached'),
      async () => ['127.0.0.1'],
    );
    await expect(provider.capture(request)).rejects.toThrow(/non-public/);
  });

  it('revalidates redirected domains against the allowlist', async () => {
    const provider = new AllowlistedHttpResearchSourceProvider(
      async () =>
        new Response(null, { status: 302, headers: { location: 'https://other.test/page' } }),
      async () => ['93.184.216.34'],
    );
    await expect(provider.capture(request)).rejects.toThrow(/allowlisted/);
  });
});
