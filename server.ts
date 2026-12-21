import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface ExtractTableBody {
  imageBase64?: string;
  mimeType?: string;
  tableMode?: string;
  language?: string;
  headerColumns?: string[];
}

interface AiTableResult {
  headers: string[];
  rows: string[][];
}

const ALLOWED_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/bmp',
]);

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 0;
      const isTransient =
        status === 429 ||
        status >= 500 ||
        /rate|timeout|temporar|overloaded|ECONNRESET/i.test(msg);
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 700 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

function buildSystemInstruction(tableMode: string, headerColumns: string[]): string {
  if (tableMode === 'invoice-6col') {
    const colList = headerColumns.slice(0, 6);
    while (colList.length < 6) colList.push(`Column ${colList.length + 1}`);
    return [
      'You are a precision document-to-Excel table extractor specialized in Arabic and English invoices, stock sheets, and spreadsheets.',
      'Extract ONLY the line-item data rows from the image into EXACTLY 6 columns per row, in this exact order:',
      `1. "${colList[0]}" — Serial / line number (e.g., "125", "126", "1"). If not present on the image, number sequentially ("1", "2", "3"...) starting at 1.`,
      `2. "${colList[1]}" — Item Code / SKU (e.g., "014142", "014031-1"). PRESERVE ALL LEADING ZEROS AND HYPHENS EXACTLY as written.`,
      `3. "${colList[2]}" — Item Description in its original script (keep Arabic text accurate and in natural Unicode right-to-left order, e.g. "بذر بقدونس شد 10 كيلو"). Do NOT translate Arabic to English and do NOT invent or garble words.`,
      `4. "${colList[3]}" — Quantity and unit together (e.g., "1 كيلو", "1 كيس", "2 كيلو", "1 كرتون", "0.5 درزن").`,
      `5. "${colList[4]}" — Unit Price as a clean Western digit number (e.g., "25", "115", "145.50").`,
      `6. "${colList[5]}" — Line Total / Amount as a clean Western digit number (e.g., "3.74", "34.43", "19.46").`,
      'Rules:',
      '- IGNORE company logos, QR codes, tax numbers, addresses, page titles, Excel column letters (A, B, C, D, E, F), Excel row indices, signatures, stamps, and decorative borders.',
      '- Convert any Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩) in numeric/code columns to standard Western digits (0123456789).',
      '- Return the exact 6-element headers array provided above in `headers`, and do NOT repeat the header row inside `rows`.',
      '- Every entry inside `rows` MUST be an array of EXACTLY 6 strings. Use "" if a specific cell is blank.',
    ].join('\n');
  }

  return [
    'You are a precision document-to-Excel table extractor supporting Arabic, English, and multilingual tables.',
    'Extract the main table from the image faithfully into clean columns and rows.',
    'Rules:',
    '- Return column headers in `headers` (if the image has no header row, generate concise descriptive headers).',
    '- Keep every Arabic word in accurate natural Unicode reading order; do NOT translate or garble text.',
    '- PRESERVE leading zeros and hyphens in SKU/Item Code columns (e.g., "014142", "014031-1").',
    '- Use standard Western digits (0123456789) for numbers and codes.',
    '- Ignore logos, stamps, QR codes, decorative borders, and Excel screenshot frame letters (A, B, C...).',
    '- Every row in `rows` must have the same length as `headers`. Use "" for blank cells.',
  ].join('\n');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/extract-table', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as ExtractTableBody;
      const rawBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      const rawMime = typeof body.mimeType === 'string' ? body.mimeType.toLowerCase() : 'image/png';
      const tableMode = typeof body.tableMode === 'string' ? body.tableMode : 'invoice-6col';
      const language = typeof body.language === 'string' ? body.language : 'ara+eng';
      const headerColumns =
        Array.isArray(body.headerColumns) && body.headerColumns.length >= 6
          ? body.headerColumns.slice(0, 6).map((h) => String(h ?? '').trim() || 'Column')
          : ['No.', 'Item Code', 'Description', 'Qty / Unit', 'Unit Price', 'Total'];

      if (!rawBase64) {
        res.status(400).json({ error: 'Missing image data.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error:
            'Server API key is not configured. Check your Settings > Secrets panel or switch Engine to Offline OCR.',
        });
        return;
      }

      const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      const safeMime = ALLOWED_MIMES.has(normalizedMime) ? normalizedMime : 'image/png';
      const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');

      const systemInstruction = buildSystemInstruction(tableMode, headerColumns);
      const userPrompt =
        tableMode === 'invoice-6col'
          ? `Extract every line item row from this table image (primary language hint: ${language}) into the exact 6 columns: ${headerColumns.join(' | ')}. Preserve all Arabic text accurately and preserve leading zeros in item codes.`
          : `Extract the complete table from this image (primary language hint: ${language}) with clean headers and rows.`;

      const interaction = await callGeminiWithRetry(() =>
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction: systemInstruction,
          input: [
            {
              type: 'image',
              mime_type: safeMime,
              data: cleanBase64,
            },
            {
              type: 'text',
              text: userPrompt,
            },
          ],
          generation_config: {
            thinking_level: 'low',
          },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                headers: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'Column header labels for Row 1 of the Excel sheet.',
                },
                rows: {
                  type: 'array',
                  items: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  description: 'Extracted table data rows in top-to-bottom order.',
                },
              },
              required: ['headers', 'rows'],
            },
          },
        })
      );

      const rawJson = interaction.output_text?.trim() ?? '';
      if (!rawJson) {
        res.status(502).json({ error: 'The extraction model returned an empty response. Please retry.' });
        return;
      }

      let parsed: AiTableResult;
      try {
        parsed = JSON.parse(rawJson) as AiTableResult;
      } catch {
        res.status(502).json({ error: 'Could not parse structured table output. Please retry.' });
        return;
      }

      const outHeaders =
        tableMode === 'invoice-6col'
          ? headerColumns
          : Array.isArray(parsed.headers) && parsed.headers.length > 0
          ? parsed.headers.map((h) => String(h ?? '').trim())
          : ['Column 1'];

      const targetCols = Math.max(1, outHeaders.length);
      const outRows: string[][] = Array.isArray(parsed.rows)
        ? parsed.rows
            .filter((r) => Array.isArray(r))
            .map((r) => {
              const row = r.slice(0, targetCols).map((cell) => String(cell ?? '').trim());
              while (row.length < targetCols) row.push('');
              return row;
            })
            .filter((r) => r.some((cell) => cell.length > 0))
        : [];

      res.json({
        headers: outHeaders,
        rows: outRows,
        model: 'gemini-helium',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unexpected extraction error.';
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 500;

      if (status === 403 || status === 401 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
        res.status(403).json({
          error:
            'Please check your API key in Settings > Secrets, or switch Engine to Offline Browser OCR.',
        });
        return;
      }
      if (status === 429 || /RESOURCE_EXHAUSTED/i.test(msg)) {
        res.status(429).json({
          error:
            'Free-tier quota reached right now. Wait a moment and retry, or switch Engine to Offline Browser OCR.',
        });
        return;
      }
      res.status(500).json({ error: msg });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SheetSnap server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
