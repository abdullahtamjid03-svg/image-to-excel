import type { CropRect, PreprocessPreset } from '../types/converter';

export interface ProcessedImageResult {
  canvas: HTMLCanvasElement;
  dataUrl: string;
  width: number;
  height: number;
  verticalLines: number[];
  horizontalLines: number[];
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = src;
  });
}

function computeOtsuThreshold(gray: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let varMax = 0;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;

    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);

    if (betweenVar > varMax) {
      varMax = betweenVar;
      threshold = t;
    }
  }
  return threshold;
}

function clusterLinePositions(indices: number[], maxGap: number): number[] {
  if (indices.length === 0) return [];
  const clusters: number[][] = [[indices[0]]];
  for (let i = 1; i < indices.length; i++) {
    const prev = clusters[clusters.length - 1];
    if (indices[i] - prev[prev.length - 1] <= maxGap) {
      prev.push(indices[i]);
    } else {
      clusters.push([indices[i]]);
    }
  }
  return clusters.map((group) =>
    Math.round(group.reduce((a, b) => a + b, 0) / group.length)
  );
}

/**
 * Detect continuous horizontal and vertical table border lines on a grayscale image.
 */
function detectGridLines(
  gray: Uint8Array,
  width: number,
  height: number
): { verticalLines: number[]; horizontalLines: number[] } {
  const threshold = Math.min(205, Math.max(95, computeOtsuThreshold(gray) - 5));

  const minHRun = Math.max(width * 0.35, 160);
  const minVRun = Math.max(height * 0.30, 110);

  const hCandidates: number[] = [];
  for (let y = 2; y < height - 2; y++) {
    let run = 0;
    let maxRun = 0;
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      if (gray[rowOffset + x] < threshold) {
        run++;
        if (run > maxRun) maxRun = run;
      } else {
        run = 0;
      }
    }
    if (maxRun >= minHRun) {
      hCandidates.push(y);
    }
  }

  const vCandidates: number[] = [];
  for (let x = 2; x < width - 2; x++) {
    let run = 0;
    let maxRun = 0;
    for (let y = 0; y < height; y++) {
      if (gray[y * width + x] < threshold) {
        run++;
        if (run > maxRun) maxRun = run;
      } else {
        run = 0;
      }
    }
    if (maxRun >= minVRun) {
      vCandidates.push(x);
    }
  }

  const gapTol = Math.max(3, Math.round(Math.min(width, height) * 0.005));
  return {
    horizontalLines: clusterLinePositions(hCandidates, gapTol),
    verticalLines: clusterLinePositions(vCandidates, gapTol),
  };
}

/**
 * Erase ONLY thin, continuous horizontal & vertical border lines on the OCR pixel buffer
 * so Tesseract doesn't misread Excel/table rules as Arabic ligature gibberish (e.g. "لملسللسدجسال").
 */
function eraseThinBorderLines(
  ctx: CanvasRenderingContext2D,
  gray: Uint8Array,
  width: number,
  height: number,
  horizontalLines: number[],
  verticalLines: number[]
): void {
  const threshold = Math.min(205, Math.max(100, computeOtsuThreshold(gray) - 5));
  ctx.fillStyle = '#FFFFFF';

  // Erase horizontal border segments (only where run is long and vertical thickness is small)
  for (const ly of horizontalLines) {
    const startY = Math.max(0, ly - 3);
    const endY = Math.min(height - 1, ly + 3);
    for (let y = startY; y <= endY; y++) {
      let runStart = -1;
      for (let x = 0; x <= width; x++) {
        const isDark = x < width && gray[y * width + x] < threshold;
        if (isDark && runStart < 0) {
          runStart = x;
        } else if (!isDark && runStart >= 0) {
          const runLen = x - runStart;
          if (runLen >= Math.max(120, width * 0.25)) {
            // Paint only the middle thin rule white; never touch taller text glyphs nearby
            ctx.fillRect(runStart, y, runLen, 1);
          }
          runStart = -1;
        }
      }
    }
  }

  // Erase vertical border segments
  for (const lx of verticalLines) {
    const startX = Math.max(0, lx - 3);
    const endX = Math.min(width - 1, lx + 3);
    for (let x = startX; x <= endX; x++) {
      let runStart = -1;
      for (let y = 0; y <= height; y++) {
        const isDark = y < height && gray[y * width + x] < threshold;
        if (isDark && runStart < 0) {
          runStart = y;
        } else if (!isDark && runStart >= 0) {
          const runLen = y - runStart;
          if (runLen >= Math.max(90, height * 0.22)) {
            ctx.fillRect(x, runStart, 1, runLen);
          }
          runStart = -1;
        }
      }
    }
  }
}

