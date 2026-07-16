import { describe, expect, it } from 'vitest';

import { runBundleId, type RunBundleIdentity } from './run-bundle-exporter.js';

const identity: RunBundleIdentity = {
  scenarioId: 'HH-HF-001',
  scenarioContentHash: 'scenario-a',
  seed: 42,
  variant: 'positive',
  configurationHash: 'configuration-a',
  vendorProfileLockHash: 'profile-a',
};

describe('runBundleId', () => {
  it('is stable for identical deterministic inputs', () => {
    expect(runBundleId({ ...identity })).toBe(runBundleId(identity));
  });

  it('changes when scenario content or generation provenance changes', () => {
    expect(runBundleId({ ...identity, scenarioContentHash: 'scenario-b' })).not.toBe(
      runBundleId(identity),
    );
    expect(runBundleId({ ...identity, configurationHash: 'configuration-b' })).not.toBe(
      runBundleId(identity),
    );
  });
});
