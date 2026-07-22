import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DocumentsPanel } from './documents-panel.js';
import { generationStudioHtml } from './index.js';
import type { BrowserBundle, GenerationRun, LibraryEntry } from './model.js';
import type { StudioApiClient } from './studio-api.js';

const repositoryRoot = path.resolve(import.meta.dirname, '../../..');

const run: GenerationRun = {
  campaignId: 'syn-campaign-test',
  completedAt: '2026-07-22T14:30:00.000Z',
  generationRunRecordId: 'syn-generation-run-test',
  publishedBundles: [{ runId: 'syn-run-test' }],
  requestedAt: '2026-07-22T14:00:00.000Z',
  scenarioContentHash: 'a'.repeat(64),
  scenarioId: 'HH-REACT-TEST',
  status: 'completed',
};

const bundle: BrowserBundle = {
  base: '/v1/generation-runs/syn-generation-run-test/bundles/syn-run-test',
  configurationHash: 'b'.repeat(64),
  documents: {
    'syn-document-test': {
      canonicalOccurrenceAt: '2026-07-21T12:00:00.000Z',
      documentId: 'syn-document-test',
      documentType: 'rn-visit-note',
      formats: [
        {
          artifactId: 'syn-document-test-pdf',
          artifactType: 'pdf',
          contentType: 'application/pdf',
        },
      ],
      title: 'Synthetic RN Visit Note',
    },
  },
  expectedQa: { findings: [] },
  generationRunRecordId: run.generationRunRecordId,
  manifest: {
    artifacts: [],
    runId: 'syn-run-test',
    variant: 'base',
  },
  producerVersion: 'synthetic-emr-factory-test',
};

const entry: LibraryEntry = {
  documentTypes: ['rn-visit-note'],
  key: 'syn-library-entry-test',
  profileName: 'Synthetic Recovery',
  run,
  scenario: undefined,
  variants: { base: bundle },
};

const unusedApiClient: StudioApiClient = {
  api: async <T,>(): Promise<T> => {
    throw new Error('API calls are not expected during static rendering.');
  },
  blob: async (): Promise<Blob> => {
    throw new Error('API calls are not expected during static rendering.');
  },
};

describe('Generation Studio React client', () => {
  it('serves a React/Vite shell without exposing local credentials', () => {
    const html = generationStudioHtml({
      automaticLocalSession: true,
      canOpenBundleFolders: true,
      authoringAssistantProvider: 'codex-cli',
    });
    expect(html).toContain('SYNTHETIC - NOT FOR CLINICAL USE');
    expect(html).toContain('id="root"');
    expect(html).toContain('id="generation-studio-bootstrap"');
    expect(html).toContain('"automaticLocalSession":true');
    expect(html).toContain('"canOpenBundleFolders":true');
    expect(html).toContain('"authoringAssistantProvider":"codex-cli"');
    expect(html).toContain('<script type="module" src="/assets/studio/app.js"></script>');
    expect(html).toContain('<link rel="stylesheet" href="/assets/studio/style.css">');
    expect(html).toContain('<script src="/assets/monaco/vs/loader.js"></script>');
    expect(html).not.toContain('Local bearer token');
    expect(html).not.toContain('sessionStorage');
    expect(html).not.toContain('local-test-bearer-token');
  });

  it('renders bundle rows collapsed and normal-weight with the requested compact label', async () => {
    const html = renderToStaticMarkup(
      <DocumentsPanel
        apiClient={unusedApiClient}
        canOpenBundleFolders
        library={[entry]}
        loading={false}
        onQueuedVariant={async () => undefined}
        onRefresh={async () => undefined}
        setStatus={() => undefined}
        status={{ text: '' }}
      />,
    );
    expect(html).toContain('<details class="case-tree">');
    expect(html).not.toContain('<details class="case-tree" open=""');
    expect(html).toContain('HH-REACT-TEST · 1 doc types · Jul 22, 2026');
    expect(html).toContain('Patient profile');
    expect(html).toContain('Synthetic Recovery');
    expect(html).toContain('data-testid="open-variant-folder"');

    const styles = await readFile(path.join(import.meta.dirname, 'styles.css'), 'utf8');
    expect(styles).toMatch(/\.bundle-summary\s*\{[^}]*font-weight:\s*400;/s);
    expect(styles).not.toMatch(/\.bundle-summary\s*\{[^}]*font-weight:\s*(?:[6-9]00|bold)/s);
  });

  it('retains the explicit connection mode when an automatic session is unavailable', () => {
    const html = generationStudioHtml();
    expect(html).toContain('"automaticLocalSession":false');
    expect(html).toContain('Connect to load');
    expect(html).not.toContain('Connected automatically');
  });

  it('uses Vite for the React production client and keeps the UI root entry point', async () => {
    const [webPackage, rootPackage, viteConfig, client] = await Promise.all([
      readFile(path.join(import.meta.dirname, '..', 'package.json'), 'utf8').then(
        (value) => JSON.parse(value) as { readonly scripts: Readonly<Record<string, string>> },
      ),
      readFile(path.join(repositoryRoot, 'package.json'), 'utf8').then(
        (value) => JSON.parse(value) as { readonly scripts: Readonly<Record<string, string>> },
      ),
      readFile(path.join(import.meta.dirname, '..', 'vite.config.ts'), 'utf8'),
      readFile(path.join(import.meta.dirname, 'client.tsx'), 'utf8'),
    ]);
    expect(webPackage.scripts.build).toContain('vite build');
    expect(webPackage.scripts.dev).toContain('vite');
    expect(viteConfig).toContain("base: '/assets/studio/'");
    expect(viteConfig).toContain("entryFileNames: 'app.js'");
    expect(client).toContain("import { createRoot } from 'react-dom/client'");
    expect(client).toContain('createRoot(rootElement).render(<App');
    expect(rootPackage.scripts.ui).toBe('node tools/start-generation-studio.mjs');
    expect(rootPackage.scripts.dev).toBe(rootPackage.scripts.ui);
    expect(rootPackage.scripts['ui:logs']).toContain('generator-api generator-worker');
    expect(rootPackage.scripts['ui:stop']).toBe('node tools/stop-generation-studio.mjs');
  });
});