/**
 * Clean, Arabic-friendly image preprocessing:
 * - Supports rotation & normalized crop region (table-only selection!)
 * - Upscales small images gently to ~2400px wide so small fonts & Arabic dots remain razor sharp
 * - Adds 28px white page margin padding (substantially boosts Tesseract accuracy)
 * - Avoids aggressive clipping that wipes out Arabic nuqta dots or merges ligatures
 * - Removes long thin table border lines before OCR while keeping their coordinates for grid detection
 */
export async function preprocessImage(
  imageUrl: string,
  preset: PreprocessPreset,
  rotation: number = 0,
  cropRect: CropRect | null = null
): Promise<ProcessedImageResult> {
  const img = await loadImageElement(imageUrl);

  const normRot = ((rotation % 360) + 360) % 360;
  const swap = normRot === 90 || normRot === 270;
  const rotW = swap ? img.naturalHeight : img.naturalWidth;
  const rotH = swap ? img.naturalWidth : img.naturalHeight;

  // Step 1: draw full rotated image onto an offscreen canvas so cropRect is exact
  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = rotW;
  rotCanvas.height = rotH;
  const rctx = rotCanvas.getContext('2d');
  if (!rctx) throw new Error('Canvas 2D context is not available in this browser.');

  rctx.fillStyle = '#FFFFFF';
  rctx.fillRect(0, 0, rotW, rotH);
  rctx.save();
  rctx.translate(rotW / 2, rotH / 2);
  rctx.rotate((normRot * Math.PI) / 180);
  rctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  rctx.restore();

  // Step 2: compute crop rectangle in rotated image pixels
  let sx = 0;
  let sy = 0;
  let sw = rotW;
  let sh = rotH;
  if (cropRect && cropRect.w > 0.02 && cropRect.h > 0.02) {
    sx = Math.max(0, Math.round(cropRect.x * rotW));
    sy = Math.max(0, Math.round(cropRect.y * rotH));
    sw = Math.min(rotW - sx, Math.max(16, Math.round(cropRect.w * rotW)));
    sh = Math.min(rotH - sy, Math.max(16, Math.round(cropRect.h * rotH)));
  }

  // Step 3: gentle upscaling target (~2300px wide for crisp Arabic & small spreadsheet digits)
  let scale = 1;
  const targetMinWidth = 2200;
  const targetMaxDim = 3600;
  if (sw < targetMinWidth) {
    scale = Math.min(3.0, targetMinWidth / Math.max(1, sw));
  }
  if (Math.max(sw, sh) * scale > targetMaxDim) {
    scale = targetMaxDim / Math.max(sw, sh);
  }
  if (preset === 'original') {
    scale = Math.min(scale, 2.2);
  }

  const contentW = Math.max(1, Math.round(sw * scale));
  const contentH = Math.max(1, Math.round(sh * scale));
  const pad = 28; // clean white margin improves Tesseract edge-line recognition

  const width = contentW + pad * 2;
  const height = contentH + pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context is not available in this browser.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(rotCanvas, sx, sy, sw, sh, pad, pad, contentW, contentH);

  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const pixelCount = width * height;
  const gray = new Uint8Array(pixelCount);

  let brightnessSum = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const g = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    gray[p] = g;
    brightnessSum += g;
  }

  // Handle dark-mode screenshots cleanly
  const avgBrightness = brightnessSum / Math.max(1, pixelCount);
  if (avgBrightness < 105 && preset !== 'original') {
    for (let p = 0; p < pixelCount; p++) gray[p] = 255 - gray[p];
  }

  // Detect gridlines on clean grayscale
  const { verticalLines, horizontalLines } = detectGridLines(gray, width, height);

  if (preset === 'original') {
    const dataUrl = canvas.toDataURL('image/png');
    return { canvas, dataUrl, width, height, verticalLines, horizontalLines };
  }

  if (preset === 'auto') {
    // Gentle grayscale contrast normalization — PRESERVES anti-aliasing & Arabic nuqta dots!
    const hist = new Uint32Array(256);
    for (let i = 0; i < pixelCount; i++) hist[gray[i]]++;

    const lowTarget = pixelCount * 0.008;
    const highTarget = pixelCount * 0.985;
    let acc = 0;
    let pLow = 0;
    let pHigh = 255;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc <= lowTarget) pLow = v;
      if (acc <= highTarget) pHigh = v;
    }

    const range = Math.max(30, pHigh - pLow);
    const shouldStretch = range < 210 || avgBrightness < 105;

    for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
      let out = gray[p];
      if (shouldStretch) {
        out = Math.round(Math.max(0, Math.min(255, ((gray[p] - pLow) / range) * 255)));
      }
      data[i] = out;
      data[i + 1] = out;
      data[i + 2] = out;
      data[i + 3] = 255;
    }
    ctx.putImageData(imageData, 0, 0);

    // Erase thin border lines cleanly AFTER writing grayscale pixels so text isn't corrupted
    if (horizontalLines.length >= 2 || verticalLines.length >= 2) {
      eraseThinBorderLines(ctx, gray, width, height, horizontalLines, verticalLines);
    }
  } else if (preset === 'high-contrast') {
    const otsu = computeOtsuThreshold(gray);
    const cut = Math.min(220, Math.max(80, otsu - 2));
    for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
      const out = gray[p] < cut ? 0 : 255;
      data[i] = out;
      data[i + 1] = out;
      data[i + 2] = out;
      data[i + 3] = 255;
    }
    ctx.putImageData(imageData, 0, 0);
    if (horizontalLines.length >= 2 || verticalLines.length >= 2) {
      eraseThinBorderLines(ctx, gray, width, height, horizontalLines, verticalLines);
    }
  } else if (preset === 'light-scan') {
    // Adaptive box-mean local threshold for uneven phone shadows
    const blockRadius = Math.max(16, Math.round(Math.min(width, height) / 40));
    const stride = width + 1;
    const integral = new Float64Array((width + 1) * (height + 1));
    for (let y = 0; y < height; y++) {
      let rowSum = 0;
      for (let x = 0; x < width; x++) {
        rowSum += gray[y * width + x];
        integral[(y + 1) * stride + (x + 1)] = integral[y * stride + (x + 1)] + rowSum;
      }
    }
    const cOffset = 11;
    for (let y = 0; y < height; y++) {
      const y0 = Math.max(0, y - blockRadius);
      const y1 = Math.min(height - 1, y + blockRadius);
      for (let x = 0; x < width; x++) {
        const x0 = Math.max(0, x - blockRadius);
        const x1 = Math.min(width - 1, x + blockRadius);
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        const sum =
          integral[(y1 + 1) * stride + (x1 + 1)] -
          integral[y0 * stride + (x1 + 1)] -
          integral[(y1 + 1) * stride + x0] +
          integral[y0 * stride + x0];
        const localMean = sum / area;
        const p = y * width + x;
        const i = p * 4;
        const out = gray[p] < localMean - cOffset ? 0 : 255;
        data[i] = out;
        data[i + 1] = out;
        data[i + 2] = out;
        data[i + 3] = 255;
      }
    }
    ctx.putImageData(imageData, 0, 0);
    if (horizontalLines.length >= 2 || verticalLines.length >= 2) {
      eraseThinBorderLines(ctx, gray, width, height, horizontalLines, verticalLines);
    }
  }

  const dataUrl = canvas.toDataURL('image/png');
  return {
    canvas,
    dataUrl,
    width,
    height,
    verticalLines,
    horizontalLines,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
