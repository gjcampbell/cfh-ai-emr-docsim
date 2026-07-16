import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createCanvas, loadImage } from '@napi-rs/canvas';
import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

import {
  ScannerSimulationProvider,
  type ImageTransformResult,
  type ScannerSimulationRequest,
  type ScannerSimulationResult,
} from '@synthetic-emr/provider-contracts';

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export class CanvasScannerSimulationProvider extends ScannerSimulationProvider {
  override async simulate(request: ScannerSimulationRequest): Promise<ScannerSimulationResult> {
    await mkdir(request.outputDirectory, { recursive: true });
    const pages: (ImageTransformResult & { readonly pageNumber: number })[] = [];
    const jpegBytes: Buffer[] = [];
    for (const input of request.inputPages) {
      const source = await readFile(input.inputPath);
      if (createHash('sha256').update(source).digest('hex') !== input.sourceContentHash) {
        throw new Error(
          `Scanner source hash mismatch for ${request.documentId} page ${input.pageNumber}.`,
        );
      }
      const image = await loadImage(source);
      const canvas = createCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      context.fillStyle = '#f8f7f2';
      context.fillRect(0, 0, image.width, image.height);
      const clip = request.plan.edgeClipPixels;
      context.save();
      context.beginPath();
      context.rect(clip, clip, image.width - clip * 2, image.height - clip * 2);
      context.clip();
      context.translate(image.width / 2, image.height / 2);
      context.rotate(radians(request.plan.skewDegrees));
      context.drawImage(image, -image.width / 2, -image.height / 2);
      context.restore();

      const shadowWidth = Math.max(16, Math.round(image.width * 0.025));
      const leftShadow = context.createLinearGradient(0, 0, shadowWidth, 0);
      leftShadow.addColorStop(0, `rgba(20,30,35,${request.plan.edgeShadowOpacity})`);
      leftShadow.addColorStop(1, 'rgba(20,30,35,0)');
      context.fillStyle = leftShadow;
      context.fillRect(0, 0, shadowWidth, image.height);
      const rightShadow = context.createLinearGradient(
        image.width,
        0,
        image.width - shadowWidth,
        0,
      );
      rightShadow.addColorStop(0, `rgba(20,30,35,${request.plan.edgeShadowOpacity})`);
      rightShadow.addColorStop(1, 'rgba(20,30,35,0)');
      context.fillStyle = rightShadow;
      context.fillRect(image.width - shadowWidth, 0, shadowWidth, image.height);

      context.fillStyle = `rgba(55,65,70,${request.plan.scannerBandOpacity})`;
      for (let band = 0; band < 3; band += 1) {
        const y =
          (request.plan.seed + input.pageNumber * 97 + band * 211) % Math.max(1, image.height);
        context.fillRect(0, y, image.width, 2 + ((request.plan.seed + band) % 4));
      }
      const bytes = canvas.toBuffer('image/jpeg', request.plan.jpegQuality);
      const fileName = `page-${String(input.pageNumber).padStart(3, '0')}.jpg`;
      const outputPath = path.join(request.outputDirectory, fileName);
      await writeFile(outputPath, bytes);
      jpegBytes.push(bytes);
      pages.push({
        pageNumber: input.pageNumber,
        outputPath,
        relativePath: path.posix.join(request.relativeDirectory, fileName),
        widthPixels: image.width,
        heightPixels: image.height,
        contentHash: createHash('sha256').update(bytes).digest('hex'),
      });
    }

    const pdf = await PDFDocument.create({ updateMetadata: false });
    const fixedDate = new Date('2000-01-01T00:00:00.000Z');
    pdf.setTitle(`Synthetic image-only copy ${request.documentId}`);
    pdf.setSubject('SYNTHETIC - NOT FOR CLINICAL USE');
    pdf.setCreator('Synthetic EMR Factory');
    pdf.setProducer('Synthetic EMR Factory');
    pdf.setCreationDate(fixedDate);
    pdf.setModificationDate(fixedDate);
    for (const bytes of jpegBytes) {
      const embedded = await pdf.embedJpg(bytes);
      const width = (embedded.width * 72) / request.dpi;
      const height = (embedded.height * 72) / request.dpi;
      const page = pdf.addPage([width, height]);
      page.drawImage(embedded, { x: 0, y: 0, width, height });
    }
    const pdfBytes = await pdf.save({ addDefaultPage: false, useObjectStreams: false });
    const loadingTask = getDocument({ data: new Uint8Array(pdfBytes) });
    const renderedPdf = await loadingTask.promise;
    try {
      if (renderedPdf.numPages !== pages.length) {
        throw new Error(`Image-only PDF page count mismatch for ${request.documentId}.`);
      }
      for (let pageNumber = 1; pageNumber <= renderedPdf.numPages; pageNumber += 1) {
        const page = await renderedPdf.getPage(pageNumber);
        const text = await page.getTextContent();
        if (text.items.some((item) => 'str' in item && item.str.trim().length > 0)) {
          throw new Error(`Image-only PDF contains a text layer for ${request.documentId}.`);
        }
      }
    } finally {
      await loadingTask.destroy();
    }
    await mkdir(path.dirname(request.outputPdfPath), { recursive: true });
    await writeFile(request.outputPdfPath, pdfBytes);
    return {
      pages,
      imageOnlyPdf: {
        outputPath: request.outputPdfPath,
        relativePath: request.relativePdfPath,
        pageCount: pages.length,
        contentHash: createHash('sha256').update(pdfBytes).digest('hex'),
        textLayerPresent: false,
      },
    };
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    try {
      createCanvas(1, 1).getContext('2d');
      await PDFDocument.create();
      return { healthy: true, detail: 'Canvas and image-only PDF dependencies are available.' };
    } catch (error) {
      return { healthy: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }
}
