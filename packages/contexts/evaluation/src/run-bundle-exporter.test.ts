import { describe, expect, it } from 'vitest';

import {
  GENERATION_PIPELINE_VERSION,
  documentArtifactStem,
  runBundleId,
  type RunBundleIdentity,
} from './run-bundle-exporter.js';

const identity: RunBundleIdentity = {
  scenarioId: 'HH-HF-001',
  scenarioContentHash: 'scenario-a',
  seed: 42,
  variant: 'positive',
  configurationHash: 'configuration-a',
  vendorProfileLockHash: 'profile-a',
};

describe('runBundleId', () => {
  it('uses the current output-affecting pipeline release in generation provenance', () => {
    expect(GENERATION_PIPELINE_VERSION).toBe('0.11.0');
  });

  it('keeps legacy names for defaults and gives scheduled occurrences collision-free names', () => {
    expect(documentArtifactStem({ documentType: 'rn-visit-note' })).toBe('rn-visit-note');
    expect(
      documentArtifactStem({ documentType: 'rn-visit-note', occurrenceId: 'rn-visit-02' }),
    ).toBe('rn-visit-note--rn-visit-02');
  });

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
