import { mkdir, mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveHostOutputDirectory } from './host-folder-bridge.js';

describe('resolveHostOutputDirectory', () => {
  it('accepts CLI and scoped service bundle PDF directories under output/runs', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'synthetic-emr-host-bridge-'));
    const cli = path.join(root, 'HH-LONG-HF-001', 'syn-run-cli', 'documents', 'pdf');
    const service = path.join(
      root,
      'syn-tenant-local',
      'syn-workspace-default',
      'syn-run-service',
      'documents',
      'pdf',
    );
    await Promise.all([mkdir(cli, { recursive: true }), mkdir(service, { recursive: true })]);

    await expect(
      resolveHostOutputDirectory(root, 'HH-LONG-HF-001/syn-run-cli/documents/pdf'),
    ).resolves.toBe(await realpath(cli));
    await expect(
      resolveHostOutputDirectory(
        root,
        'syn-tenant-local/syn-workspace-default/syn-run-service/documents/pdf',
      ),
    ).resolves.toBe(await realpath(service));
  });

  it('rejects traversal and non-document directories', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'synthetic-emr-host-bridge-'));
    await expect(resolveHostOutputDirectory(root, '../private/documents/pdf')).rejects.toThrow(
      'not a bundle PDF directory',
    );
    await expect(
      resolveHostOutputDirectory(root, 'HH-LONG-HF-001/syn-run-cli/artifacts/json'),
    ).rejects.toThrow('not a bundle PDF directory');
  });
});
