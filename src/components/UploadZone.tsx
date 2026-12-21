import { useState, type DragEvent } from 'react';
import { FileSpreadsheet, ImageUp, Loader2 } from 'lucide-react';
import {
  HEADER_PRESETS,
  OCR_LANGUAGES,
  type HeaderPresetId,
  type PreprocessPreset,
  type TableMode,
} from '../types/converter';

export type ExtractionEngine = 'ai' | 'ocr';

interface UploadZoneProps {
  compact?: boolean;
  engine: ExtractionEngine;
  language: string;
  tableMode: TableMode;
  preprocess: PreprocessPreset;
  headerPresetId: HeaderPresetId;
  onEngineChange: (engine: ExtractionEngine) => void;
  onLanguageChange: (lang: string) => void;
  onTableModeChange: (mode: TableMode) => void;
  onPreprocessChange: (preset: PreprocessPreset) => void;
  onHeaderPresetChange: (presetId: HeaderPresetId) => void;
  onFilesSelected: (files: File[]) => void;
  onOpenFilePicker: () => void;
  onLoadSample: (type: 'arabic-list' | 'invoice' | 'report') => void;
  isGeneratingSample: boolean;
}

export function UploadZone({
  compact = false,
  engine,
  language,
  tableMode,
  preprocess,
  headerPresetId,
  onEngineChange,
  onLanguageChange,
  onTableModeChange,
  onPreprocessChange,
  onHeaderPresetChange,
  onFilesSelected,
  onOpenFilePicker,
  onLoadSample,
  isGeneratingSample,
}: UploadZoneProps) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const dropped = Array.from(e.dataTransfer.files).filter((f) =>
      f.type.startsWith('image/')
    );
    if (dropped.length > 0) {
      onFilesSelected(dropped);
    }
  };

  const activePreset =
    HEADER_PRESETS.find((p) => p.id === headerPresetId) ?? HEADER_PRESETS[0];

  if (compact) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#DCE2DE]">
        <div className="flex flex-wrap items-center gap-3.5 text-sm">
          <label className="flex items-center gap-2 text-[#4C5B53]">
            <span className="font-medium whitespace-nowrap">Engine</span>
            <select
              value={engine}
              onChange={(e) => onEngineChange(e.target.value as ExtractionEngine)}
              className="h-9 px-2.5 bg-white border border-[#CFD7D2] rounded-lg text-sm font-medium text-[#0F1A14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43]"
            >
              <option value="ai">Free AI Vision (Best)</option>
              <option value="ocr">Offline Browser OCR</option>
            </select>
          </label>

          <label className="flex items-center gap-2 text-[#4C5B53]">
            <span className="font-medium whitespace-nowrap">Language</span>
            <select
              value={language}
              onChange={(e) => onLanguageChange(e.target.value)}
              className="h-9 px-2.5 bg-white border border-[#CFD7D2] rounded-lg text-sm font-medium text-[#0F1A14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43]"
            >
              {OCR_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 text-[#4C5B53]">
            <span className="font-medium whitespace-nowrap">Layout</span>
            <select
              value={tableMode}
              onChange={(e) => onTableModeChange(e.target.value as TableMode)}
              className="h-9 px-2.5 bg-white border border-[#CFD7D2] rounded-lg text-sm font-medium text-[#0F1A14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43]"
            >
              <option value="invoice-6col">Invoice 6-Col (Header)</option>
              <option value="auto">Auto Detect</option>
              <option value="bordered">Bordered Grid</option>
              <option value="columns">Column Spaces</option>
              <option value="lines">Single Column</option>
            </select>
          </label>

          {tableMode === 'invoice-6col' && (
            <label className="flex items-center gap-2 text-[#4C5B53]">
              <span className="font-medium whitespace-nowrap">Header</span>
              <select
                value={headerPresetId}
                onChange={(e) => onHeaderPresetChange(e.target.value as HeaderPresetId)}
                className="h-9 px-2.5 bg-white border border-[#CFD7D2] rounded-lg text-sm font-medium text-[#0F1A14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43]"
              >
                {HEADER_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          {engine === 'ocr' && (
            <label className="flex items-center gap-2 text-[#4C5B53]">
              <span className="font-medium whitespace-nowrap">Cleanup</span>
              <select
                value={preprocess}
                onChange={(e) => onPreprocessChange(e.target.value as PreprocessPreset)}
                className="h-9 px-2.5 bg-white border border-[#CFD7D2] rounded-lg text-sm font-medium text-[#0F1A14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43]"
              >
                <option value="auto">Auto Clean</option>
                <option value="high-contrast">High Contrast</option>
                <option value="light-scan">Shadow Removal</option>
                <option value="original">Original Image</option>
              </select>
            </label>
          )}
        </div>

        <p className="text-xs text-[#4C5B53] whitespace-nowrap">
          Drop another image anywhere or press Ctrl+V to paste
        </p>
      </div>
    );
  }

  return (
    <section id="converter" className="pt-12 pb-16 sm:pt-16 sm:pb-20 px-4 sm:px-8">
      <div className="max-w-4xl mx-auto">
        <div className="text-center mb-9">
          <h1 className="text-[clamp(2rem,4vw,3.15rem)] font-bold tracking-[-0.025em] leading-[1.1] text-[#0F1A14] text-balance max-w-3xl mx-auto">
            Convert images to editable Excel spreadsheets
          </h1>
          <p className="mt-4 text-base sm:text-lg text-[#4C5B53] max-w-2xl mx-auto leading-relaxed">
            Extract Arabic and English invoices, receipts, and tables into clean XLSX files with
            headers and preserved leading-zero SKU codes. Powered by a free-tier vision API plus
            offline browser OCR.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs font-medium text-[#4C5B53]">
            <span>JPG, PNG, WEBP, BMP</span>
            <span aria-hidden="true">·</span>
            <span>Arabic & English accurate extraction</span>
            <span aria-hidden="true">·</span>
            <span>XLSX, CSV, TSV, JSON</span>
          </div>
        </div>

        <div
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`bg-white rounded-2xl border transition-all duration-150 ${
            isDragging
              ? 'border-[#116B43] ring-4 ring-[#116B43]/10'
              : 'border-[#DCE2DE] shadow-[0_1px_3px_rgba(15,26,20,0.04)]'
          }`}
        >
          <div
            role="button"
            tabIndex={0}
            onClick={onOpenFilePicker}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpenFilePicker();
              }
            }}
            className={`m-3 sm:m-4 rounded-xl border-2 border-dashed px-6 py-12 sm:py-14 flex flex-col items-center justify-center text-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43] ${
              isDragging
                ? 'border-[#116B43] bg-[#EAF4EF]'
                : 'border-[#C8D2CC] bg-[#FAFBF9] hover:border-[#116B43]/60 hover:bg-[#F3F8F5]'
            }`}
          >
            <div className="w-12 h-12 rounded-xl bg-[#EAF4EF] text-[#116B43] flex items-center justify-center mb-4">
              <ImageUp className="w-6 h-6" aria-hidden="true" />
            </div>

            <p className="text-lg font-semibold text-[#0F1A14]">
              {isDragging ? 'Release to add images' : 'Drop table images here, or click to browse'}
            </p>
            <p className="mt-1.5 text-sm text-[#4C5B53]">
              Upload one or multiple images to merge into a workbook · Or paste a screenshot with Ctrl+V
            </p>

            <span className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold text-white bg-[#116B43] hover:bg-[#0D5636] transition-colors whitespace-nowrap">
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              Choose Images
            </span>
          </div>

          <div className="px-5 sm:px-7 py-4 border-t border-[#E6ECE8] space-y-3">
            <div className="flex flex-wrap items-center gap-3.5 text-sm">
              <label className="flex items-center gap-2 text-[#4C5B53]">
                <span className="font-medium whitespace-nowrap">Engine</span>
                <select
                  value={engine}
                  onChange={(e) => onEngineChange(e.target.value as ExtractionEngine)}
                  className="h-9 px-2.5 bg-[#F6F8F7] border border-[#CFD7D2] rounded-lg text-sm font-medium text-[#0F1A14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43]"
                >
                  <option value="ai">Free AI Vision (Best)</option>
                  <option value="ocr">Offline Browser OCR</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-[#4C5B53]">
                <span className="font-medium whitespace-nowrap">Language</span>
                <select
                  value={language}
                  onChange={(e) => onLanguageChange(e.target.value)}
                  className="h-9 px-2.5 bg-[#F6F8F7] border border-[#CFD7D2] rounded-lg text-sm font-medium text-[#0F1A14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43]"
                >
                  {OCR_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-2 text-[#4C5B53]">
                <span className="font-medium whitespace-nowrap">Layout</span>
                <select
                  value={tableMode}
                  onChange={(e) => onTableModeChange(e.target.value as TableMode)}
                  className="h-9 px-2.5 bg-[#F6F8F7] border border-[#CFD7D2] rounded-lg text-sm font-medium text-[#0F1A14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43]"
                >
                  <option value="invoice-6col">Invoice 6-Col (Header)</option>
                  <option value="auto">Auto Detect</option>
                  <option value="bordered">Bordered Grid</option>
                  <option value="columns">Column Spaces</option>
                  <option value="lines">Single Column</option>
                </select>
              </label>

              {tableMode === 'invoice-6col' && (
                <label className="flex items-center gap-2 text-[#4C5B53]">
                  <span className="font-medium whitespace-nowrap">Header</span>
                  <select
                    value={headerPresetId}
                    onChange={(e) => onHeaderPresetChange(e.target.value as HeaderPresetId)}
                    className="h-9 px-2.5 bg-[#F6F8F7] border border-[#CFD7D2] rounded-lg text-sm font-medium text-[#0F1A14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43]"
                  >
                    {HEADER_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {engine === 'ocr' && (
                <label className="flex items-center gap-2 text-[#4C5B53]">
                  <span className="font-medium whitespace-nowrap">Cleanup</span>
                  <select
                    value={preprocess}
                    onChange={(e) => onPreprocessChange(e.target.value as PreprocessPreset)}
                    className="h-9 px-2.5 bg-[#F6F8F7] border border-[#CFD7D2] rounded-lg text-sm font-medium text-[#0F1A14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43]"
                  >
                    <option value="auto">Auto Clean</option>
                    <option value="high-contrast">High Contrast</option>
                    <option value="light-scan">Shadow Removal</option>
                    <option value="original">Original Image</option>
                  </select>
                </label>
              )}
            </div>

            <div className="pt-3 border-t border-[#EFF3F0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-[#4C5B53]">
              <div className="truncate">
                {tableMode === 'invoice-6col' ? (
                  <span>
                    <span className="font-medium text-[#0F1A14]">Output columns:</span>{' '}
                    {activePreset.columns.join(' | ')}
                  </span>
                ) : (
                  <span>Extracts table rows and headers automatically from any image.</span>
                )}
              </div>

              <div className="flex items-center gap-1.5 whitespace-nowrap shrink-0">
                <span className="font-medium">Try sample:</span>
                <button
                  type="button"
                  disabled={isGeneratingSample}
                  onClick={() => onLoadSample('arabic-list')}
                  className="px-2 py-1 rounded-md font-semibold text-[#116B43] hover:bg-[#EAF4EF] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isGeneratingSample ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin inline" />
                  ) : (
                    'Arabic Item List'
                  )}
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  disabled={isGeneratingSample}
                  onClick={() => onLoadSample('invoice')}
                  className="px-2 py-1 rounded-md font-medium text-[#116B43] hover:bg-[#EAF4EF] transition-colors cursor-pointer disabled:opacity-50"
                >
                  Sales Invoice
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  disabled={isGeneratingSample}
                  onClick={() => onLoadSample('report')}
                  className="px-2 py-1 rounded-md font-medium text-[#116B43] hover:bg-[#EAF4EF] transition-colors cursor-pointer disabled:opacity-50"
                >
                  Report
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
