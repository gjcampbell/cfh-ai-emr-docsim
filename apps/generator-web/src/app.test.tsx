import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DocumentsPanel } from './documents-panel.js';
import { generationStudioHtml } from './index.js';
import { buildDocumentLibrary, dateTime, preferredDocumentFormat } from './model.js';
import type {
  BrowserBundle,
  GenerationRun,
  LibraryEntry,
  PatientProfile,
  ScenarioSpecification,
} from './model.js';
import { ProfilesPanel } from './profiles-panel.js';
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

const medicationDocument = {
  canonicalOccurrenceAt: '2026-07-21T12:05:00.000Z',
  documentId: 'syn-document-medication-profile-test',
  documentType: 'medication-profile',
  formats: [
    {
      artifactId: 'syn-document-medication-profile-test-pdf',
      artifactType: 'pdf',
      contentType: 'application/pdf',
    },
  ],
  title: 'Synthetic Medication Profile',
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

  it('renders bundle rows collapsed with a truncating scenario and right-aligned metadata', async () => {
    const html = renderToStaticMarkup(
      <DocumentsPanel
        apiClient={unusedApiClient}
        library={[entry]}
        loading={false}
        onCreateCompleteBase={() => undefined}
        onQueuedVariant={async () => undefined}
        onRefresh={async () => undefined}
        setStatus={() => undefined}
        status={{ text: '' }}
      />,
    );
    expect(html).toContain('<details class="case-tree">');
    expect(html).not.toContain('<details class="case-tree" open=""');
    expect(html).toContain(
      '<span class="bundle-scenario" title="HH-REACT-TEST">HH-REACT-TEST</span>',
    );
    expect(html).toContain('<span class="bundle-document-count">· 1 doc types</span>');
    expect(html).toContain(
      `<time class="bundle-created-at" dateTime="${run.requestedAt}">· ${dateTime(run.requestedAt)}</time>`,
    );
    expect(html).toContain('Patient profile');
    expect(html).toContain('Synthetic Recovery');
    expect(html).toContain('data-testid="download-variant-documents"');
    expect(html).toContain(
      'aria-label="Download all Rendered PDF documents in this variant as a ZIP"',
    );
    expect(html).toContain('class="variant-download-icon"');
    expect(html).not.toContain('Download Rendered PDF ZIP');
    expect(html).not.toContain('Open folder');
    expect(html).toContain('Create a complete base bundle');
    expect(html).toContain('they cannot add missing routine documents');
    expect(html).not.toContain('Create immutable variant');

    const styles = await readFile(path.join(import.meta.dirname, 'styles.css'), 'utf8');
    expect(styles).toMatch(/\.bundle-summary\s*\{[^}]*font-weight:\s*400;/s);
    expect(styles).not.toMatch(/\.bundle-summary\s*\{[^}]*font-weight:\s*(?:[6-9]00|bold)/s);
    expect(styles).toMatch(/\.bundle-scenario\s*\{[^}]*text-overflow:\s*ellipsis;/s);
    expect(styles).toMatch(
      /\.bundle-document-count,\s*\.bundle-created-at\s*\{[^}]*text-align:\s*right;/s,
    );
    expect(styles).toMatch(/\.variant-download\s*\{[^}]*width:\s*34px;[^}]*height:\s*34px;/s);
    expect(
      preferredDocumentFormat(
        {
          ...bundle.documents['syn-document-test']!,
          formats: [
            ...bundle.documents['syn-document-test']!.formats,
            {
              artifactId: 'syn-document-test-json',
              artifactType: 'document-ast',
              contentType: 'application/json',
            },
          ],
        },
        'document-ast',
      )?.artifactType,
    ).toBe('document-ast');
    const panelSource = await readFile(
      path.join(import.meta.dirname, 'documents-panel.tsx'),
      'utf8',
    );
    expect(panelSource).toContain('/documents.zip?artifactType=');
    expect(panelSource).toContain('previewFormat(selectedBundle, selectedDocument, format, true)');
  });

  it('offers a controlled failure variant from a pair of clean base documents', () => {
    const pairedBundle: BrowserBundle = {
      ...bundle,
      documents: {
        ...bundle.documents,
        [medicationDocument.documentId]: medicationDocument,
      },
    };
    const html = renderToStaticMarkup(
      <DocumentsPanel
        apiClient={unusedApiClient}
        library={[
          {
            ...entry,
            documentTypes: ['medication-profile', 'rn-visit-note'],
            variants: { base: pairedBundle },
          },
        ]}
        loading={false}
        onCreateCompleteBase={() => undefined}
        onQueuedVariant={async () => undefined}
        onRefresh={async () => undefined}
        setStatus={() => undefined}
        status={{ text: '' }}
      />,
    );

    expect(html).toContain('Create a targeted failure variant');
    expect(html).toContain('Compare with another document');
    expect(html).toContain('Synthetic Medication Profile');
    expect(html).toContain('Create immutable variant');
    expect(html).toContain('MED-001');
    expect(html).toContain('Create complete base bundle instead');
  });

  it('gives the Documents workspace full-width, independently scrolling panes and a tall preview', async () => {
    const styles = await readFile(path.join(import.meta.dirname, 'styles.css'), 'utf8');

    expect(styles).toMatch(/\.shell\s*\{[^}]*max-width:\s*none;/s);
    expect(styles).toMatch(
      /\.documents-layout\s*\{[^}]*grid-template-columns:\s*minmax\([^;]+minmax\(0,\s*1fr\);/s,
    );
    expect(styles).toMatch(/\.viewer-card\s*\{[^}]*height:\s*calc\(100vh - 98px\);/s);
    expect(styles).toMatch(/\.viewer-card\s*\{[^}]*overflow-y:\s*auto;/s);
    expect(styles).toMatch(/\.preview-container\s*\{[^}]*height:\s*90vh;/s);
  });

  it('orders document bundles by creation time descending', () => {
    const newerRun: GenerationRun = {
      ...run,
      generationRunRecordId: 'syn-generation-run-newer',
      requestedAt: '2026-07-23T14:00:00.000Z',
      scenarioContentHash: 'c'.repeat(64),
      scenarioId: 'HH-NEWER-TEST',
    };
    const newerBundle: BrowserBundle = {
      ...bundle,
      generationRunRecordId: newerRun.generationRunRecordId,
      manifest: { ...bundle.manifest, runId: 'syn-run-newer' },
    };
    const ordered = buildDocumentLibrary([
      { bundle, run, scenario: undefined },
      { bundle: newerBundle, run: newerRun, scenario: undefined },
    ]);

    expect(ordered.map((item) => item.run.scenarioId)).toEqual(['HH-NEWER-TEST', 'HH-REACT-TEST']);
  });

  it('presents patient profiles as immediately usable layperson records', () => {
    const profile: PatientProfile = {
      profileId: 'syn-patient-profile-123456789abc',
      name: "Maria's stroke recovery",
      description: 'An older synthetic patient returning home after a stroke for rehabilitation.',
      clinicalModel: 'post-stroke-home-health-rehabilitation',
      ageRange: [68, 82],
      complexity: 'high',
      profileContentHash: 'd'.repeat(64),
      revision: 1,
    };
    const html = renderToStaticMarkup(
      <ProfilesPanel
        apiClient={unusedApiClient}
        assistantProvider="recorded"
        loading={false}
        onRefresh={async () => undefined}
        onUseProfile={() => undefined}
        profiles={[profile]}
      />,
    );

    expect(html).toContain('Patient profile name');
    expect(html).toContain('What should this patient be like? (optional)');
    expect(html).toContain('Maria&#x27;s stroke recovery');
    expect(html).toContain('Use to create scenario');
    expect(html).not.toContain(profile.profileId);
    expect(html).not.toContain(profile.clinicalModel);
    expect(html).not.toContain('Submit for review');
    expect(html).not.toContain('not-published');
  });

  it('describes the configured authoring provider as an LLM', () => {
    const html = renderToStaticMarkup(
      <ProfilesPanel
        apiClient={unusedApiClient}
        assistantProvider="codex-cli"
        loading={false}
        onRefresh={async () => undefined}
        onUseProfile={() => undefined}
        profiles={[]}
      />,
    );

    expect(html).toContain('Create patient profile with LLM');
    expect(html).toContain('The configured LLM builds an original');
    expect(html).not.toContain('Create patient profile with Codex');
  });

  it('retains the explicit connection mode when an automatic session is unavailable', () => {
    const html = generationStudioHtml();
    expect(html).toContain('"automaticLocalSession":false');
    expect(html).toContain('Connect to load');
    expect(html).not.toContain('Connected automatically');
  });

  it('uses Vite for the React production client and keeps the UI root entry point', async () => {
    const [webPackage, rootPackage, viteConfig, client, tiltFile] = await Promise.all([
      readFile(path.join(import.meta.dirname, '..', 'package.json'), 'utf8').then(
        (value) => JSON.parse(value) as { readonly scripts: Readonly<Record<string, string>> },
      ),
      readFile(path.join(repositoryRoot, 'package.json'), 'utf8').then(
        (value) => JSON.parse(value) as { readonly scripts: Readonly<Record<string, string>> },
      ),
      readFile(path.join(import.meta.dirname, '..', 'vite.config.ts'), 'utf8'),
      readFile(path.join(import.meta.dirname, 'client.tsx'), 'utf8'),
      readFile(path.join(repositoryRoot, 'Tiltfile'), 'utf8'),
    ]);
    expect(webPackage.scripts.build).toContain('vite build');
    expect(webPackage.scripts.dev).toContain('vite');
    expect(viteConfig).toContain("base: '/assets/studio/'");
    expect(viteConfig).toContain("entryFileNames: 'app.js'");
    expect(client).toContain("import { createRoot } from 'react-dom/client'");
    expect(client).toContain('createRoot(rootElement).render(<App');
    expect(rootPackage.scripts.ui).toBe('tilt up --port 10351');
    expect(rootPackage.scripts.dev).toBe(rootPackage.scripts.ui);
    expect(rootPackage.scripts['ui:logs']).toBe(
      'tilt logs -f --port 10351 generator-api generator-worker',
    );
    expect(rootPackage.scripts['ui:status']).toBe('tilt get --port 10351 uiresources');
    expect(rootPackage.scripts['ui:stop']).toBe('tilt down');
    expect(tiltFile).toContain(
      "link('http://127.0.0.1:4310/generation-studio', 'Open Generation Studio')",
    );
    expect(tiltFile).toContain("cmd='pnpm --filter @synthetic-emr/generator-web build:client'");
    expect(tiltFile).toContain(
      "serve_cmd=['node', '--import', 'tsx', 'apps/generator-api/src/main.ts']",
    );
    expect(tiltFile).toContain(
      "serve_cmd=['node', '--import', 'tsx', 'apps/generator-worker/src/main.ts']",
    );
    expect(tiltFile).not.toContain("serve_cmd='pnpm service:api'");
    expect(tiltFile).not.toContain("serve_cmd='pnpm service:worker'");
  });
});
