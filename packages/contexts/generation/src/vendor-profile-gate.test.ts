import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { VendorProfile } from '@synthetic-emr/contracts';

import { assertProfileGenerationEligible } from './index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

async function profile(name: string): Promise<VendorProfile> {
  return JSON.parse(
    await readFile(path.join(root, 'catalogs', 'vendor-profiles', `${name}.json`), 'utf8'),
  ) as VendorProfile;
}

describe('vendor profile generation gate', () => {
  it('allows the published generic profile', async () => {
    const generic = await profile('generic-post-acute-v1');
    expect(() => assertProfileGenerationEligible(generic, 'home-health')).not.toThrow();
  });

  it('blocks candidate public-evidence profiles pending independent review', async () => {
    const wellsky = await profile('wellsky-inspired-public-v1');
    expect(() => assertProfileGenerationEligible(wellsky, 'home-health')).toThrow(/candidate/);
  });
});
