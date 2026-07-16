import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { createCanvas, loadImage } from '@napi-rs/canvas';

import {
  ImageOverlayProvider,
  type ImageOverlayRequest,
  type ImageTransformResult,
} from '@synthetic-emr/provider-contracts';

function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

export class CanvasImageOverlayProvider extends ImageOverlayProvider {
  override async apply(request: ImageOverlayRequest): Promise<ImageTransformResult> {
    const source = await readFile(request.inputPath);
    const sourceHash = createHash('sha256').update(source).digest('hex');
    if (sourceHash !== request.sourceContentHash) {
      throw new Error(
        `Overlay source hash mismatch for ${request.documentId} page ${request.pageNumber}.`,
      );
    }
    const image = await loadImage(source);
    const canvas = createCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    for (const overlay of request.plan.overlays) {
      const x = (overlay.xPercent / 100) * image.width;
      const y = (overlay.yPercent / 100) * image.height;
      context.save();
      context.translate(x, y);
      context.rotate(radians(overlay.rotationDegrees));
      context.globalAlpha = overlay.opacity;
      if (overlay.type === 'stamp') {
        const fontSize = Math.max(20, Math.round(image.width * 0.026));
        context.font = `bold ${fontSize}px Arial`;
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        const width = context.measureText(overlay.text).width + fontSize;
        const height = fontSize * 1.7;
        context.strokeStyle = '#a21c2b';
        context.fillStyle = '#a21c2b';
        context.lineWidth = Math.max(3, fontSize / 8);
        context.strokeRect(-width / 2, -height / 2, width, height);
        context.fillText(overlay.text, 0, 0);
      } else {
        const fontSize = Math.max(18, Math.round(image.width * 0.024));
        context.font = `italic ${fontSize}px "Comic Sans MS", cursive`;
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillStyle = '#245b86';
        context.fillText(overlay.text, 0, 0);
        context.beginPath();
        context.moveTo(-context.measureText(overlay.text).width / 2, fontSize * 0.7);
        context.lineTo(context.measureText(overlay.text).width / 2, fontSize * 0.7);
        context.lineWidth = 2;
        context.strokeStyle = '#245b86';
        context.stroke();
      }
      context.restore();
    }
    const bytes = canvas.toBuffer('image/png');
    await mkdir(path.dirname(request.outputPath), { recursive: true });
    await writeFile(request.outputPath, bytes);
    return {
      outputPath: request.outputPath,
      relativePath: request.relativePath,
      widthPixels: image.width,
      heightPixels: image.height,
      contentHash: createHash('sha256').update(bytes).digest('hex'),
    };
  }

  override async healthCheck(): Promise<{ readonly healthy: boolean; readonly detail: string }> {
    try {
      createCanvas(1, 1).getContext('2d');
      return { healthy: true, detail: 'Canvas overlay dependency is available.' };
    } catch (error) {
      return { healthy: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }
}
