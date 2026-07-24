import { createHash } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { chromium } from 'playwright';

import type {
  DocumentAst,
  DocumentBlock,
  VendorDocumentPresentation,
} from '@synthetic-emr/contracts';
import {
  PdfRenderProvider,
  ProviderError,
  type PdfRenderRequest,
  type PdfRenderResult,
} from '@synthetic-emr/provider-contracts';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function renderBlock(block: DocumentBlock): string {
  switch (block.type) {
    case 'field-list':
      return `<dl>${block.fields.map((field) => `<div class="field" id="${escapeHtml(field.evidenceAnchorId)}"><dt>${escapeHtml(field.label)}</dt><dd>${escapeHtml(field.value)}</dd></div>`).join('')}</dl>`;
    case 'narrative':
      return `<p class="narrative" id="${escapeHtml(block.evidenceAnchorId)}">${escapeHtml(block.text)}</p>`;
    case 'notice':
      return `<div class="notice ${block.tone}" id="${escapeHtml(block.evidenceAnchorId)}">${escapeHtml(block.text)}</div>`;
    case 'table':
      return `<table id="${escapeHtml(block.evidenceAnchorId)}"><thead><tr>${block.columns.map((column) => `<th>${escapeHtml(column)}</th>`).join('')}</tr></thead><tbody>${block.rows.length ? block.rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${block.columns.length}" class="empty">No active entries</td></tr>`}</tbody></table>`;
  }
}

function presentationFor(
  document: DocumentAst,
  presentation?: VendorDocumentPresentation,
): VendorDocumentPresentation {
  return (
    presentation ?? {
      profileId: 'generic-post-acute-v1',
      fidelityLevel: 'generic-industry',
      syntheticPreviewTheme: 'generic-clinical',
      syntheticPreviewDisclosure: 'Generic controlled presentation.',
      fidelityLabel: 'Generic industry profile',
      eyebrow: 'Generic Clinical Record',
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
      sectionOrder: document.sections.map((section) => section.heading),
      accentColor: '#1e5b74',
      evidenceClaimIds: [],
      unresolvedPropertyPaths: [],
      documentType: document.documentType,
      syntheticWatermarkRequired: true,
    }
  );
}

function htmlFor(
  document: DocumentAst,
  requestedPresentation?: VendorDocumentPresentation,
): string {
  const presentation = presentationFor(document, requestedPresentation);
  const previewTheme = presentation.syntheticPreviewTheme ?? 'generic-clinical';
  const themeClass = `theme-${previewTheme}`;
  const layoutClass = `layout-${presentation.layoutPattern ?? 'standard-clinical'}`;
  const documentClass = `document-${document.documentType}`;
  const denseForm = presentation.layoutPattern === 'dense-monochrome-form';
  const pageMargin = denseForm ? '0.42in 0.3in 0.52in' : '0.7in 0.55in 0.72in';
  const previewDisclosure =
    previewTheme === 'generic-clinical'
      ? ''
      : `<div class="preview-disclosure">${escapeHtml(presentation.syntheticPreviewDisclosure ?? 'Synthetic preview theme for visual differentiation; not evidence of vendor appearance.')}</div>`;
  const accent = /^#[0-9a-fA-F]{6}$/.test(presentation.accentColor)
    ? presentation.accentColor
    : '#1e5b74';
  const bannerValues: Readonly<Record<string, string>> = {
    patientId: document.patientId,
    episodeId: document.episodeId,
    documentId: document.documentId,
    status: document.status,
    authoredAt: document.authoredAt,
    signedAt: document.signedAt,
  };
  const sectionRank = new Map(presentation.sectionOrder.map((heading, index) => [heading, index]));
  const sections = [...document.sections].sort(
    (left, right) =>
      (sectionRank.get(left.heading) ?? Number.MAX_SAFE_INTEGER) -
      (sectionRank.get(right.heading) ?? Number.MAX_SAFE_INTEGER),
  );
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>
@page { size: Letter; margin: ${pageMargin}; }
* { box-sizing: border-box; }
:root { --accent: ${accent}; }
html, body { margin: 0; padding: 0; color: #152238; font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; }
body { width: 100%; }
.watermark { position: fixed; top: 42%; left: 9%; transform: rotate(-32deg); font-size: 34pt; font-weight: 700; color: rgba(164, 34, 46, 0.10); z-index: -1; white-space: nowrap; }
header { border-bottom: 3px solid var(--accent); padding-bottom: 10px; margin-bottom: 14px; }
.eyebrow { color: #9c2734; font-weight: 700; font-size: 8.5pt; letter-spacing: 0.08em; text-transform: uppercase; }
h1 { font-size: 20pt; margin: 4px 0 3px; color: var(--accent); }
.fidelity { color: #536979; font-size: 8pt; margin-bottom: 9px; }
.banner { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 18px; padding: 9px 11px; background: #eef5f7; border: 1px solid #b8cdd5; }
.banner span { overflow-wrap: anywhere; }
.banner .document-id { grid-column: 1 / -1; font-size: 7.5pt; white-space: nowrap; overflow-wrap: normal; }
.label { color: #536979; font-size: 8pt; text-transform: uppercase; margin-right: 4px; }
section { margin: 0 0 16px; break-inside: avoid; }
section:has(> .narrative) { break-inside: auto; }
h2 { font-size: 12pt; color: var(--accent); border-bottom: 1px solid #b8cdd5; padding-bottom: 5px; margin: 0 0 8px; }
section:has(> .narrative) > h2 { break-after: avoid; }
dl { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px; margin: 0; }
.field { border: 1px solid #c7d5da; background: #f8fbfc; padding: 8px 10px; min-height: 48px; }
.field dt { color: #536979; font-size: 8pt; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
.field dd { margin: 4px 0 0; line-height: 1.35; overflow-wrap: anywhere; }
.narrative { line-height: 1.5; margin: 0; white-space: normal; orphans: 3; widows: 3; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 9pt; }
th { background: var(--accent); color: white; text-align: left; padding: 7px 6px; }
td { border: 1px solid #c7d5da; padding: 7px 6px; vertical-align: top; overflow-wrap: anywhere; }
tr { break-inside: avoid; }
.empty { color: #6b7780; text-align: center; font-style: italic; }
.notice { border-left: 4px solid #b77718; background: #fff6e6; padding: 10px 12px; line-height: 1.4; }
.addendum { margin-top: 18px; padding: 10px 12px; border: 1px solid #8aa5b0; background: #f7fafb; break-inside: avoid; }
.addendum h3 { margin: 0 0 6px; color: #173f52; font-size: 10pt; }
.meta { color: #566a75; font-size: 8.5pt; margin-top: 5px; }
.preview-disclosure { margin: -1px -1px 10px; padding: 6px 9px; border: 1px dashed #8aa5b0; background: white; color: #445b68; font-size: 7.5pt; font-weight: 700; letter-spacing: 0.03em; text-transform: uppercase; }
.theme-synthetic-banded header { border: 1px solid #b8cdd5; border-top: 11px solid var(--accent); border-bottom-width: 1px; padding: 11px 13px 13px; background: #f8fbfc; }
.theme-synthetic-banded .banner { grid-template-columns: repeat(3, 1fr); background: white; border-radius: 8px; }
.theme-synthetic-banded .banner .document-id { grid-column: 1 / -1; white-space: nowrap; overflow-wrap: normal; }
.theme-synthetic-banded h2 { color: #152238; border-bottom: 3px solid var(--accent); }
.theme-synthetic-banded .field { border-radius: 7px; }
.theme-synthetic-sidebar header { border: 0; border-left: 10px solid var(--accent); padding: 3px 0 3px 15px; }
.theme-synthetic-sidebar .preview-disclosure { margin: 0 0 10px; }
.theme-synthetic-sidebar .banner { background: white; border-width: 1px 0; }
.theme-synthetic-sidebar main { border-left: 14px solid #e2edf0; padding-left: 14px; }
.theme-synthetic-sidebar h2 { border: 0; background: #eaf2f4; padding: 7px 9px; }
.theme-synthetic-sidebar th { background: #294a58; }
.theme-synthetic-dense-form { color: #000; font-size: 7.25pt; }
.theme-synthetic-dense-form .watermark { top: 44%; left: 12%; font-size: 26pt; color: rgba(164, 34, 46, 0.075); }
.theme-synthetic-dense-form header { border: 0; padding: 0; margin: 0 0 7px; text-align: center; }
.theme-synthetic-dense-form .preview-disclosure { margin: 0 0 5px; padding: 3px 5px; border: 1px solid #777; background: #f3f3f3; color: #111; font-size: 5.8pt; letter-spacing: 0.02em; }
.theme-synthetic-dense-form .eyebrow { color: #000; font-size: 6.2pt; letter-spacing: 0.04em; }
.theme-synthetic-dense-form h1 { margin: 3px 0 2px; color: #000; font-size: 9.5pt; }
.theme-synthetic-dense-form .fidelity { margin-bottom: 5px; color: #222; font-size: 5.8pt; }
.theme-synthetic-dense-form .banner { grid-template-columns: repeat(3, 1fr); gap: 2px 10px; padding: 4px 6px; border: 1px solid #777; background: #fff; text-align: left; }
.theme-synthetic-dense-form .banner span { min-height: 12px; border-bottom: 1px solid #999; font-size: 6.2pt; }
.theme-synthetic-dense-form .banner .document-id { grid-column: 1 / -1; font-size: 5.8pt; }
.theme-synthetic-dense-form .label { color: #000; font-size: 5.8pt; text-transform: none; }
.theme-synthetic-dense-form section { margin: 0 0 7px; break-inside: auto; }
.theme-synthetic-dense-form h2 { margin: 0 0 3px; padding: 2px 4px; border: 0; background: var(--accent); color: #000; font-size: 6.8pt; line-height: 1.15; text-align: center; }
.theme-synthetic-dense-form.document-start-of-care-assessment h2,
.theme-synthetic-dense-form.document-oasis-e2-assessment h2,
.theme-synthetic-dense-form.document-recertification h2 { border-top: 1px solid #888; border-bottom: 1px solid #888; background: #fff; }
.theme-synthetic-dense-form dl { display: block; margin: 0; }
.theme-synthetic-dense-form .field { display: grid; grid-template-columns: minmax(0, 40%) minmax(0, 1fr); gap: 4px; min-height: 0; padding: 1.5px 0; border: 0; background: #fff; break-inside: avoid; }
.theme-synthetic-dense-form .field dt { padding-top: 2px; color: #000; font-size: 6.3pt; font-weight: 400; letter-spacing: 0; text-align: right; text-transform: none; }
.theme-synthetic-dense-form .field dd { min-height: 14px; margin: 0; padding: 2px 3px; border: 1px solid #999; font-size: 6.8pt; line-height: 1.2; text-align: left; }
.theme-synthetic-dense-form .narrative { min-height: 36px; padding: 4px 5px; border: 1px solid #999; font-size: 7pt; line-height: 1.3; text-align: left; }
.theme-synthetic-dense-form table { font-size: 6.4pt; }
.theme-synthetic-dense-form th { padding: 3px 4px; border: 1px solid #777; background: var(--accent); color: #000; text-align: center; }
.theme-synthetic-dense-form td { padding: 3px 4px; border: 1px solid #999; }
.theme-synthetic-dense-form .notice { padding: 4px 5px; border: 1px solid #888; background: #fff; font-size: 6.8pt; line-height: 1.3; }
.theme-synthetic-dense-form .addendum { margin-top: 7px; padding: 4px 5px; border: 1px solid #888; background: #fff; font-size: 6.8pt; }
.theme-synthetic-dense-form .addendum h3 { margin-bottom: 3px; color: #000; font-size: 7pt; }
</style></head><body class="${themeClass} ${layoutClass} ${documentClass}">
<div class="watermark">${escapeHtml(document.watermark)}</div>
<header>${previewDisclosure}<div class="eyebrow">${escapeHtml(presentation.eyebrow)}</div><h1>${escapeHtml(document.title)}</h1><div class="fidelity">${escapeHtml(presentation.fidelityLabel)} - ${escapeHtml(document.watermark)}</div>
<div class="banner">${presentation.patientBannerFieldOrder.map((key) => `<span${key === 'documentId' ? ' class="document-id"' : ''}><b class="label">${escapeHtml(presentation.patientBannerLabels[key] ?? key)}</b>${escapeHtml(bannerValues[key] ?? '')}</span>`).join('')}</div></header>
<main>${sections.map((section) => `<section><h2>${escapeHtml(section.heading)}</h2>${section.blocks.map(renderBlock).join('')}</section>`).join('')}
${document.addenda.map((addendum) => `<aside class="addendum" id="${escapeHtml(addendum.evidenceAnchorId)}"><h3>Addendum - ${escapeHtml(addendum.authoredAt)}</h3><div>${escapeHtml(addendum.text)}</div></aside>`).join('')}</main>
</body></html>`;
}

