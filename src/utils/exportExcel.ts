import * as XLSX from 'xlsx';
import type {
  ColumnSemanticType,
  ConversionJob,
  ExportFormat,
  ExportOptions,
} from '../types/converter';

/**
 * Strip file extension for clean output filenames.
 */
export function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '') || 'converted-table';
}

/**
 * Make a safe, unique Excel worksheet tab name (<= 31 chars, no invalid chars).
 */
function makeUniqueSheetName(base: string, usedNames: Set<string>): string {
  const cleaned =
    stripExtension(base)
      .replace(/[:\\/?*[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Sheet';

  let candidate = cleaned.slice(0, 31);
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` ${counter}`;
    candidate = cleaned.slice(0, Math.max(1, 31 - suffix.length)) + suffix;
    counter++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Detects values that should stay text in Excel so leading zeros or dashed SKUs aren't corrupted.
 */
export function isCodeLikeValue(raw: string): boolean {
  const t = raw.trim();
  if (!t) return false;
  // Leading zero digits e.g. "014142", "017356"
  if (/^0\d+$/.test(t)) return true;
  // Digits with dash/slash suffix e.g. "014031-1", "012022-1"
  if (/^\d{3,}[-/]\d+$/.test(t)) return true;
  return false;
}

/**
 * Detect whether a string represents a numeric value (number, currency, percentage)
 * and return a typed value + optional Excel number format.
 */
export function parseSmartCellValue(
  raw: string,
  colType?: ColumnSemanticType,
  preserveLeadingZeros: boolean = true
): {
  value: string | number;
  numFmt?: string;
  isNumeric: boolean;
  forceText?: boolean;
} {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { value: '', isNumeric: false };
  }

  // Always preserve Item Code / SKU as Excel text ('@')
  if (colType === 'code' || (preserveLeadingZeros && isCodeLikeValue(trimmed))) {
    return { value: trimmed, numFmt: '@', isNumeric: false, forceText: true };
  }

  // Percentage e.g. "12.5%" or "-3%"
  const pctMatch = trimmed.match(/^([+-]?\d{1,3}(?:,\d{3})*(?:\.\d+)?|[+-]?\d+(?:\.\d+)?)\s*%$/);
  if (pctMatch) {
    const num = Number(pctMatch[1].replace(/,/g, ''));
    if (Number.isFinite(num)) {
      const decimals = pctMatch[1].includes('.') ? pctMatch[1].split('.')[1].length : 0;
      const zeros = decimals > 0 ? `.${'0'.repeat(Math.min(4, decimals))}` : '';
      return { value: num / 100, numFmt: `0${zeros}%`, isNumeric: true };
    }
  }

  // Currency e.g. "$1,240.50", "-$45.00", "($45.00)", "€250.00", "£80"
  const parenNeg = /^\(([^)]+)\)$/.exec(trimmed);
  const inner = parenNeg ? parenNeg[1].trim() : trimmed;
  const currMatch = inner.match(/^([+-]?)\s*([$€£¥₹])\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)$/);
  if (currMatch) {
    const sign = parenNeg || currMatch[1] === '-' ? -1 : 1;
    const symbol = currMatch[2];
    const num = Number(currMatch[3].replace(/,/g, '')) * sign;
    if (Number.isFinite(num)) {
      const hasDecimals = currMatch[3].includes('.');
      return {
        value: num,
        numFmt: hasDecimals ? `${symbol}#,##0.00` : `${symbol}#,##0`,
        isNumeric: true,
      };
    }
  }

  // Plain integer or decimal with optional thousands commas
  if (!/^0\d+/.test(inner.replace(/^[+-]/, ''))) {
    const plainMatch = inner.match(/^([+-]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?$/);
    if (plainMatch) {
      const sign = parenNeg || plainMatch[1] === '-' ? -1 : 1;
      const normalized = `${plainMatch[2].replace(/,/g, '')}${plainMatch[3] || ''}`;
      const num = Number(normalized) * sign;
      if (Number.isFinite(num) && Math.abs(num) < 1e15) {
        const hasCommas = plainMatch[2].includes(',');
        const decLen = plainMatch[3] ? plainMatch[3].length - 1 : 0;
        let fmt: string | undefined;
        if (colType === 'total') {
          fmt = '#,##0.00';
        } else if (colType === 'price') {
          fmt = decLen > 0 ? '#,##0.00' : '#,##0';
        } else if (hasCommas || decLen > 0) {
          fmt = `${hasCommas ? '#,##0' : '0'}${decLen > 0 ? `.${'0'.repeat(Math.min(6, decLen))}` : ''}`;
        }
        return { value: num, numFmt: fmt, isNumeric: true };
      }
    }
  }

  return { value: raw, isNumeric: false };
}

/**
 * Simple helper for spreadsheet editor alignment & numeric count.
 */
export function isNumericCellText(raw: string, colType?: ColumnSemanticType): boolean {
  return parseSmartCellValue(raw, colType, true).isNumeric;
}

/**
 * Build a formatted SheetJS worksheet from string rows with exact column widths,
 * leading-zero SKU text preservation, and optional AutoFilter header.
 */
function buildWorksheet(
  rows: string[][],
  options: ExportOptions,
  columnTypes?: ColumnSemanticType[]
): XLSX.WorkSheet {
  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 1);
  const aoa: (string | number)[][] = [];
  const metaMap: Map<string, { numFmt?: string; forceText?: boolean }> = new Map();

  for (let r = 0; r < rows.length; r++) {
    const rowOut: (string | number)[] = [];
    for (let c = 0; c < maxCols; c++) {
      const raw = rows[r]?.[c] ?? '';
      const isHeader = options.firstRowAsHeader && r === 0;
      const colType = columnTypes?.[c];

      if (isHeader) {
        rowOut.push(raw);
        continue;
      }

      if (colType === 'code' || (options.preserveLeadingZeros && isCodeLikeValue(raw))) {
        rowOut.push(raw);
        metaMap.set(XLSX.utils.encode_cell({ r, c }), { numFmt: '@', forceText: true });
      } else if (options.parseNumbers) {
        const parsed = parseSmartCellValue(raw, colType, options.preserveLeadingZeros);
        rowOut.push(parsed.value);
        if (parsed.numFmt || parsed.forceText) {
          metaMap.set(XLSX.utils.encode_cell({ r, c }), {
            numFmt: parsed.numFmt,
            forceText: parsed.forceText,
          });
        }
      } else {
        rowOut.push(raw);
      }
    }
    aoa.push(rowOut);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Enforce explicit Excel cell types and number formats (e.g. Text '@' for 014142 codes!)
  metaMap.forEach((info, addr) => {
    const cell = ws[addr];
    if (!cell) return;
    if (info.forceText) {
      cell.t = 's';
      cell.z = '@';
    } else if (info.numFmt) {
      cell.z = info.numFmt;
    }
  });

  // Auto-fit column widths generously (wider for Arabic/English descriptions)
  const colWidths = Array.from({ length: maxCols }, (_, c) => {
    let maxLen = 8;
    for (let r = 0; r < rows.length; r++) {
      const str = String(rows[r]?.[c] ?? '');
      // Give Arabic characters a slight width cushion so Excel never clips with ### or overflow
      const weightedLen = /[\u0600-\u06FF]/.test(str) ? Math.ceil(str.length * 1.15) : str.length;
      if (weightedLen > maxLen) maxLen = weightedLen;
    }
    const minW = columnTypes?.[c] === 'text' ? 32 : columnTypes?.[c] === 'code' ? 14 : 10;
    return { wch: Math.min(54, Math.max(minW, maxLen + 4)) };
  });
  ws['!cols'] = colWidths;

  // Enable AutoFilter on header row
  if (options.firstRowAsHeader && rows.length > 1) {
    ws['!autofilter'] = {
      ref: XLSX.utils.encode_range({
        s: { r: 0, c: 0 },
        e: { r: rows.length - 1, c: maxCols - 1 },
      }),
    };
  }

  return ws;
}

function escapeCsvCell(val: string, delimiter: string): string {
  const needsQuote =
    val.includes(delimiter) || val.includes('"') || val.includes('\n') || val.includes('\r');
  if (!needsQuote) return val;
  return `"${val.replace(/"/g, '""')}"`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportSingleTable(
  rows: string[][],
  baseFileName: string,
  format: ExportFormat,
  options: ExportOptions,
  columnTypes?: ColumnSemanticType[]
): void {
  const stem = stripExtension(baseFileName);

  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new();
    const ws = buildWorksheet(rows, options, columnTypes);
    const sheetName = makeUniqueSheetName(stem, new Set());
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    triggerDownload(
      new Blob([out], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `${stem}.xlsx`
    );
    return;
  }

  if (format === 'csv' || format === 'tsv') {
    const delim = format === 'csv' ? ',' : '\t';
    const content = rows
      .map((row) => row.map((cell) => escapeCsvCell(cell ?? '', delim)).join(delim))
      .join('\r\n');
    const bom = options.includeUtf8Bom ? '\uFEFF' : '';
    const mime =
      format === 'csv' ? 'text/csv;charset=utf-8' : 'text/tab-separated-values;charset=utf-8';
    triggerDownload(new Blob([bom + content], { type: mime }), `${stem}.${format}`);
    return;
  }

  if (format === 'json') {
    let payload: unknown;
    if (options.firstRowAsHeader && rows.length > 1) {
      const headers = rows[0].map((h, i) => h.trim() || `Column ${i + 1}`);
      payload = rows.slice(1).map((r) => {
        const obj: Record<string, string | number> = {};
        headers.forEach((h, i) => {
          const raw = r[i] ?? '';
          obj[h] = options.parseNumbers
            ? parseSmartCellValue(raw, columnTypes?.[i], options.preserveLeadingZeros).value
            : raw;
        });
        return obj;
      });
    } else {
      payload = rows.map((r) =>
        r.map((cell, i) =>
          options.parseNumbers
            ? parseSmartCellValue(cell, columnTypes?.[i], options.preserveLeadingZeros).value
            : cell
        )
      );
    }
    triggerDownload(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }),
      `${stem}.json`
    );
  }
}

export function exportBatchWorkbook(jobs: ConversionJob[], options: ExportOptions): number {
  const readyJobs = jobs.filter((j) => j.status === 'done' && j.table);
  if (readyJobs.length === 0) return 0;

  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  for (const job of readyJobs) {
    if (!job.table) continue;
    const sheetName = makeUniqueSheetName(job.fileName, usedNames);
    const ws = buildWorksheet(job.table.rows, options, job.table.columnTypes);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const dateStamp = new Date().toISOString().slice(0, 10);
  triggerDownload(
    new Blob([out], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `sheetsnap-batch-${dateStamp}.xlsx`
  );
  return readyJobs.length;
}

export async function copyRowsForExcel(rows: string[][]): Promise<void> {
  const tsv = rows
    .map((row) =>
      row
        .map((cell) => (cell ?? '').replace(/\r?\n/g, ' ').replace(/\t/g, ' '))
        .join('\t')
    )
    .join('\n');
  await navigator.clipboard.writeText(tsv);
}

/**
 * Convert 0-based column index to Excel column letter (0 -> A, 25 -> Z, 26 -> AA).
 */
export function colIndexToLetter(index: number): string {
  let n = index;
  let letters = '';
  while (n >= 0) {
    letters = String.fromCharCode((n % 26) + 65) + letters;
    n = Math.floor(n / 26) - 1;
  }
  return letters;
}
