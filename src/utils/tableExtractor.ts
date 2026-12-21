import type { Page } from 'tesseract.js';
import type {
  CellMeta,
  ColumnSemanticType,
  DetectedGrid,
  OcrWord,
  TableData,
  TableMode,
} from '../types/converter';

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

export function hasArabicText(text: string): boolean {
  return ARABIC_CHAR_RE.test(text);
}

/**
 * Extract word-level bounding boxes from Tesseract v7 Page output.
 * Checks `blocks` first, and gracefully falls back to `tsv` if needed.
 */
export function extractWordsFromPage(page: Page): OcrWord[] {
  const words: OcrWord[] = [];

  if (page.blocks && page.blocks.length > 0) {
    for (const block of page.blocks) {
      for (const para of block.paragraphs || []) {
        for (const line of para.lines || []) {
          for (const w of line.words || []) {
            const clean = cleanToken(w.text);
            if (!clean || !w.bbox) continue;
            const bw = w.bbox.x1 - w.bbox.x0;
            const bh = w.bbox.y1 - w.bbox.y0;
            if (bw <= 1 || bh <= 1) continue;
            if (isBorderOrHallucination(clean, bw, bh, w.confidence)) continue;
            words.push({
              text: clean,
              confidence: Number.isFinite(w.confidence) ? w.confidence : 0,
              bbox: {
                x0: w.bbox.x0,
                y0: w.bbox.y0,
                x1: w.bbox.x1,
                y1: w.bbox.y1,
              },
            });
          }
        }
      }
    }
  }

  // Fallback to TSV parsing if blocks were empty
  if (words.length === 0 && page.tsv) {
    const lines = page.tsv.split(/\r?\n/);
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split('\t');
      if (cols.length < 12 || cols[0] !== '5') continue;
      const left = Number(cols[6]);
      const top = Number(cols[7]);
      const width = Number(cols[8]);
      const height = Number(cols[9]);
      const conf = Number(cols[10]);
      const rawText = cols.slice(11).join('\t');
      const clean = cleanToken(rawText);
      if (!clean || width <= 1 || height <= 1) continue;
      if (isBorderOrHallucination(clean, width, height, conf)) continue;
      words.push({
        text: clean,
        confidence: Number.isFinite(conf) ? Math.max(0, conf) : 0,
        bbox: {
          x0: left,
          y0: top,
          x1: left + width,
          y1: top + height,
        },
      });
    }
  }

  return words;
}

function cleanToken(text: string): string {
  return text
    .replace(/[\u200B-\u200F\uFEFF]/g, '')
    .replace(/^[|¦│┃┆┇]+|[|¦│┃┆┇]+$/g, '')
    .trim();
}

/**
 * Filter obvious table border / stamp / decorative line OCR hallucinations
 * such as "||||", "لملسللسدجساللللسسسسسسس", or ultra-low-confidence specks.
 */
