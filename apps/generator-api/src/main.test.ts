import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { publicationRelativeDirectory } from './main.js';

describe('publicationRelativeDirectory', () => {
  it('passes only a publication-root-relative directory to the local host bridge', () => {
    const root = path.resolve('output/runs');
    expect(
      publicationRelativeDirectory(
        root,
        path.join(root, 'HH-LONG-HF-001', 'syn-run-example', 'documents', 'pdf'),
      ),
    ).toBe('HH-LONG-HF-001/syn-run-example/documents/pdf');
  });

  it('rejects directories outside the shared publication root', () => {
    const root = path.resolve('output/runs');
    expect(() => publicationRelativeDirectory(root, path.resolve('output/private'))).toThrow(
      'outside the filesystem publication root',
    );
  });
});
