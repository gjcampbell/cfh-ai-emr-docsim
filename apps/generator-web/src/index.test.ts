import { describe, expect, it } from 'vitest';

import { generationStudioHtml } from './index.js';

describe('Generation Studio shell', () => {
  it('exposes the three controlled workflows and the synthetic-use warning', () => {
    const html = generationStudioHtml();
    expect(html).toContain('SYNTHETIC - NOT FOR CLINICAL USE');
    expect(html).toContain('data-panel="runs"');
    expect(html).toContain('data-panel="generate"');
    expect(html).toContain('data-panel="archetypes"');
    expect(html).toContain('generationEligibility');
    expect(html).not.toContain('local-test-bearer-token');
  });
});
