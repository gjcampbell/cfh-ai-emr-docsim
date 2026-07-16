import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { FilesystemEvidenceStore } from './index.js';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('filesystem evidence store', () => {
  it('is idempotent for identical content and rejects replacement', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'synthetic-emr-evidence-'));
    roots.push(root);
    const store = new FilesystemEvidenceStore(root);
    await store.putJson('sources/example.json', { value: 1 });
    await expect(store.putJson('sources/example.json', { value: 1 })).resolves.toMatch(
      /^[a-f0-9]{64}$/,
    );
    await expect(store.putJson('sources/example.json', { value: 2 })).rejects.toThrow(/Immutable/);
  });

  it('rejects path traversal', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'synthetic-emr-evidence-'));
    roots.push(root);
    const store = new FilesystemEvidenceStore(root);
    await expect(store.putJson('../escape.json', {})).rejects.toThrow(/escapes/);
  });
});