function isBorderOrHallucination(text: string, width: number, height: number, conf: number): boolean {
  if (/^[|¦│┃─━┌┐└┘├┤┬┴┼_—–=~`\\^]+$/.test(text)) return true;

  // Extremely tall narrow vertical rule misread as single character
  if (text.length === 1 && height > width * 4.8 && conf < 75 && /[Il1!|[\]{}]/.test(text)) {
    return true;
  }

  // Extremely wide flat horizontal rule misread as Arabic repeated strokes (e.g. "لسسسسسسسسس")
  if (width > height * 9 && conf < 68 && /(.)\1{3,}/.test(text)) {
    return true;
  }
  if (text.length >= 10 && /(س|ل|ـ){4,}/.test(text) && conf < 70) {
    return true;
  }

  // Pure punctuation speck with poor confidence
  if (text.length <= 2 && conf < 40 && !/[0-9A-Za-z\u0600-\u06FF]/.test(text)) {
    return true;
  }

  // Very low-confidence noise token from logos/watermarks
  if (conf < 22 && !/\d/.test(text)) {
    return true;
  }

  return false;
}

function normalizeDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function cleanCodeToken(raw: string): string {
  const digitsFixed = normalizeDigits(raw).trim().replace(/\s+/g, '');
  if (/^[0-9OoIl\-/]+$/.test(digitsFixed) && /[0-9]/.test(digitsFixed)) {
    return digitsFixed.replace(/[Oo]/g, '0').replace(/[Il]/g, '1');
  }
  return raw.trim();
}

function joinWordsInReadingOrder(words: OcrWord[]): string {
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].text;

  const combined = words.map((w) => w.text).join(' ');
  const isRtl = hasArabicText(combined);

  const heights = words.map((w) => w.bbox.y1 - w.bbox.y0).filter((h) => h > 4);
  const medH = median(heights);

  const ordered = [...words].sort((a, b) => {
    const aMid = (a.bbox.y0 + a.bbox.y1) / 2;
    const bMid = (b.bbox.y0 + b.bbox.y1) / 2;
    if (Math.abs(aMid - bMid) > medH * 0.55) return aMid - bMid;
    if (isRtl) return b.bbox.x1 - a.bbox.x1;
    return a.bbox.x0 - b.bbox.x0;
  });

  return ordered.map((w) => w.text).join(' ');
}

function median(values: number[]): number {
  if (values.length === 0) return 16;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function clusterWordsIntoRows(words: OcrWord[]): OcrWord[][] {
  if (words.length === 0) return [];
  const heights = words.map((w) => w.bbox.y1 - w.bbox.y0).filter((h) => h > 4);
  const medH = median(heights);
  const yTol = Math.max(8, medH * 0.62);

  const sorted = [...words].sort((a, b) => {
    const aMid = (a.bbox.y0 + a.bbox.y1) / 2;
    const bMid = (b.bbox.y0 + b.bbox.y1) / 2;
    return aMid - bMid;
  });

  const rows: { words: OcrWord[]; sumMid: number }[] = [];

  for (const w of sorted) {
    const mid = (w.bbox.y0 + w.bbox.y1) / 2;
    let bestIdx = -1;
    let bestDist = Infinity;

    for (let i = Math.max(0, rows.length - 4); i < rows.length; i++) {
      const avgMid = rows[i].sumMid / rows[i].words.length;
      const dist = Math.abs(mid - avgMid);
      if (dist <= yTol && dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      rows[bestIdx].words.push(w);
      rows[bestIdx].sumMid += mid;
    } else {
      rows.push({ words: [w], sumMid: mid });
    }
  }

  return rows
    .sort((a, b) => a.sumMid / a.words.length - b.sumMid / b.words.length)
    .map((r) => r.words.sort((a, b) => a.bbox.x0 - b.bbox.x0));
}

interface Phrase {
  text: string;
  confidence: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  words: OcrWord[];
}

function buildRowPhrases(rowWords: OcrWord[], medH: number, spaceMultiplier: number): Phrase[] {
  if (rowWords.length === 0) return [];
  const sorted = [...rowWords].sort((a, b) => a.bbox.x0 - b.bbox.x0);
  const gapThreshold = Math.max(14, medH * spaceMultiplier);

  const phrases: Phrase[] = [];
  for (const w of sorted) {
    const prev = phrases[phrases.length - 1];
    if (prev && w.bbox.x0 - prev.x1 <= gapThreshold) {
      prev.words.push(w);
      prev.x1 = Math.max(prev.x1, w.bbox.x1);
      prev.y0 = Math.min(prev.y0, w.bbox.y0);
      prev.y1 = Math.max(prev.y1, w.bbox.y1);
      prev.text = joinWordsInReadingOrder(prev.words);
      prev.confidence =
        prev.words.reduce((sum, item) => sum + item.confidence, 0) / prev.words.length;
    } else {
      phrases.push({
        text: w.text,
        confidence: w.confidence,
        x0: w.bbox.x0,
        y0: w.bbox.y0,
        x1: w.bbox.x1,
        y1: w.bbox.y1,
        words: [w],
      });
    }
  }
  return phrases;
}

function inferColumnBoundsFromPhrases(
  rowPhrases: Phrase[][],
  imgWidth: number,
  medH: number
): number[] {
  if (rowPhrases.length === 0) return [0, imgWidth];

  let minX = imgWidth;
  let maxX = 0;
  for (const row of rowPhrases) {
    for (const p of row) {
      if (p.x0 < minX) minX = p.x0;
      if (p.x1 > maxX) maxX = p.x1;
    }
  }
  const contentSpan = Math.max(100, maxX - minX);

  const occupancy = new Uint16Array(Math.ceil(imgWidth) + 2);
  let contributingRows = 0;

  const multiPhraseRows = rowPhrases.filter((r) => r.length >= 2);
  const targetRows = multiPhraseRows.length >= 2 ? multiPhraseRows : rowPhrases;

  for (const row of targetRows) {
    if (row.length === 1 && row[0].x1 - row[0].x0 > contentSpan * 0.58) continue;
    contributingRows++;
    for (const p of row) {
      const start = Math.max(0, Math.floor(p.x0));
      const end = Math.min(occupancy.length - 1, Math.ceil(p.x1));
      for (let x = start; x <= end; x++) {
        occupancy[x]++;
      }
    }
  }

  if (contributingRows === 0) return [minX, maxX];

  const minGapWidth = Math.max(6, Math.round(medH * 0.55));
  const splitCenters: number[] = [];

  let inGap = false;
  let gapStart = 0;

  const scanStart = Math.max(0, Math.floor(minX) + 4);
  const scanEnd = Math.min(occupancy.length - 1, Math.ceil(maxX) - 4);

  for (let x = scanStart; x <= scanEnd; x++) {
    if (occupancy[x] === 0) {
      if (!inGap) {
        inGap = true;
        gapStart = x;
      }
    } else if (inGap) {
      const gapWidth = x - gapStart;
      if (gapWidth >= minGapWidth) {
        splitCenters.push(Math.round((gapStart + x) / 2));
      }
      inGap = false;
    }
  }

  if (splitCenters.length < 1 && contributingRows >= 4) {
    let vStart = -1;
    for (let x = scanStart; x <= scanEnd; x++) {
      if (occupancy[x] <= 1) {
        if (vStart < 0) vStart = x;
      } else if (vStart >= 0) {
        if (x - vStart >= Math.max(12, medH * 0.9)) {
          splitCenters.push(Math.round((vStart + x) / 2));
        }
        vStart = -1;
      }
    }
  }

  const pad = 8;
  return [
    Math.max(0, Math.floor(minX) - pad),
    ...splitCenters,
    Math.min(imgWidth, Math.ceil(maxX) + pad),
  ];
}

function sanitizeBorders(
  lines: number[],
  minPos: number,
  maxPos: number,
  minSpacing: number
): number[] {
  const unique: number[] = [];
  for (const pos of [...lines].sort((a, b) => a - b)) {
    if (pos < minPos - 60 || pos > maxPos + 60) continue;
    if (unique.length === 0 || pos - unique[unique.length - 1] >= minSpacing) {
      unique.push(pos);
    }
  }
  return unique;
}

function findBucket(val: number, bounds: number[]): number {
  for (let i = 0; i < bounds.length - 1; i++) {
    if (val < bounds[i + 1]) return i;
  }
  return Math.max(0, bounds.length - 2);
}

export function isLikelyHeaderRow(row: string[]): boolean {
  const joined = row.join(' ').toLowerCase();
  const hasKeywords =
    /(description|item\s*code|sku|qty|quantity|unit\s*price|price|total|amount|no\.|serial|البيان|الصنف|رقم الصنف|الكمية|الوحدة|السعر|الاجمالي|الإجمالي|مجموع)/.test(
      joined
    );
  const firstVal = normalizeDigits((row[0] ?? '').trim());
  const looksNumericRow = /^\d+$/.test(firstVal);
  return hasKeywords && !looksNumericRow;
}

function isPureNumberString(val: string): boolean {
  const n = normalizeDigits(val).replace(/,/g, '').trim();
  return /^[+-]?\d+(?:\.\d+)?$/.test(n);
}

function mergeCellMeta(a?: CellMeta, b?: CellMeta): CellMeta {
  if (!a && !b) return { confidence: null, bbox: null };
  if (!a) return b!;
  if (!b) return a;
  const confs = [a.confidence, b.confidence].filter(
    (c): c is number => c !== null && c !== undefined
  );
  const confidence = confs.length > 0 ? confs.reduce((x, y) => x + y, 0) / confs.length : null;
  let bbox = a.bbox || b.bbox;
  if (a.bbox && b.bbox) {
    bbox = {
      x0: Math.min(a.bbox.x0, b.bbox.x0),
      y0: Math.min(a.bbox.y0, b.bbox.y0),
      x1: Math.max(a.bbox.x1, b.bbox.x1),
      y1: Math.max(a.bbox.y1, b.bbox.y1),
    };
  }
  return { confidence, bbox };
}

function averageConfidence(metas: CellMeta[]): number | null {
  const valid = metas
    .map((m) => m.confidence)
    .filter((c): c is number => c !== null && c !== undefined);
  if (valid.length === 0) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function mapRowToSixCols(
  rawRow: string[],
  rawMeta: CellMeta[]
): { row: [string, string, string, string, string, string]; meta: CellMeta[]; isNoise: boolean } {
  const pairs = rawRow
    .map((text, idx) => ({
      text: text.trim(),
      meta: rawMeta[idx] ?? { confidence: null, bbox: null },
    }))
    .filter((p) => p.text.length > 0);

  if (pairs.length === 0) {
    return {
      row: ['', '', '', '', '', ''],
      meta: Array.from({ length: 6 }, () => ({ confidence: null, bbox: null })),
      isNoise: true,
    };
  }

  const upperJoined = pairs.map((p) => p.text.toUpperCase()).join(' ');
  if (upperJoined === 'A B C D E F' || /^A\s+B\s+C\s+D\s+E(\s+F)?$/.test(upperJoined)) {
    return {
      row: ['', '', '', '', '', ''],
      meta: Array.from({ length: 6 }, () => ({ confidence: null, bbox: null })),
      isNoise: true,
    };
  }

  if (pairs.length === 6) {
    return {
      row: [
        normalizeDigits(pairs[0].text),
        cleanCodeToken(pairs[1].text),
        pairs[2].text,
        pairs[3].text,
        normalizeDigits(pairs[4].text),
        normalizeDigits(pairs[5].text),
      ],
      meta: pairs.map((p) => p.meta),
      isNoise: false,
    };
  }

  const outRow: [string, string, string, string, string, string] = ['', '', '', '', '', ''];
  const outMeta: CellMeta[] = Array.from({ length: 6 }, () => ({ confidence: null, bbox: null }));

  let work = [...pairs];

  if (work.length >= 2 && /^[1-9]\d{0,4}$/.test(normalizeDigits(work[0].text))) {
    outRow[0] = normalizeDigits(work[0].text);
    outMeta[0] = work[0].meta;
    work = work.slice(1);
  }

  if (work.length >= 2) {
    const candidate = cleanCodeToken(work[0].text);
    if (/^(?:0\d[\d\-/]*|\d{3,}[\-/]\d+|[A-Z]{1,4}-?\d{2,})$/i.test(candidate)) {
      outRow[1] = candidate;
      outMeta[1] = work[0].meta;
      work = work.slice(1);
    }
  }

  if (work.length >= 1 && isPureNumberString(work[work.length - 1].text)) {
    const last = work.pop()!;
    outRow[5] = normalizeDigits(last.text);
    outMeta[5] = last.meta;
  }

  if (work.length >= 1 && isPureNumberString(work[work.length - 1].text)) {
    const price = work.pop()!;
    outRow[4] = normalizeDigits(price.text);
    outMeta[4] = price.meta;
  }

  if (work.length >= 2) {
    const lastText = work[work.length - 1].text;
    const prevText = work[work.length - 2].text;
    const unitPattern =
      /^(كيلو|كيس|كرتون|درزن|حبة|علبة|ربطة|طن|جالون|لتر|باكت|شد|pcs|pc|kg|g|box|bag|ctn|pack|doz|dz|ltr|ml)$/i;

    if (unitPattern.test(lastText) && /^\d+(?:\.\d+)?$/.test(normalizeDigits(prevText))) {
      const unitItem = work.pop()!;
      const qtyItem = work.pop()!;
      outRow[3] = `${normalizeDigits(qtyItem.text)} ${unitItem.text}`;
      outMeta[3] = mergeCellMeta(qtyItem.meta, unitItem.meta);
    } else if (
      /^\d+(?:\.\d+)?\s+[\u0600-\u06FFA-Za-z]+$/.test(normalizeDigits(lastText)) ||
      /^[\u0600-\u06FFA-Za-z]+\s+\d+(?:\.\d+)?$/.test(normalizeDigits(lastText))
    ) {
      const qtyItem = work.pop()!;
      outRow[3] = qtyItem.text;
      outMeta[3] = qtyItem.meta;
    } else if (work.length >= 2 && isPureNumberString(lastText)) {
      const qtyItem = work.pop()!;
      outRow[3] = normalizeDigits(qtyItem.text);
      outMeta[3] = qtyItem.meta;
    }
  } else if (work.length === 1 && !outRow[2]) {
    outRow[2] = work[0].text;
    outMeta[2] = work[0].meta;
    work = [];
  }

  if (work.length > 0) {
    outRow[2] = work.map((w) => w.text).join(' ');
    outMeta[2] = work.reduce<CellMeta>(
      (acc, cur) => mergeCellMeta(acc, cur.meta),
      { confidence: null, bbox: null }
    );
  }

  // Flag obvious non-table logo / stamp / border gibberish rows:
  // No serial number, no SKU code, no price, no total, AND either low OCR confidence (<52%)
  // or short stray tokens like "oe", "w-wh", "oa EC".
  const hasAnyStructuredCol = Boolean(outRow[0] || outRow[1] || outRow[4] || outRow[5]);
  const avg = averageConfidence(outMeta);
  const descLen = outRow[2].trim().length;
  const isGarbageText =
    !hasAnyStructuredCol &&
    ((avg !== null && avg < 52) ||
      (descLen <= 6 && !hasArabicText(outRow[2])) ||
      /(س|ل|ـ){4,}/.test(outRow[2]));

  return { row: outRow, meta: outMeta, isNoise: isGarbageText };
}

/**
 * Normalize ANY table into the exact 6-column invoice/stock-sheet layout WITH header row:
 * [No. | Item Code | Description | Qty / Unit | Unit Price | Total]
 */
export function normalizeToSixColumnInvoice(
  rows: string[][],
  meta: CellMeta[][],
  headerColumns: [string, string, string, string, string, string]
): {
  rows: string[][];
  meta: CellMeta[][];
  columnTypes: ColumnSemanticType[];
  skippedRowsCount: number;
} {
  const mappedRows: string[][] = [];
  const mappedMeta: CellMeta[][] = [];
  const fallbackRows: string[][] = [];
  const fallbackMeta: CellMeta[][] = [];
  let skippedRowsCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const rawRow = rows[i];
    const rawMeta = meta[i] ?? [];
    if (i === 0 && isLikelyHeaderRow(rawRow)) {
      continue;
    }
    const { row, meta: m, isNoise } = mapRowToSixCols(rawRow, rawMeta);
    if (row.some((c) => c.trim().length > 0)) {
      fallbackRows.push(row);
      fallbackMeta.push(m);
      if (isNoise) {
        skippedRowsCount++;
      } else {
        mappedRows.push(row);
        mappedMeta.push(m);
      }
    }
  }

  // Only drop noise rows if we actually retained meaningful table rows; otherwise keep fallback so user never sees a blank sheet
  const finalRows = mappedRows.length > 0 ? mappedRows : fallbackRows;
  const finalMeta = mappedRows.length > 0 ? mappedMeta : fallbackMeta;
  const finalSkipped = mappedRows.length > 0 ? skippedRowsCount : 0;

  const headerMeta: CellMeta[] = headerColumns.map(() => ({ confidence: null, bbox: null }));

  return {
    rows: [[...headerColumns], ...finalRows],
    meta: [headerMeta, ...finalMeta],
    columnTypes: ['number', 'code', 'text', 'qty', 'price', 'total'],
    skippedRowsCount: finalSkipped,
  };
}

export function reconstructTable(
  words: OcrWord[],
  verticalLines: number[],
  horizontalLines: number[],
  processedWidth: number,
  processedHeight: number,
  mode: TableMode,
  headerColumns: [string, string, string, string, string, string] = [
    'No.',
    'Item Code',
    'Description',
    'Qty / Unit',
    'Unit Price',
    'Total',
  ]
): TableData {
  if (words.length === 0) {
    return {
      rows: mode === 'invoice-6col' ? [[...headerColumns]] : [['']],
      meta: [
        mode === 'invoice-6col'
          ? headerColumns.map(() => ({ confidence: null, bbox: null }))
          : [{ confidence: null, bbox: null }],
      ],
      words: [],
      grid: {
        verticalLines,
        horizontalLines,
        columnBounds: [0, processedWidth],
        rowBounds: [0, processedHeight],
        usedBorders: false,
      },
      avgConfidence: 0,
      processedWidth,
      processedHeight,
      columnTypes:
        mode === 'invoice-6col' ? ['number', 'code', 'text', 'qty', 'price', 'total'] : undefined,
      skippedRowsCount: 0,
    };
  }

  const avgConfidence =
    words.reduce((acc, w) => acc + w.confidence, 0) / Math.max(1, words.length);

  const heights = words.map((w) => w.bbox.y1 - w.bbox.y0).filter((h) => h > 4);
  const medH = median(heights);

  const minWX = Math.min(...words.map((w) => w.bbox.x0));
  const maxWX = Math.max(...words.map((w) => w.bbox.x1));
  const minWY = Math.min(...words.map((w) => w.bbox.y0));
  const maxWY = Math.max(...words.map((w) => w.bbox.y1));

  if (mode === 'lines') {
    const wordRows = clusterWordsIntoRows(words);
    const rows = wordRows.map((rw) => [joinWordsInReadingOrder(rw)]);
    const meta: CellMeta[][] = wordRows.map((rw) => [
      {
        confidence: rw.reduce((a, b) => a + b.confidence, 0) / rw.length,
        bbox: {
          x0: Math.min(...rw.map((w) => w.bbox.x0)),
          y0: Math.min(...rw.map((w) => w.bbox.y0)),
          x1: Math.max(...rw.map((w) => w.bbox.x1)),
          y1: Math.max(...rw.map((w) => w.bbox.y1)),
        },
      },
    ]);
    const rowBounds = [
      Math.max(0, minWY - 6),
      ...wordRows.slice(0, -1).map((rw, i) => {
        const yEnd = Math.max(...rw.map((w) => w.bbox.y1));
        const nextStart = Math.min(...wordRows[i + 1].map((w) => w.bbox.y0));
        return Math.round((yEnd + nextStart) / 2);
      }),
      Math.min(processedHeight, maxWY + 6),
    ];

    return {
      rows,
      meta,
      words,
      grid: {
        verticalLines,
        horizontalLines,
        columnBounds: [Math.max(0, minWX - 8), Math.min(processedWidth, maxWX + 8)],
        rowBounds,
        usedBorders: false,
      },
      avgConfidence,
      processedWidth,
      processedHeight,
      skippedRowsCount: 0,
    };
  }

  const cleanV = sanitizeBorders(verticalLines, minWX, maxWX, Math.max(28, medH * 1.6));
  const cleanH = sanitizeBorders(horizontalLines, minWY, maxWY, Math.max(18, medH * 0.95));

  const hasStrongGrid = cleanV.length >= 3 && cleanH.length >= 3;
  const shouldUseBorders =
    mode === 'bordered'
      ? cleanV.length >= 2 || cleanH.length >= 2
      : (mode === 'auto' || mode === 'invoice-6col') && hasStrongGrid;

  let columnBounds: number[];
  let rowBounds: number[];
  let rows: string[][];
  let meta: CellMeta[][];

  if (shouldUseBorders) {
    columnBounds = [...cleanV];
    if (columnBounds.length === 0 || columnBounds[0] > minWX + medH) {
      columnBounds.unshift(Math.max(0, Math.floor(minWX) - 8));
    }
    if (columnBounds[columnBounds.length - 1] < maxWX - medH) {
      columnBounds.push(Math.min(processedWidth, Math.ceil(maxWX) + 8));
    }

    if (cleanH.length >= 3) {
      rowBounds = [...cleanH];
      if (rowBounds[0] > minWY + medH) {
        rowBounds.unshift(Math.max(0, Math.floor(minWY) - 6));
      }
      if (rowBounds[rowBounds.length - 1] < maxWY - medH) {
        rowBounds.push(Math.min(processedHeight, Math.ceil(maxWY) + 6));
      }
    } else {
      const wordRows = clusterWordsIntoRows(words);
      rowBounds = [
        Math.max(0, Math.floor(minWY) - 6),
        ...wordRows.slice(0, -1).map((rw, i) => {
          const yEnd = Math.max(...rw.map((w) => w.bbox.y1));
          const nextStart = Math.min(...wordRows[i + 1].map((w) => w.bbox.y0));
          return Math.round((yEnd + nextStart) / 2);
        }),
        Math.min(processedHeight, Math.ceil(maxWY) + 6),
      ];
    }

    const numRows = Math.max(1, rowBounds.length - 1);
    const numCols = Math.max(1, columnBounds.length - 1);

    const cellBuckets: OcrWord[][][] = Array.from({ length: numRows }, () =>
      Array.from({ length: numCols }, () => [])
    );

    for (const w of words) {
      const cx = (w.bbox.x0 + w.bbox.x1) / 2;
      const cy = (w.bbox.y0 + w.bbox.y1) / 2;
      const r = findBucket(cy, rowBounds);
      const c = findBucket(cx, columnBounds);
      if (r >= 0 && r < numRows && c >= 0 && c < numCols) {
        cellBuckets[r][c].push(w);
      }
    }

    rows = [];
    meta = [];

    for (let r = 0; r < numRows; r++) {
      const rowTexts: string[] = [];
      const rowMetas: CellMeta[] = [];
      let hasText = false;

      for (let c = 0; c < numCols; c++) {
        const bw = cellBuckets[r][c];
        if (bw.length === 0) {
          rowTexts.push('');
          rowMetas.push({ confidence: null, bbox: null });
          continue;
        }
        hasText = true;
        rowTexts.push(joinWordsInReadingOrder(bw));
        rowMetas.push({
          confidence: bw.reduce((sum, item) => sum + item.confidence, 0) / bw.length,
          bbox: {
            x0: Math.min(...bw.map((w) => w.bbox.x0)),
            y0: Math.min(...bw.map((w) => w.bbox.y0)),
            x1: Math.max(...bw.map((w) => w.bbox.x1)),
            y1: Math.max(...bw.map((w) => w.bbox.y1)),
          },
        });
      }

      if (hasText) {
        rows.push(rowTexts);
        meta.push(rowMetas);
      }
    }
  } else {
    const wordRows = clusterWordsIntoRows(words);
    const spaceMult = mode === 'columns' ? 1.05 : 1.25;
    const rowPhrases = wordRows.map((rw) => buildRowPhrases(rw, medH, spaceMult));

    columnBounds = inferColumnBoundsFromPhrases(rowPhrases, processedWidth, medH);
    rowBounds = [
      Math.max(0, Math.floor(minWY) - 6),
      ...wordRows.slice(0, -1).map((rw, i) => {
        const yEnd = Math.max(...rw.map((w) => w.bbox.y1));
        const nextStart = Math.min(...wordRows[i + 1].map((w) => w.bbox.y0));
        return Math.round((yEnd + nextStart) / 2);
      }),
      Math.min(processedHeight, Math.ceil(maxWY) + 6),
    ];

    const numCols = Math.max(1, columnBounds.length - 1);
    rows = [];
    meta = [];

    for (const phrases of rowPhrases) {
      const cellBuckets: Phrase[][] = Array.from({ length: numCols }, () => []);

      for (const p of phrases) {
        let bestCol = findBucket((p.x0 + p.x1) / 2, columnBounds);
        let bestOverlap = -1;

        for (let c = 0; c < numCols; c++) {
          const left = Math.max(p.x0, columnBounds[c]);
          const right = Math.min(p.x1, columnBounds[c + 1]);
          const overlap = right - left;
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            bestCol = c;
          }
        }
        cellBuckets[bestCol].push(p);
      }

      const rowTexts: string[] = [];
      const rowMetas: CellMeta[] = [];

      for (let c = 0; c < numCols; c++) {
        const bucket = cellBuckets[c];
        if (bucket.length === 0) {
          rowTexts.push('');
          rowMetas.push({ confidence: null, bbox: null });
          continue;
        }
        const allWords = bucket.flatMap((p) => p.words);
        rowTexts.push(joinWordsInReadingOrder(allWords));
        rowMetas.push({
          confidence: allWords.reduce((sum, w) => sum + w.confidence, 0) / allWords.length,
          bbox: {
            x0: Math.min(...allWords.map((w) => w.bbox.x0)),
            y0: Math.min(...allWords.map((w) => w.bbox.y0)),
            x1: Math.max(...allWords.map((w) => w.bbox.x1)),
            y1: Math.max(...allWords.map((w) => w.bbox.y1)),
          },
        });
      }

      rows.push(rowTexts);
      meta.push(rowMetas);
    }
  }

  if (rows.length > 0 && rows[0].length > 1) {
    const numCols = rows[0].length;
    const keepCols: number[] = [];
    for (let c = 0; c < numCols; c++) {
      if (rows.some((r) => (r[c] || '').trim().length > 0)) {
        keepCols.push(c);
      }
    }
    if (keepCols.length > 0 && keepCols.length < numCols) {
      rows = rows.map((r) => keepCols.map((c) => r[c] ?? ''));
      meta = meta.map((m) => keepCols.map((c) => m[c] ?? { confidence: null, bbox: null }));
    }
  }

  let columnTypes: ColumnSemanticType[] | undefined;
  let skippedRowsCount = 0;
  if (mode === 'invoice-6col') {
    const normalized = normalizeToSixColumnInvoice(rows, meta, headerColumns);
    rows = normalized.rows;
    meta = normalized.meta;
    columnTypes = normalized.columnTypes;
    skippedRowsCount = normalized.skippedRowsCount;
  }

  if (rows.length === 0) {
    rows = [['']];
    meta = [[{ confidence: null, bbox: null }]];
  }

  const grid: DetectedGrid = {
    verticalLines,
    horizontalLines,
    columnBounds,
    rowBounds,
    usedBorders: shouldUseBorders,
  };

  return {
    rows,
    meta,
    words,
    grid,
    avgConfidence,
    processedWidth,
    processedHeight,
    columnTypes,
    skippedRowsCount,
  };
}
