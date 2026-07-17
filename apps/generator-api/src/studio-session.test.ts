import type { IncomingMessage } from 'node:http';

import { describe, expect, it } from 'vitest';

import { createLocalStudioSession } from './studio-session.js';

const scope = {
  tenantId: 'syn-tenant-local',
  workspaceId: 'syn-workspace-default',
} as const;

function request(headers: IncomingMessage['headers']): IncomingMessage {
  return { headers } as IncomingMessage;
}

describe('local Generation Studio session', () => {
  it('issues a host-only HttpOnly session cookie and authenticates marked same-origin requests', () => {
    const session = createLocalStudioSession({
      scope,
      sessionToken: 'synthetic-studio-session-test-token-0001',
    });
    const cookie = session.issueCookie(request({ host: '127.0.0.1:4310' }));

    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/v1');
    expect(cookie).not.toContain('Domain=');
    expect(cookie).not.toContain('Expires=');

    const cookiePair = cookie?.split(';', 1)[0];
    expect(
      session.authenticate(
        request({
          host: '127.0.0.1:4310',
          origin: 'http://127.0.0.1:4310',
          cookie: cookiePair,
          'x-synthetic-studio-request': '1',
        }),
      ),
    ).toEqual(scope);
  });

  it('rejects tampering, cross-origin use, missing request markers, and non-loopback hosts', () => {
    const session = createLocalStudioSession({
      scope,
      sessionToken: 'synthetic-studio-session-test-token-0001',
    });
    const cookiePair = session.issueCookie(request({ host: 'localhost:4310' }))?.split(';', 1)[0];
    const baseHeaders = {
      host: 'localhost:4310',
      cookie: cookiePair,
      'x-synthetic-studio-request': '1',
    };

    expect(session.authenticate(request({ ...baseHeaders, cookie: `${cookiePair}x` }))).toBeNull();
    expect(
      session.authenticate(request({ ...baseHeaders, origin: 'http://localhost:4311' })),
    ).toBeNull();
    expect(
      session.authenticate(request({ host: 'localhost:4310', cookie: cookiePair })),
    ).toBeNull();
    expect(session.issueCookie(request({ host: 'service.synthetic.example' }))).toBeNull();
    expect(
      session.authenticate(request({ ...baseHeaders, host: 'service.synthetic.example' })),
    ).toBeNull();
  });

  it('invalidates the opaque session when the API process rotates it', () => {
    const first = createLocalStudioSession({
      scope,
      sessionToken: 'synthetic-studio-session-test-token-0001',
    });
    const restarted = createLocalStudioSession({
      scope,
      sessionToken: 'synthetic-studio-session-test-token-0002',
    });
    const cookiePair = first.issueCookie(request({ host: '127.0.0.1:4310' }))?.split(';', 1)[0];

    expect(
      restarted.authenticate(
        request({
          host: '127.0.0.1:4310',
          cookie: cookiePair,
          'x-synthetic-studio-request': '1',
        }),
      ),
    ).toBeNull();
  });
});
