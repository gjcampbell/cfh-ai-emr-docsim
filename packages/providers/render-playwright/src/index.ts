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
@page { size: Letter; margin: 0.7in 0.55in 0.72in; }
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
</style></head><body class="${themeClass}">
<div class="watermark">${escapeHtml(document.watermark)}</div>
<header>${previewDisclosure}<div class="eyebrow">${escapeHtml(presentation.eyebrow)}</div><h1>${escapeHtml(document.title)}</h1><div class="fidelity">${escapeHtml(presentation.fidelityLabel)} · ${escapeHtml(document.watermark)}</div>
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
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ locale: 'en-US', timezoneId: 'America/Chicago' });
      page.setDefaultTimeout(this.timeoutMs);
      await page.setContent(htmlFor(request.document, request.presentation), { waitUntil: 'load' });
      await page.emulateMedia({ media: 'print' });
      const layoutWithinBounds = await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= document.documentElement.clientWidth &&
          [...document.querySelectorAll('table, section, aside')].every((element) => {
            const rectangle = element.getBoundingClientRect();
            return (
              rectangle.left >= 0 && rectangle.right <= document.documentElement.clientWidth + 1
            );
          }),
      );
      const bytes = normalizeChromiumPdfMetadata(
        await page.pdf({
          format: 'Letter',
          printBackground: true,
          preferCSSPageSize: true,
          displayHeaderFooter: true,
          headerTemplate: '<span></span>',
          footerTemplate:
            '<div style="width:100%;font-size:8px;color:#667;text-align:center;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
          margin: { top: '0.7in', right: '0.55in', bottom: '0.72in', left: '0.55in' },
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
          `PDF validation failed for ${request.document.documentId}: missingLabels=${missingLabels.join('|') || 'none'}; layoutWithinBounds=${layoutWithinBounds}; pageCount=${loaded.getPageCount()}.`,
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
