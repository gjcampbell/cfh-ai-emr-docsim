import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

const cookieName = 'synthetic_emr_studio_session';
const studioRequestHeader = 'x-synthetic-studio-request';

export interface LocalStudioSessionScope {
  readonly tenantId: string;
  readonly workspaceId: string;
}

export interface LocalStudioSession {
  issueCookie(request: IncomingMessage): string | null;
  authenticate(request: IncomingMessage): LocalStudioSessionScope | null;
}

export interface LocalStudioSessionOptions {
  readonly scope: LocalStudioSessionScope;
  readonly sessionToken?: string;
}

function loopbackAuthority(request: IncomingMessage): string | null {
  const host = request.headers.host?.toLowerCase();
  if (!host) return null;
  const match = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::([0-9]{1,5}))?$/.exec(host);
  if (!match) return null;
  const port = match[1] ? Number(match[1]) : null;
  return port !== null && (port < 1 || port > 65_535) ? null : host;
}

function requestCookie(request: IncomingMessage): string | null {
  const header = request.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== cookieName) continue;
    return part.slice(separator + 1).trim();
  }
  return null;
}

function equal(left: string, right: string): boolean {
  const provided = Buffer.from(left);
  const expected = Buffer.from(right);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export function createLocalStudioSession(options: LocalStudioSessionOptions): LocalStudioSession {
  const token = options.sessionToken ?? randomBytes(32).toString('base64url');
  return {
    issueCookie(request): string | null {
      if (!loopbackAuthority(request)) return null;
      return `${cookieName}=${token}; Path=/v1; HttpOnly; SameSite=Strict`;
    },
    authenticate(request): LocalStudioSessionScope | null {
      const authority = loopbackAuthority(request);
      if (!authority || request.headers[studioRequestHeader] !== '1') return null;
      const origin = request.headers.origin?.toLowerCase();
      if (origin && origin !== `http://${authority}`) return null;
      const provided = requestCookie(request);
      return provided && equal(provided, token) ? options.scope : null;
    },
  };
}
