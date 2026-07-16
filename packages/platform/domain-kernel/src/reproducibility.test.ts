import { describe, expect, it } from 'vitest';

import { clinicalQuantity, deriveSubseed, sha256, stableStringify, syntheticId } from './index.js';

describe('reproducibility primitives', () => {
  it('normalizes object key order before hashing', () => {
    expect(stableStringify({ b: 2, a: 1 })).toBe('{"a":1,"b":2}');
    expect(sha256({ b: 2, a: 1 })).toBe(sha256({ a: 1, b: 2 }));
  });

  it('derives stable synthetic identifiers and sub-seeds', () => {
    expect(syntheticId('Patient', { seed: 7 })).toMatch(/^syn-patient-[a-f0-9]{12}$/);
    expect(deriveSubseed(7, 'patient')).toBe(deriveSubseed(7, 'patient'));
  });

  it('rejects unsafe clinical quantities', () => {
    expect(clinicalQuantity(2, 'L/min')).toEqual({ value: 2, unit: 'L/min' });
    expect(() => clinicalQuantity(101, 'percent')).toThrow(RangeError);
  });
});
