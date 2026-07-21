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
    expect(html).toContain('<details id="variant-issues-disclosure" class="issues-disclosure">');
    expect(html).not.toContain('id="variant-issues-disclosure" class="issues-disclosure" open');
    expect(html).toContain('id="variant-issues"');
    expect(html).toContain("item.artifactType==='expected-qa-ledger'");
    expect(html).toContain("finding.disposition!=='no-finding'");
    expect(html).toContain('const seenBundleRunIds=new Set()');
    expect(html).toContain("record.run.scenarioContentHash+'|'+record.bundle.producerVersion");
    expect(html).toContain('baseGroups.get(bundle.manifest.targetedVariantRequest.baseRunId)');
    expect(html).toContain("fact('Pipeline',producerVersions.join(', '))");
    expect(html).toContain("element('span','variant-bundle',bundle.manifest.runId)");
    expect(html).toContain('id="targeted-variant-form"');
    expect(html).toContain('id="suggest-targeted-variant"');
    expect(html).toContain("+'/targeted-variant-suggestion'");
    expect(html).toContain("+'/targeted-variants'");
    expect(html).toContain("variant==='base'?'Base documents'");
    expect(html).toContain("folderButton.dataset.testid='open-variant-folder'");
    expect(html).toContain("bundle.base+'/reveal-documents'");
    expect(html).toContain("split('--')");
    expect(html).toContain('loadDocumentLibrary');
    expect(html).toContain('crypto.randomUUID()');
    expect(html).toContain('generationEligibility');
    expect(html).toContain('Patient profiles');
    expect(html).toContain('What you are creating');
    expect(html).toContain('id="draft-documents" multiple');
    expect(html).toContain('id="draft-domains" multiple');
    expect(html).not.toContain('Document obligations (comma separated)');
    expect(html).not.toContain('Assessment domains (comma separated)');
    expect(html).toContain('id="suggest-scenario"');
    expect(html).toContain('/v1/authoring/scenario-suggestion');
    expect(html).toContain('The offline recorded assistant');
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
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
    expect(script).toBeDefined();
    expect(() => new Function(script!)).not.toThrow();
  });

  it('explains when instruction-aware Codex authoring is configured', () => {
    const html = generationStudioHtml({ authoringAssistantProvider: 'codex-cli' });
    expect(html).toContain('The configured Codex assistant can revise this draft');
    expect(html).not.toContain('The offline recorded assistant');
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
