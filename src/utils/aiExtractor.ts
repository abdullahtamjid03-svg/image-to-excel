import type {
  CellMeta,
  ColumnSemanticType,
  CropRect,
  TableData,
  TableMode,
} from '../types/converter';

export interface AiExtractParams {
  imageUrl: string;
  language: string;
  tableMode: TableMode;
  rotation: number;
  cropRect: CropRect | null;
  headerColumns: [string, string, string, string, string, string];
  onProgress?: (update: { progress: number; statusText: string }) => void;
}

export interface AiExtractResult {
  table: TableData;
  processedUrl: string;
  durationMs: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = src;
  });
}

/**
 * Prepare a crisp, rotated/cropped PNG or JPEG data URL (max 2200px) to send to /api/extract-table.
 */
async function prepareImageForApi(
  imageUrl: string,
  rotation: number,
  cropRect: CropRect | null
): Promise<{ dataUrl: string; mimeType: string; width: number; height: number }> {
  const img = await loadImage(imageUrl);
  const normRot = ((rotation % 360) + 360) % 360;
  const swap = normRot === 90 || normRot === 270;
  const rotW = swap ? img.naturalHeight : img.naturalWidth;
  const rotH = swap ? img.naturalWidth : img.naturalHeight;

  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = rotW;
  rotCanvas.height = rotH;
  const rctx = rotCanvas.getContext('2d');
  if (!rctx) throw new Error('Canvas 2D context is unavailable.');

  rctx.fillStyle = '#FFFFFF';
  rctx.fillRect(0, 0, rotW, rotH);
  rctx.save();
  rctx.translate(rotW / 2, rotH / 2);
  rctx.rotate((normRot * Math.PI) / 180);
  rctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  rctx.restore();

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

  // Keep sharp resolution while keeping payload fast for upload
  const maxDim = 2200;
  let scale = 1;
  if (Math.max(sw, sh) > maxDim) {
    scale = maxDim / Math.max(sw, sh);
  }
  const outW = Math.max(1, Math.round(sw * scale));
  const outH = Math.max(1, Math.round(sh * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const octx = outCanvas.getContext('2d');
  if (!octx) throw new Error('Canvas 2D context is unavailable.');
  octx.fillStyle = '#FFFFFF';
  octx.fillRect(0, 0, outW, outH);
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, outW, outH);

  // PNG preserves crisp text edges for screenshots; JPEG keeps huge photos lightweight
  const useJpeg = outW * outH > 1_800_000;
  const mimeType = useJpeg ? 'image/jpeg' : 'image/png';
  const dataUrl = outCanvas.toDataURL(mimeType, useJpeg ? 0.92 : 1);

  return { dataUrl, mimeType, width: outW, height: outH };
}

export async function runAiTableExtraction(params: AiExtractParams): Promise<AiExtractResult> {
  const start = performance.now();
  const { imageUrl, language, tableMode, rotation, cropRect, headerColumns, onProgress } = params;

  onProgress?.({ progress: 18, statusText: 'Preparing image…' });
  const prepared = await prepareImageForApi(imageUrl, rotation, cropRect);

  onProgress?.({ progress: 48, statusText: 'Reading Arabic & English table with AI…' });

  const response = await fetch('/api/extract-table', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageBase64: prepared.dataUrl,
      mimeType: prepared.mimeType,
      tableMode,
      language,
      headerColumns,
    }),
  });

  let payload: { headers?: string[]; rows?: string[][]; error?: string } = {};
  try {
    payload = await response.json();
  } catch {
    throw new Error('Invalid response from extraction server.');
  }

  if (!response.ok) {
    throw new Error(payload.error || `Extraction failed (HTTP ${response.status}).`);
  }

  onProgress?.({ progress: 92, statusText: 'Formatting Excel columns…' });

  const headers =
    tableMode === 'invoice-6col'
      ? [...headerColumns]
      : Array.isArray(payload.headers) && payload.headers.length > 0
      ? payload.headers
      : ['Column 1'];

  const dataRows = Array.isArray(payload.rows) ? payload.rows : [];
  const allRows: string[][] = [headers, ...dataRows];

  const colTypes: ColumnSemanticType[] | undefined =
    tableMode === 'invoice-6col'
      ? ['number', 'code', 'text', 'qty', 'price', 'total']
      : undefined;

  const meta: CellMeta[][] = allRows.map((row) =>
    row.map(() => ({ confidence: null, bbox: null }))
  );

  const table: TableData = {
    rows: allRows,
    meta,
    words: [],
    grid: {
      verticalLines: [],
      horizontalLines: [],
      columnBounds: [0, prepared.width],
      rowBounds: [0, prepared.height],
      usedBorders: false,
    },
    avgConfidence: 99,
    processedWidth: prepared.width,
    processedHeight: prepared.height,
    columnTypes: colTypes,
    skippedRowsCount: 0,
  };

  onProgress?.({ progress: 100, statusText: 'Ready' });

  return {
    table,
    processedUrl: prepared.dataUrl,
    durationMs: Math.round(performance.now() - start),
  };
}
