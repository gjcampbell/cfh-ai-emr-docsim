import { describe, expect, it } from 'vitest';

import { generationStudioHtml } from './index.js';

describe('Generation Studio shell', () => {
  it('opens with a compact document-centric browser and keeps run history separate', () => {
    const html = generationStudioHtml({ automaticLocalSession: true });
    expect(html).toContain('SYNTHETIC - NOT FOR CLINICAL USE');
    expect(html).toContain('data-panel="documents"');
    expect(html).toContain('data-panel="runs"');
    expect(html).toContain('data-panel="generate"');
    expect(html).toContain('data-panel="archetypes"');
    expect(html).toContain('Patient profile');
    expect(html).toContain('id="document-tree"');
    expect(html).toContain('id="variant-switcher"');
    expect(html).toContain('loadDocumentLibrary');
    expect(html).toContain('crypto.randomUUID()');
    expect(html).toContain('generationEligibility');
    expect(html).toContain('Connected automatically');
    expect(html).toContain("'x-synthetic-studio-request':'1'");
    expect(html).toContain("credentials:'same-origin'");
    expect(html).not.toContain('Local bearer token');
    expect(html).not.toContain('id="tenant"');
    expect(html).not.toContain('id="workspace"');
    expect(html).not.toContain('sessionStorage');
    expect(html).not.toContain('local-test-bearer-token');
    expect(html).not.toContain('class="masthead"');
    expect(html).not.toContain('Controlled synthetic record factory');
  });

  it('retains an explicit connection form when an automatic local session is unavailable', () => {
    const html = generationStudioHtml();
    expect(html).toContain('Local bearer token');
    expect(html).toContain('id="tenant"');
    expect(html).toContain('id="workspace"');
    expect(html).toContain('sessionStorage');
  });
});
