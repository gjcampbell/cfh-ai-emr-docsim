import { describe, expect, it } from 'vitest';

import { ccdaXmlPathForMetadata } from './main.js';

describe('run-bundle validation paths', () => {
  it('pairs occurrence-specific C-CDA metadata with its exact XML artifact', () => {
    expect(
      ccdaXmlPathForMetadata('exports/ccda/rn-visit-note--rn-visit-note-scheduled-11.json'),
    ).toBe('exports/ccda/rn-visit-note--rn-visit-note-scheduled-11.xml');
    expect(ccdaXmlPathForMetadata('exports/ccda/plan-of-care.json')).toBe(
      'exports/ccda/plan-of-care.xml',
    );
  });
});
