import { rm } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type {
  DocumentAst,
  SyntheticPreviewTheme,
  VendorDocumentPresentation,
} from '@synthetic-emr/contracts';

import { PlaywrightPdfRenderProvider } from './index.js';

const outputRoot = path.resolve(import.meta.dirname, '../../../../tmp/vendor-preview-render-test');

const document: DocumentAst = {
  schemaVersion: '1.0',
  documentId: 'syn-document-preview-theme-example',
  documentType: 'allergy-profile',
  title: 'Allergy Profile',
  status: 'final',
  patientId: 'syn-patient-preview',
  episodeId: 'syn-episode-preview',
  encounterId: 'syn-encounter-preview',
  authorId: 'syn-actor-preview',
  authoredAt: '2026-07-22T10:00:00.000Z',
  signedAt: '2026-07-22T10:00:00.000Z',
  synthetic: true,
  watermark: 'SYNTHETIC - NOT FOR CLINICAL USE',
  sourceFactIds: ['syn-fact-preview'],
  sections: [
    {
      sectionId: 'allergy-profile-content',
      heading: 'Allergy Profile',
      blocks: [
        {
          type: 'table',
          columns: ['Reconciliation requirement', 'Status'],
          rows: [['No known medication allergies', 'Recorded']],
          evidenceAnchorId: 'anchor-allergy-profile-comparison',
          sourceFactIds: ['syn-fact-preview'],
        },
      ],
    },
  ],
  addenda: [],
};

function presentation(theme: SyntheticPreviewTheme): VendorDocumentPresentation {
  return {
    documentId: document.documentId,
    profileId:
      theme === 'synthetic-dense-form'
        ? 'careficient-inspired-authorized-v1'
        : theme === 'synthetic-banded'
          ? 'alayacare-inspired-public-v1'
          : theme === 'synthetic-sidebar'
            ? 'wellsky-inspired-public-v1'
            : 'generic-post-acute-v1',
    fidelityLevel: theme === 'generic-clinical' ? 'generic-industry' : 'vendor-inspired',
    syntheticPreviewTheme: theme,
    syntheticPreviewDisclosure:
      theme === 'generic-clinical'
        ? 'Generic controlled presentation.'
        : theme === 'synthetic-dense-form'
          ? 'Evidence-informed synthetic preview; not vendor-compatible or pixel-accurate.'
          : 'Synthetic preview theme for visual differentiation; not evidence of vendor appearance.',
    ...(theme === 'synthetic-dense-form'
      ? ({ layoutPattern: 'dense-monochrome-form' } as const)
      : {}),
    fidelityLabel:
      theme === 'generic-clinical'
        ? 'Generic industry profile'
        : 'Vendor-inspired from public evidence; not vendor-compatible',
    eyebrow:
      theme === 'synthetic-dense-form'
        ? 'Careficient-inspired Home Health Record'
        : theme === 'synthetic-banded'
          ? 'AlayaCare-inspired Home Care Record'
          : theme === 'synthetic-sidebar'
            ? 'WellSky-inspired Home Health Record'
            : 'Generic Post-Acute Record',
    patientBannerFieldOrder: [
      'patientId',
      'episodeId',
      'documentId',
      'status',
      'authoredAt',
      'signedAt',
    ],
    patientBannerLabels: {
      patientId: 'Patient token',
      episodeId: 'Episode token',
      documentId: 'Document ID',
      status: 'Status',
      authoredAt: 'Authored',
      signedAt: 'Signed',
    },
    sectionOrder: ['Allergy Profile'],
    accentColor: theme === 'synthetic-dense-form' ? '#bfbfbf' : '#1e5b74',
    evidenceClaimIds: [],
    unresolvedPropertyPaths: [],
    documentType: document.documentType,
    syntheticWatermarkRequired: true,
  };
}

afterEach(async () => rm(outputRoot, { recursive: true, force: true }));

describe('controlled synthetic preview themes', () => {
  it('renders four visibly distinct PDFs without claiming compatibility', async () => {
    const renderer = new PlaywrightPdfRenderProvider(30_000);
    const themes = [
      'generic-clinical',
      'synthetic-banded',
      'synthetic-sidebar',
      'synthetic-dense-form',
    ] as const;
    const results = await Promise.all(
      themes.map((theme) =>
        renderer.render({
          document,
          presentation: presentation(theme),
          outputPath: path.join(outputRoot, `${theme}.pdf`),
        }),
      ),
    );

    expect(new Set(results.map((result) => result.contentHash)).size).toBe(4);
    for (const result of results.slice(1)) {
      expect(result.extractedText.toLowerCase()).toMatch(
        /not evidence of vendor appearance|not vendor-compatible or pixel-accurate/,
      );
      expect(result.layoutWithinBounds).toBe(true);
    }
  }, 60_000);
});
