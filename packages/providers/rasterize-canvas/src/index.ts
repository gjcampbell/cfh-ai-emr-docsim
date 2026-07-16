import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createCanvas } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

import {
  PdfRasterizeProvider,
  type PdfRasterizeRequest,
  type RasterizedPageResult,
} from '@synthetic-emr/provider-contracts';

export class CanvasPdfRasterizeProvider extends PdfRasterizeProvider {
  override async rasterize(request: PdfRasterizeRequest): Promise<readonly RasterizedPageResult[]> {
    await mkdir(request.outputDirectory, { recursive: true });
    const source = await readFile(request.pdfPath);
    const sourceHash = createHash('sha256').update(source).digest('hex');
    if (sourceHash !== request.sourcePdfContentHash) {
      throw new Error(`Source PDF hash mismatch for ${request.documentId}.`);
    }
    const loadingTask = getDocument({ data: new Uint8Array(source) });
    const pdf = await loadingTask.promise;
    const results: RasterizedPageResult[] = [];
    try {
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        const page = await pdf.getPage(pageNumber);
        const viewport = page.getViewport({ scale: request.dpi / 72 });
        const widthPixels = Math.ceil(viewport.width);
        const heightPixels = Math.ceil(viewport.height);
        const canvas = createCanvas(widthPixels, heightPixels);
        const context = canvas.getContext('2d');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, widthPixels, heightPixels);
        await page.render({
          canvas: canvas as unknown as HTMLCanvasElement,
          canvasContext: context as unknown as CanvasRenderingContext2D,
          viewport,
        }).promise;
        const bytes = canvas.toBuffer('image/png');
        const fileName = `page-${String(pageNumber).padStart(3, '0')}.png`;
        const outputPath = path.join(request.outputDirectory, fileName);
        await writeFile(outputPath, bytes);
        results.push({
          pageNumber,
          outputPath,
          relativePath: path.posix.join(request.relativeDirectory, fileName),
          widthPixels,
          heightPixels,
          contentHash: createHash('sha256').update(bytes).digest('hex'),
        });
      }
    } finally {
      await loadingTask.destroy();
    }
    return results;
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    try {
      const canvas = createCanvas(1, 1);
      canvas.getContext('2d').fillRect(0, 0, 1, 1);
      return { healthy: true, detail: 'Canvas and PDF rasterization dependencies are available.' };
    } catch (error) {
      return { healthy: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }
}
