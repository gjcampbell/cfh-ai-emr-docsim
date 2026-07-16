import type { IncomingMessage } from 'node:http';

import { createRemoteJWKSet, jwtVerify } from 'jose';

import type { AuthenticatedScope } from './server.js';

export interface OidcAuthenticatorOptions {
  readonly issuer: string;
  readonly audience: string;
  readonly jwksUri: string;
  readonly tenantClaim: string;
  readonly workspaceClaim: string;
}

function bearer(request: IncomingMessage): string | null {
  const value = request.headers.authorization;
  return value?.startsWith('Bearer ') ? value.slice(7) : null;
}

export function createOidcAuthenticator(
  options: OidcAuthenticatorOptions,
): (request: IncomingMessage) => Promise<AuthenticatedScope | null> {
  const remoteKeys = createRemoteJWKSet(new URL(options.jwksUri));
  return async (request: IncomingMessage): Promise<AuthenticatedScope | null> => {
    const token = bearer(request);
    if (!token) return null;
    try {
      const verified = await jwtVerify(token, remoteKeys, {
        issuer: options.issuer,
        audience: options.audience,
      });
      const tenantId = verified.payload[options.tenantClaim];
      const workspaceId = verified.payload[options.workspaceClaim];
      return typeof tenantId === 'string' && typeof workspaceId === 'string'
        ? { tenantId, workspaceId }
        : null;
    } catch {
      return null;
    }
  };
}
