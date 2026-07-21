import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { generationStudioHtml } from './index.js';

const repositoryRoot = path.resolve(import.meta.dirname, '../../..');

describe('Generation Studio shell', () => {
  it('opens with a variant-first document browser and keeps run history separate', () => {
    const html = generationStudioHtml({
      automaticLocalSession: true,
      canOpenBundleFolders: true,
    });
    expect(html).toContain('SYNTHETIC - NOT FOR CLINICAL USE');
    expect(html).toContain('data-panel="documents"');
    expect(html).toContain('data-panel="runs"');
    expect(html).toContain('data-panel="generate"');
    expect(html).toContain('data-panel="archetypes"');
    expect(html).toContain('Patient profile');
    expect(html).toContain('id="document-tree"');
    expect(html).toContain('Patient profile → scenario → variant → document');
    expect(html).toContain('variantDefinitions');
    expect(html).toContain('Contains controlled documentation defects');
    expect(html).toContain('Clean comparison packet derived from the same case and seed');
    expect(html).toContain('class="variant-details hidden"');
    expect(html).toContain('id="variant-issues"');
    expect(html).toContain("item.artifactType==='expected-qa-ledger'");
    expect(html).toContain("finding.disposition!=='no-finding'");
    expect(html).toContain('const bundleSetKey=run.publishedBundles.map(locator=>locator.runId)');
    expect(html).toContain("fact('Pipeline',producerVersions.join(', '))");
    expect(html).toContain("element('span','variant-bundle',bundle.manifest.runId)");
    expect(html).toContain("folderButton.dataset.testid='open-variant-folder'");
    expect(html).toContain("bundle.base+'/reveal-documents'");
    expect(html).toContain("split('--')");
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
    expect(html).not.toContain("folderButton.dataset.testid='open-variant-folder'");
  });

  it('makes the UI the obvious root development entry point', async () => {
    const rootPackage = JSON.parse(
      await readFile(path.join(repositoryRoot, 'package.json'), 'utf8'),
    ) as { readonly scripts: Readonly<Record<string, string>> };
    expect(rootPackage.scripts['ui']).toBe('node tools/start-generation-studio.mjs');
    expect(rootPackage.scripts['dev']).toBe(rootPackage.scripts['ui']);
    expect(rootPackage.scripts['ui:logs']).toContain('generator-api generator-worker');
    expect(rootPackage.scripts['ui:stop']).toBe('node tools/stop-generation-studio.mjs');
    expect(rootPackage.scripts['cli:dev']).toContain('apps/generator-cli');
  });
});
