import { describe, expect, it } from 'vitest';

import { codexGenerationArguments, sanitizedCodexEnvironment } from './index.js';

describe('Codex CLI generation policy', () => {
  it('keeps clinical content on stdin and locks down the non-interactive invocation', () => {
    const args = codexGenerationArguments('schema.json', 'result.json', 'configured-model', 'max');
    expect(args.slice(0, 2)).toEqual(['exec', '-']);
    expect(args).toContain('--ephemeral');
    expect(args).toContain('--ignore-user-config');
    expect(args).toContain('--ignore-rules');
    expect(args).toContain('read-only');
    expect(args).toContain('approval_policy="never"');
    expect(args).toContain('web_search="disabled"');
    expect(args).toContain('model_reasoning_effort="max"');
    expect(args).toContain('configured-model');
    expect(args.join(' ')).not.toContain('patient');
  });

  it('does not expose unrelated host secrets to the child process', () => {
    const environment = sanitizedCodexEnvironment({
      PATH: 'safe-path',
      SYSTEMROOT: 'safe-root',
      AWS_SECRET_ACCESS_KEY: 'do-not-copy',
      CODEX_API_KEY: 'do-not-copy',
      DATABASE_URL: 'do-not-copy',
    });
    expect(environment['PATH']).toBe('safe-path');
    expect(environment['SYSTEMROOT']).toBe('safe-root');
    expect(environment['AWS_SECRET_ACCESS_KEY']).toBeUndefined();
    expect(environment['CODEX_API_KEY']).toBeUndefined();
    expect(environment['DATABASE_URL']).toBeUndefined();
  });
});
