import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import type { CropRect, PreprocessPreset, TableData, TableMode } from '../types/converter';
import { preprocessImage } from './imageProcessing';
import { extractWordsFromPage, reconstructTable } from './tableExtractor';

export interface OcrProgressUpdate {
  progress: number;
  statusText: string;
}

export interface RunOcrResult {
  table: TableData;
  processedUrl: string;
  durationMs: number;
}

let cachedWorker: Worker | null = null;
let cachedLang: string | null = null;
let progressHandler: ((update: OcrProgressUpdate) => void) | null = null;

function mapLoggerStatus(status: string): string {
  switch (status) {
    case 'loading tesseract core':
      return 'Loading OCR engine…';
    case 'initializing tesseract':
      return 'Initializing engine…';
    case 'loading language traineddata':
      return 'Downloading language pack…';
    case 'initializing api':
      return 'Preparing recognizer…';
    case 'recognizing text':
      return 'Reading text & table layout…';
    default:
      return 'Processing image…';
  }
}

async function getWorker(lang: string): Promise<Worker> {
  if (cachedWorker && cachedLang === lang) {
    return cachedWorker;
  }

  if (cachedWorker) {
    try {
      await cachedWorker.terminate();
    } catch {
      // Ignore worker cleanup errors
    }
    cachedWorker = null;
    cachedLang = null;
  }

  const worker = await createWorker(lang, OEM.LSTM_ONLY, {
    logger: (msg) => {
      if (!progressHandler) return;
      const rawPct = Math.max(0, Math.min(1, msg.progress || 0));
      let mapped = 20;
      if (msg.status === 'loading tesseract core') {
        mapped = 12 + Math.round(rawPct * 12);
      } else if (msg.status === 'loading language traineddata') {
        mapped = 24 + Math.round(rawPct * 18);
      } else if (msg.status === 'initializing api' || msg.status === 'initializing tesseract') {
        mapped = 42 + Math.round(rawPct * 6);
      } else if (msg.status === 'recognizing text') {
        mapped = 48 + Math.round(rawPct * 42);
      }
      progressHandler({
        progress: mapped,
        statusText: mapLoggerStatus(msg.status),
      });
    },
  });

  cachedWorker = worker;
  cachedLang = lang;
  return worker;
}

export async function runImageToTable(params: {
  imageUrl: string;
  language: string;
  tableMode: TableMode;
  preprocess: PreprocessPreset;
  rotation: number;
  cropRect?: CropRect | null;
  headerColumns: [string, string, string, string, string, string];
  onProgress?: (update: OcrProgressUpdate) => void;
}): Promise<RunOcrResult> {
  const start = performance.now();
  const {
    imageUrl,
    language,
    tableMode,
    preprocess,
    rotation,
    cropRect = null,
    headerColumns,
    onProgress,
  } = params;

  onProgress?.({ progress: 5, statusText: 'Cleaning image & detecting borders…' });
  const processed = await preprocessImage(imageUrl, preprocess, rotation, cropRect);

  onProgress?.({ progress: 15, statusText: 'Preparing OCR engine…' });
  progressHandler = onProgress || null;

  try {
    const worker = await getWorker(language);

    // Choose segmentation mode smartly:
    // - Full uncropped invoice pages contain logos, headers, QR codes, stamps → PSM.AUTO ('3')
    // - Cropped table regions or strict bordered grids → PSM.SINGLE_BLOCK ('6')
    // - Sparse borderless layouts → PSM.SPARSE_TEXT ('11')
    const psm =
      tableMode === 'columns'
        ? PSM.SPARSE_TEXT
        : cropRect || tableMode === 'bordered'
        ? PSM.SINGLE_BLOCK
        : PSM.AUTO;

    await worker.setParameters({
      tessedit_pageseg_mode: psm,
      preserve_interword_spaces: tableMode === 'bordered' || cropRect ? '1' : '0',
      user_defined_dpi: '300',
    });

    const result = await worker.recognize(
      processed.canvas,
      {},
      {
        text: true,
        blocks: true,
        tsv: true,
      }
    );

    onProgress?.({ progress: 94, statusText: 'Reconstructing table grid…' });
    const words = extractWordsFromPage(result.data);
    const table = reconstructTable(
      words,
      processed.verticalLines,
      processed.horizontalLines,
      processed.width,
      processed.height,
      tableMode,
      headerColumns
    );

    const durationMs = Math.round(performance.now() - start);
    onProgress?.({ progress: 100, statusText: 'Ready' });

    return {
      table,
      processedUrl: processed.dataUrl,
      durationMs,
    };
  } finally {
    progressHandler = null;
  }
}

export async function terminateOcrWorker(): Promise<void> {
  if (cachedWorker) {
    try {
      await cachedWorker.terminate();
    } catch {
      // ignore
    }
    cachedWorker = null;
    cachedLang = null;
  }
}
