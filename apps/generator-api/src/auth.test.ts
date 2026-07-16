import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterEach, describe, expect, it } from 'vitest';

import { createOidcAuthenticator } from './auth.js';

const servers: ReturnType<typeof createServer>[] = [];

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        (server) =>
          new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
          ),
      ),
  );
});

describe('OIDC service authentication', () => {
  it('accepts only a correctly signed issuer/audience token with scoped claims', async () => {
    const { privateKey, publicKey } = await generateKeyPair('ES256');
    const key = { ...(await exportJWK(publicKey)), kid: 'synthetic-test-key', use: 'sig' };
    const server = createServer((_request, response) => {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ keys: [key] }));
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    const issuer = 'https://identity.synthetic.example/';
    const token = await new SignJWT({
      synthetic_tenant_id: 'syn-tenant-oidc-test',
      synthetic_workspace_id: 'syn-workspace-default',
    })
      .setProtectedHeader({ alg: 'ES256', kid: key.kid })
      .setIssuer(issuer)
      .setAudience('synthetic-emr-generator')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
    const authenticate = createOidcAuthenticator({
      issuer,
      audience: 'synthetic-emr-generator',
      jwksUri: `http://127.0.0.1:${address.port}/jwks`,
      tenantClaim: 'synthetic_tenant_id',
      workspaceClaim: 'synthetic_workspace_id',
    });
    await expect(
      authenticate({ headers: { authorization: `Bearer ${token}` } } as never),
    ).resolves.toEqual({
      tenantId: 'syn-tenant-oidc-test',
      workspaceId: 'syn-workspace-default',
    });
    const wrongAudience = createOidcAuthenticator({
      issuer,
      audience: 'another-audience',
      jwksUri: `http://127.0.0.1:${address.port}/jwks`,
      tenantClaim: 'synthetic_tenant_id',
      workspaceClaim: 'synthetic_workspace_id',
    });
    await expect(
      wrongAudience({ headers: { authorization: `Bearer ${token}` } } as never),
    ).resolves.toBeNull();
  });
});