async function extractText(bytes: Uint8Array): Promise<string> {
  const loadingTask = getDocument({ data: bytes });
  const pdf = await loadingTask.promise;
  const pages: string[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
  }
  await loadingTask.destroy();
  return pages.join('\n');
}

function pdfUtcTimestamp(instant: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) {
    throw new ProviderError(
      'RenderValidationError',
      'Document authoredAt is not a valid date.',
      false,
    );
  }
  const digits = date
    .toISOString()
    .slice(0, 19)
    .replaceAll('-', '')
    .replaceAll(':', '')
    .replace('T', '');
  return `D:${digits}+00'00'`;
}

/** Chromium's PDF structure is deterministic except for these wall-clock metadata fields. */
function normalizeChromiumPdfMetadata(bytes: Uint8Array, authoredAt: string): Buffer {
  const timestamp = pdfUtcTimestamp(authoredAt);
  let replacements = 0;
  const normalized = Buffer.from(bytes)
    .toString('latin1')
    .replace(/\/(CreationDate|ModDate) \(D:\d{14}[+-]\d{2}'\d{2}'\)/g, (_match, field: string) => {
      replacements += 1;
      return `/${field} (${timestamp})`;
    });
  if (replacements !== 2) {
    throw new ProviderError(
      'RenderValidationError',
      'Chromium PDF metadata did not match the controlled deterministic profile.',
      false,
    );
  }
  return Buffer.from(normalized, 'latin1');
}

