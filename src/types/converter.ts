export type TableMode = 'invoice-6col' | 'auto' | 'bordered' | 'columns' | 'lines';

export type PreprocessPreset = 'auto' | 'high-contrast' | 'light-scan' | 'original';

export type JobStatus = 'queued' | 'processing' | 'done' | 'error';

export type ExportFormat = 'xlsx' | 'csv' | 'tsv' | 'json';

export type ColumnSemanticType = 'number' | 'code' | 'text' | 'qty' | 'price' | 'total';

export type HeaderPresetId = 'english' | 'arabic' | 'bilingual' | 'custom';

export interface CropRect {
  /** Normalized coordinates 0..1 relative to the rotated image */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HeaderPreset {
  id: HeaderPresetId;
  label: string;
  columns: [string, string, string, string, string, string];
}

export const HEADER_PRESETS: HeaderPreset[] = [
  {
    id: 'english',
    label: 'English Header',
    columns: ['No.', 'Item Code', 'Description', 'Qty / Unit', 'Unit Price', 'Total'],
  },
  {
    id: 'arabic',
    label: 'Arabic Header',
    columns: ['م', 'رقم الصنف', 'البيان', 'الكمية / الوحدة', 'السعر', 'الإجمالي'],
  },
  {
    id: 'bilingual',
    label: 'Bilingual Header',
    columns: ['No. / م', 'Item Code / رقم الصنف', 'Description / البيان', 'Qty / الكمية', 'Price / السعر', 'Total / الإجمالي'],
  },
];

export interface OcrLanguageOption {
  code: string;
  label: string;
  shortLabel: string;
}

export const OCR_LANGUAGES: OcrLanguageOption[] = [
  { code: 'ara+eng', label: 'Arabic + English', shortLabel: 'AR+EN' },
  { code: 'ara', label: 'Arabic Only', shortLabel: 'AR' },
  { code: 'eng', label: 'English', shortLabel: 'EN' },
  { code: 'spa', label: 'Spanish', shortLabel: 'ES' },
  { code: 'fra', label: 'French', shortLabel: 'FR' },
  { code: 'deu', label: 'German', shortLabel: 'DE' },
  { code: 'por', label: 'Portuguese', shortLabel: 'PT' },
  { code: 'ita', label: 'Italian', shortLabel: 'IT' },
  { code: 'nld', label: 'Dutch', shortLabel: 'NL' },
  { code: 'pol', label: 'Polish', shortLabel: 'PL' },
  { code: 'rus', label: 'Russian', shortLabel: 'RU' },
  { code: 'hin', label: 'Hindi', shortLabel: 'HI' },
  { code: 'ben+eng', label: 'Bengali + English', shortLabel: 'BN+EN' },
  { code: 'ben', label: 'Bengali', shortLabel: 'BN' },
  { code: 'chi_sim', label: 'Chinese (Simplified)', shortLabel: 'ZH' },
  { code: 'jpn', label: 'Japanese', shortLabel: 'JA' },
  { code: 'kor', label: 'Korean', shortLabel: 'KO' },
];

export interface BBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWord {
  text: string;
  confidence: number;
  bbox: BBox;
}

export interface DetectedGrid {
  verticalLines: number[];
  horizontalLines: number[];
  columnBounds: number[];
  rowBounds: number[];
  usedBorders: boolean;
}

export interface CellMeta {
  confidence: number | null;
  bbox: BBox | null;
}

export interface TableData {
  rows: string[][];
  meta: CellMeta[][];
  words: OcrWord[];
  grid: DetectedGrid;
  avgConfidence: number;
  processedWidth: number;
  processedHeight: number;
  columnTypes?: ColumnSemanticType[];
  skippedRowsCount?: number;
}

export interface ExportOptions {
  firstRowAsHeader: boolean;
  parseNumbers: boolean;
  includeUtf8Bom: boolean;
  preserveLeadingZeros: boolean;
}

export interface ConversionJob {
  id: string;
  file: File;
  fileName: string;
  fileSize: number;
  originalUrl: string;
  processedUrl: string | null;
  rotation: number;
  cropRect: CropRect | null;
  status: JobStatus;
  progress: number;
  statusText: string;
  error: string | null;
  language: string;
  tableMode: TableMode;
  preprocess: PreprocessPreset;
  table: TableData | null;
  history: string[][][];
  historyIndex: number;
  durationMs: number | null;
}

export interface ActiveCellCoord {
  row: number;
  col: number;
}
