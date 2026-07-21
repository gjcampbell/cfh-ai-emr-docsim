import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it } from 'vitest';

import type { LanguageModelRequest } from '@synthetic-emr/provider-contracts';

import { HostBridgeLanguageModelProvider } from './host-language-model.js';

describe('HostBridgeLanguageModelProvider', () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (!server) return;
    const current = server;
    server = undefined;
    await new Promise<void>((resolve, reject) =>
      current.close((error) => (error ? reject(error) : resolve())),
    );
  });

  it('proxies structured authoring through an authenticated loopback endpoint', async () => {
    let authorization = '';
    let received: unknown;
    server = createServer(async (request, response) => {
      authorization = request.headers.authorization ?? '';
      if (request.url === '/language-model/health') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ healthy: true, detail: 'Codex CLI is available.' }));
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      received = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          value: {
            schemaVersion: '1.0',
            name: 'Medication gap',
            explanation: 'QA case.',
            targetRuleIds: ['MED-001'],
          },
          provider: 'codex-cli',
          providerVersion: 'test',
          model: null,
          promptHash: 'a'.repeat(64),
          schemaHash: 'b'.repeat(64),
          durationMs: 1,
          cached: false,
        }),
      );
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    const provider = new HostBridgeLanguageModelProvider({
      endpoint: `http://127.0.0.1:${address.port}`,
      apiToken: 'synthetic-bridge-token',
    });
    const request: LanguageModelRequest = {
      taskType: 'targeted-variant-authoring',
      promptTemplateId: 'targeted-variant-authoring',
      promptTemplateVersion: '1.0.0',
      prompt: 'Controlled prompt.',
      structuredInput: { instruction: 'Medication omission.' },
      inputArtifactHashes: [],
      outputSchema: { type: 'object' },
      timeoutMs: 1_000,
      networkPolicy: 'offline',
      dataClassification: 'synthetic',
    };
    expect((await provider.generateStructured(request)).value).toMatchObject({
      targetRuleIds: ['MED-001'],
    });
    expect(authorization).toBe('Bearer synthetic-bridge-token');
    expect(received).toEqual(request);
    await expect(provider.healthCheck()).resolves.toEqual({
      healthy: true,
      detail: 'Codex CLI is available.',
    });
  });

  it('rejects non-loopback bridge endpoints', () => {
    expect(
      () =>
        new HostBridgeLanguageModelProvider({
          endpoint: 'https://example.com',
          apiToken: 'synthetic-bridge-token',
        }),
    ).toThrow('trusted loopback host');
  });
});
