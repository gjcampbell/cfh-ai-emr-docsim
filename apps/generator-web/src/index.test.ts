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
    expect(html).toContain('id="document-format"');
    expect(html).toContain('<script src="/assets/monaco/vs/loader.js"></script>');
    expect(html).toContain('id="document-json-viewer"');
    expect(html).toContain('monaco.editor.create');
    expect(html).toContain("language:'json'");
    expect(html).toContain('jsonPreviewEditor.setValue');
    expect(html).toContain('canonicalOccurrenceAt');
    expect(html).toContain('formatLabels');
    expect(html).toContain('localeCompare(right.title)');
    expect(html).not.toContain("content:'PDF'");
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
    expect(html).toContain('id="scenario-profile"');
    expect(html).toContain('Saved patient profile');
    expect(html).toContain('id="template-field"');
    expect(html).toContain('Starting template');
    expect(html).not.toContain('Controlled materialization baseline');
    expect(html).toContain('the Studio never substitutes an unrelated patient');
    expect(html).toContain("q('#template-field').classList.toggle('hidden',Boolean(draft))");
    expect(html).toContain("q('#template').disabled=Boolean(draft)");
    expect(html).toContain("+'/scenario-suggestion'");
    expect(html).toContain('compatibleScenarioTemplates');
    expect(html).toContain("All '+draft.candidate.documentObligations.length");
    expect(html).toContain('id="vendor-profile"');
    expect(html).toContain('Document presentation profile');
    expect(html).toContain("api('/v1/vendor-profiles')");
    expect(html).toContain('Creating and editing presentation profiles is repository-managed');
    expect(html).toContain('synthetic preview');
    expect(html).toContain("profile.fidelityLevel==='vendor-inspired'");
    expect(html).toContain('id="scenario-form-editor"');
    expect(html).toContain('id="scenario-form-tab"');
    expect(html).toContain('id="scenario-json-tab"');
    expect(html).toContain('scenarioFormField');
    expect(html).toContain('resolveScenarioSchema');
    expect(html).toContain('id="scenario-json-editor"');
    expect(html).toContain('scenarioEditor=monaco.editor.create');
    expect(html).toContain('monaco.languages.json.jsonDefaults.setDiagnosticsOptions');
    expect(html).toContain("api('/v1/schemas/scenario')");
    expect(html).toContain('setScenarioJson');
    expect(html).toContain('scenarioValue');
    expect(html).not.toContain('<textarea id="scenario-json"');
    expect(html).not.toContain('id="scenario-id"');
    expect(html).not.toContain('id="apply-identity"');
    expect(html).toContain('Scenario ID and reproducibility seed are assigned automatically');
    expect(html).toContain('updateScenarioActions');
    expect(html).toContain('sourceProfile?.draftId===draft.draftId');
    expect(html).toContain('no IDT care plan or unrelated heart-failure facts will be added');
    expect(html).toContain('Use to create scenario');
    expect(html).toContain('The offline recorded assistant');
    expect(html).toContain('Connected automatically');
    expect(html).toContain("'x-synthetic-studio-request':'1'");
    expect(html).toContain("credentials:'same-origin'");
    expect(html).toContain('studioSessionRefreshPromise');
    expect(html).toContain("fetch('/generation-studio'");
    expect(html).toContain('response.status===401');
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