export class PlaywrightPdfRenderProvider extends PdfRenderProvider {
  public constructor(private readonly timeoutMs: number) {
    super();
  }

  override async render(request: PdfRenderRequest): Promise<PdfRenderResult> {
    await mkdir(path.dirname(request.outputPath), { recursive: true });
    const presentation = presentationFor(request.document, request.presentation);
    const denseForm = presentation.layoutPattern === 'dense-monochrome-form';
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ locale: 'en-US', timezoneId: 'America/Chicago' });
      page.setDefaultTimeout(this.timeoutMs);
      await page.setContent(htmlFor(request.document, presentation), { waitUntil: 'load' });
      await page.emulateMedia({ media: 'print' });
      const layoutInspection = await page.evaluate(() => {
        const viewportWidth = document.documentElement.clientWidth;
        const offending = [...document.querySelectorAll('table, section, aside')]
          .map((element) => {
            const rectangle = element.getBoundingClientRect();
            return {
              tag: element.tagName.toLowerCase(),
              id: element.id,
              left: Math.round(rectangle.left),
              right: Math.round(rectangle.right),
              width: Math.round(rectangle.width),
            };
          })
          .filter((rectangle) => rectangle.left < 0 || rectangle.right > viewportWidth + 1);
        return {
          valid: document.documentElement.scrollWidth <= viewportWidth && offending.length === 0,
          viewportWidth,
          scrollWidth: document.documentElement.scrollWidth,
          offending,
        };
      });
      const layoutWithinBounds = layoutInspection.valid;
      const bytes = normalizeChromiumPdfMetadata(
        await page.pdf({
          format: 'Letter',
          printBackground: true,
          preferCSSPageSize: true,
          displayHeaderFooter: true,
          headerTemplate: '<span></span>',
          footerTemplate: denseForm
            ? '<div style="width:100%;padding:0 22px;font-family:Arial,sans-serif;font-size:6px;color:#222;display:flex;justify-content:space-between;"><span>SYNTHETIC - NOT FOR CLINICAL USE - evidence-informed form preview</span><span>page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>'
            : '<div style="width:100%;font-size:8px;color:#667;text-align:center;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
          margin: denseForm
            ? { top: '0.42in', right: '0.3in', bottom: '0.52in', left: '0.3in' }
            : { top: '0.7in', right: '0.55in', bottom: '0.72in', left: '0.55in' },
        }),
        request.document.authoredAt,
      );
      const loaded = await PDFDocument.load(bytes);
      const extractedText = await extractText(new Uint8Array(bytes));
      const requiredLabels = [
        request.document.title,
        request.document.documentId,
        request.document.watermark,
      ];
      const missingLabels = requiredLabels.filter((label) => !extractedText.includes(label));
      const requiredLabelsPresent = missingLabels.length === 0;
      if (!requiredLabelsPresent || !layoutWithinBounds || loaded.getPageCount() < 1) {
        throw new ProviderError(
          'RenderValidationError',
          `PDF validation failed for ${request.document.documentId}: missingLabels=${missingLabels.join('|') || 'none'}; layoutWithinBounds=${layoutWithinBounds}; layoutInspection=${JSON.stringify(layoutInspection)}; pageCount=${loaded.getPageCount()}.`,
          false,
        );
      }
      const temporaryPath = `${request.outputPath}.${process.pid}.tmp`;
      try {
        await writeFile(temporaryPath, bytes);
        await rename(temporaryPath, request.outputPath);
      } finally {
        await rm(temporaryPath, { force: true });
      }
      return {
        outputPath: request.outputPath,
        pageCount: loaded.getPageCount(),
        contentHash: createHash('sha256').update(bytes).digest('hex'),
        extractedText,
        requiredLabelsPresent,
        layoutWithinBounds,
      };
    } finally {
      await browser.close();
    }
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    try {
      const browser = await chromium.launch({ headless: true });
      await browser.close();
      return { healthy: true, detail: 'Playwright Chromium is available.' };
    } catch (error) {
      return { healthy: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }
}
