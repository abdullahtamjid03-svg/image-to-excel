import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Columns2,
  Copy,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Table2,
} from 'lucide-react';
import { BatchQueue } from './components/BatchQueue';
import { Header } from './components/Header';
import { ImageInspector } from './components/ImageInspector';
import { InfoSections } from './components/InfoSections';
import { SpreadsheetEditor } from './components/SpreadsheetEditor';
import { UploadZone, type ExtractionEngine } from './components/UploadZone';
import {
  HEADER_PRESETS,
  type ActiveCellCoord,
  type CellMeta,
  type ConversionJob,
  type CropRect,
  type ExportFormat,
  type ExportOptions,
  type HeaderPresetId,
  type PreprocessPreset,
  type TableMode,
} from './types/converter';
import { runAiTableExtraction } from './utils/aiExtractor';
import {
  copyRowsForExcel,
  exportBatchWorkbook,
  exportSingleTable,
} from './utils/exportExcel';
import { runImageToTable, terminateOcrWorker } from './utils/ocrEngine';
import {
  generateSampleInvoiceFile,
  generateSampleReportFile,
  loadArabicTemplateSampleFile,
} from './utils/sampleImages';
import { normalizeToSixColumnInvoice } from './utils/tableExtractor';

type WorkspaceView = 'split' | 'image' | 'sheet';

const ACCEPTED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/bmp', 'image/tiff'];

function cloneRows(rows: string[][]): string[][] {
  return rows.map((r) => [...r]);
}

function makeJobId(): string {
  return `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function getHeaderColumns(
  presetId: HeaderPresetId
): [string, string, string, string, string, string] {
  const found = HEADER_PRESETS.find((p) => p.id === presetId) ?? HEADER_PRESETS[0];
  return [...found.columns] as [string, string, string, string, string, string];
}

export default function App() {
  const [jobs, setJobs] = useState<ConversionJob[]>([]);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [activeCell, setActiveCell] = useState<ActiveCellCoord | null>(null);
  const [viewMode, setViewMode] = useState<WorkspaceView>('split');
  const [cropMode, setCropMode] = useState(false);
  const [isRunningBatch, setIsRunningBatch] = useState(false);
  const [isGeneratingSample, setIsGeneratingSample] = useState(false);
  const [copiedRecently, setCopiedRecently] = useState(false);
  const [isPageDragging, setIsPageDragging] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);

  // Default to high-accuracy Free AI Vision (server-side Gemini free-tier model) + 6-col Arabic/English header format
  const [engine, setEngine] = useState<ExtractionEngine>('ai');
  const [language, setLanguage] = useState<string>('ara+eng');
  const [tableMode, setTableMode] = useState<TableMode>('invoice-6col');
  const [preprocess, setPreprocess] = useState<PreprocessPreset>('auto');
  const [headerPresetId, setHeaderPresetId] = useState<HeaderPresetId>(() => {
    try {
      const saved = localStorage.getItem('sheetsnap_header_preset');
      if (saved === 'english' || saved === 'arabic' || saved === 'bilingual') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'english';
  });

  const [exportOptions, setExportOptions] = useState<ExportOptions>({
    firstRowAsHeader: true,
    parseNumbers: true,
    includeUtf8Bom: true,
    preserveLeadingZeros: true,
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const jobsRef = useRef<ConversionJob[]>(jobs);
  const processingLockRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);

  const handleHeaderPresetChange = useCallback((nextId: HeaderPresetId) => {
    setHeaderPresetId(nextId);
    try {
      localStorage.setItem('sheetsnap_header_preset', nextId);
    } catch {
      // ignore storage errors
    }
  }, []);

  const showToast = useCallback((text: string, tone: 'info' | 'error' = 'info') => {
    setToast({ text, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  useEffect(() => {
    return () => {
      jobsRef.current.forEach((j) => URL.revokeObjectURL(j.originalUrl));
      void terminateOcrWorker();
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const activeJob = useMemo(
    () => jobs.find((j) => j.id === activeJobId) ?? jobs[0] ?? null,
    [jobs, activeJobId]
  );

  const handleSelectJob = (id: string) => {
    setActiveJobId(id);
    setActiveCell(null);
    setCropMode(false);
    const target = jobs.find((j) => j.id === id);
    if (target) {
      setLanguage(target.language);
      setTableMode(target.tableMode);
      setPreprocess(target.preprocess);
    }
  };

  const processJobById = useCallback(
    async (
      jobId: string,
      override?: {
        engine?: ExtractionEngine;
        language?: string;
        tableMode?: TableMode;
        preprocess?: PreprocessPreset;
        rotation?: number;
        cropRect?: CropRect | null;
        headerPresetId?: HeaderPresetId;
      }
    ) => {
      const target = jobsRef.current.find((j) => j.id === jobId);
      if (!target) return;

      const useEngine = override?.engine ?? engine;
      const useLang = override?.language ?? target.language;
      const useMode = override?.tableMode ?? target.tableMode;
      const usePre = override?.preprocess ?? target.preprocess;
      const useRot = override?.rotation ?? target.rotation;
      const useCrop = override?.cropRect !== undefined ? override.cropRect : target.cropRect;
      const useHeaders = getHeaderColumns(override?.headerPresetId ?? headerPresetId);

      setJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? {
                ...j,
                language: useLang,
                tableMode: useMode,
                preprocess: usePre,
                rotation: useRot,
                cropRect: useCrop,
                status: 'processing',
                progress: 6,
                statusText:
                  useEngine === 'ai'
                    ? 'Preparing image for Free AI extraction…'
                    : 'Starting offline browser OCR…',
                error: null,
              }
            : j
        )
      );

      try {
        const result =
          useEngine === 'ai'
            ? await runAiTableExtraction({
                imageUrl: target.originalUrl,
                language: useLang,
                tableMode: useMode,
                rotation: useRot,
                cropRect: useCrop,
                headerColumns: useHeaders,
                onProgress: (upd) => {
                  setJobs((prev) =>
                    prev.map((j) =>
                      j.id === jobId
                        ? { ...j, progress: upd.progress, statusText: upd.statusText }
                        : j
                    )
                  );
                },
              })
            : await runImageToTable({
                imageUrl: target.originalUrl,
                language: useLang,
                tableMode: useMode,
                preprocess: usePre,
                rotation: useRot,
                cropRect: useCrop,
                headerColumns: useHeaders,
                onProgress: (upd) => {
                  setJobs((prev) =>
                    prev.map((j) =>
                      j.id === jobId
                        ? { ...j, progress: upd.progress, statusText: upd.statusText }
                        : j
                    )
                  );
                },
              });

        setJobs((prev) =>
          prev.map((j) =>
            j.id === jobId
              ? {
                  ...j,
                  status: 'done',
                  progress: 100,
                  statusText: 'Ready',
                  processedUrl: result.processedUrl,
                  table: result.table,
                  history: [cloneRows(result.table.rows)],
                  historyIndex: 0,
                  durationMs: result.durationMs,
                  error: null,
                }
              : j
          )
        );
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to extract table from this image. Try again or switch engines.';
        setJobs((prev) =>
          prev.map((j) =>
            j.id === jobId
              ? { ...j, status: 'error', progress: 0, statusText: 'Error', error: message }
              : j
          )
        );
        showToast(message, 'error');
      }
    },
    [engine, headerPresetId, showToast]
  );

  const drainQueue = useCallback(
    async (idsToRun?: string[]) => {
      if (processingLockRef.current) return;
      processingLockRef.current = true;
      setIsRunningBatch(true);

      try {
        const queueIds =
          idsToRun ??
          jobsRef.current
            .filter((j) => j.status === 'queued' || j.status === 'error')
            .map((j) => j.id);

        for (const id of queueIds) {
          if (!jobsRef.current.some((j) => j.id === id)) continue;
          await processJobById(id);
        }
      } finally {
        processingLockRef.current = false;
        setIsRunningBatch(false);
      }
    },
    [processJobById]
  );

  const addFiles = useCallback(
    (
      incoming: File[],
      overrideOpts?: { language?: string; tableMode?: TableMode; preprocess?: PreprocessPreset }
    ) => {
      const valid = incoming.filter(
        (f) => f.type.startsWith('image/') || ACCEPTED_MIME.includes(f.type)
      );
      if (valid.length === 0) {
        showToast('Please select JPG, PNG, WEBP, or BMP image files.', 'error');
        return;
      }

      const useLang = overrideOpts?.language ?? language;
      const useMode = overrideOpts?.tableMode ?? tableMode;
      const usePre = overrideOpts?.preprocess ?? preprocess;

      const newJobs: ConversionJob[] = valid.map((file) => ({
        id: makeJobId(),
        file,
        fileName: file.name || `screenshot-${Date.now()}.png`,
        fileSize: file.size,
        originalUrl: URL.createObjectURL(file),
        processedUrl: null,
        rotation: 0,
        cropRect: null,
        status: 'queued',
        progress: 0,
        statusText: 'Queued',
        error: null,
        language: useLang,
        tableMode: useMode,
        preprocess: usePre,
        table: null,
        history: [],
        historyIndex: -1,
        durationMs: null,
      }));

      setJobs((prev) => [...prev, ...newJobs]);
      setActiveJobId(newJobs[0].id);
      setActiveCell(null);
      setCropMode(false);

      setTimeout(() => {
        void drainQueue(newJobs.map((j) => j.id));
        const section = document.getElementById('workspace');
        if (section) {
          section.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 60);
    },
    [drainQueue, language, preprocess, showToast, tableMode]
  );

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;

      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            const ext = blob.type.split('/')[1] || 'png';
            const named = new File(
              [blob],
              `pasted-table-${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.${ext}`,
              { type: blob.type }
            );
            pastedFiles.push(named);
          }
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        addFiles(pastedFiles);
        showToast(
          `Added ${pastedFiles.length} pasted ${pastedFiles.length === 1 ? 'image' : 'images'}.`
        );
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [addFiles, showToast]);

  const handleGlobalDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (jobs.length === 0) return;
    e.preventDefault();
    setIsPageDragging(false);
    const dropped = Array.from(e.dataTransfer.files).filter((f) =>
      f.type.startsWith('image/')
    );
    if (dropped.length > 0) addFiles(dropped);
  };

  const handleLoadSample = async (type: 'arabic-list' | 'invoice' | 'report') => {
    setIsGeneratingSample(true);
    try {
      if (type === 'arabic-list') {
        const file = await loadArabicTemplateSampleFile();
        setLanguage('ara+eng');
        setTableMode('invoice-6col');
        setPreprocess('auto');
        addFiles([file], {
          language: 'ara+eng',
          tableMode: 'invoice-6col',
          preprocess: 'auto',
        });
      } else if (type === 'invoice') {
        const file = await generateSampleInvoiceFile();
        setLanguage('eng');
        setTableMode('auto');
        addFiles([file], { language: 'eng', tableMode: 'auto' });
      } else {
        const file = await generateSampleReportFile();
        setLanguage('eng');
        setTableMode('auto');
        addFiles([file], { language: 'eng', tableMode: 'auto' });
      }
    } catch {
      showToast('Could not load sample image.', 'error');
    } finally {
      setIsGeneratingSample(false);
    }
  };

  const handleRemoveJob = (id: string) => {
    setJobs((prev) => {
      const target = prev.find((j) => j.id === id);
      if (target) URL.revokeObjectURL(target.originalUrl);
      const next = prev.filter((j) => j.id !== id);
      if (activeJobId === id) {
        setActiveJobId(next[0]?.id ?? null);
        setActiveCell(null);
        setCropMode(false);
      }
      return next;
    });
  };

  const handleClearAll = () => {
    jobs.forEach((j) => URL.revokeObjectURL(j.originalUrl));
    setJobs([]);
    setActiveJobId(null);
    setActiveCell(null);
    setCropMode(false);
  };

  const commitActiveRows = useCallback(
    (
      updater: (
        rows: string[][],
        meta: CellMeta[][]
      ) => {
        rows: string[][];
        meta: CellMeta[][];
        columnTypes?: ConversionJob['table'] extends infer T
          ? T extends { columnTypes?: infer C }
            ? C
            : undefined
          : undefined;
      }
    ) => {
      if (!activeJob) return;
      setJobs((prev) =>
        prev.map((j) => {
          if (j.id !== activeJob.id || !j.table) return j;
          const result = updater(
            cloneRows(j.table.rows),
            j.table.meta.map((r) => [...r])
          );
          const nextHistory = [
            ...j.history.slice(0, j.historyIndex + 1),
            cloneRows(result.rows),
          ].slice(-30);
          return {
            ...j,
            table: {
              ...j.table,
              rows: result.rows,
              meta: result.meta,
              columnTypes:
                result.columnTypes !== undefined
                  ? result.columnTypes
                  : j.table.columnTypes,
            },
            history: nextHistory,
            historyIndex: nextHistory.length - 1,
          };
        })
      );
    },
    [activeJob]
  );

  const handleCellChange = (row: number, col: number, value: string) => {
    commitActiveRows((rows, meta) => {
      while (rows.length <= row) {
        rows.push(Array(rows[0]?.length || 1).fill(''));
        meta.push(Array(rows[0]?.length || 1).fill({ confidence: null, bbox: null }));
      }
      while (rows[row].length <= col) {
        rows[row].push('');
        meta[row].push({ confidence: null, bbox: null });
      }
      rows[row][col] = value;
      meta[row][col] = { ...meta[row][col], confidence: null };
      return { rows, meta };
    });
  };

  const handleAddRow = (afterIndex?: number) => {
    commitActiveRows((rows, meta) => {
      const colLen = Math.max(1, rows.reduce((m, r) => Math.max(m, r.length), 0));
      const idx = afterIndex !== undefined ? afterIndex + 1 : rows.length;
      rows.splice(idx, 0, Array(colLen).fill(''));
      meta.splice(idx, 0, Array(colLen).fill({ confidence: null, bbox: null }));
      return { rows, meta };
    });
  };

  const handleDeleteRow = (rowIndex: number) => {
    commitActiveRows((rows, meta) => {
      if (rows.length <= 1) return { rows, meta };
      rows.splice(rowIndex, 1);
      meta.splice(rowIndex, 1);
      return { rows, meta };
    });
    setActiveCell((prev) =>
      prev
        ? {
            row: Math.max(0, Math.min(prev.row, (activeJob?.table?.rows.length ?? 2) - 2)),
            col: prev.col,
          }
        : null
    );
  };

  const handleAddCol = (afterIndex?: number) => {
    commitActiveRows((rows, meta) => {
      const colLen = Math.max(1, rows.reduce((m, r) => Math.max(m, r.length), 0));
      const idx = afterIndex !== undefined ? afterIndex + 1 : colLen;
      rows.forEach((r) => {
        while (r.length < colLen) r.push('');
        r.splice(idx, 0, '');
      });
      meta.forEach((m) => {
        while (m.length < colLen) m.push({ confidence: null, bbox: null });
        m.splice(idx, 0, { confidence: null, bbox: null });
      });
      return { rows, meta };
    });
  };

  const handleDeleteCol = (colIndex: number) => {
    commitActiveRows((rows, meta) => {
      const colLen = rows[0]?.length ?? 1;
      if (colLen <= 1) return { rows, meta };
      rows.forEach((r) => r.splice(colIndex, 1));
      meta.forEach((m) => m.splice(colIndex, 1));
      return { rows, meta };
    });
    setActiveCell(null);
  };

  const handleTrimAll = () => {
    commitActiveRows((rows, meta) => ({
      rows: rows.map((r) => r.map((c) => c.replace(/\s+/g, ' ').trim())),
      meta,
    }));
    showToast('Trimmed extra spaces from all cells.');
  };

  const handleRemoveEmptyRows = () => {
    commitActiveRows((rows, meta) => {
      const keepIdx = rows
        .map((r, i) => (r.some((c) => c.trim().length > 0) ? i : -1))
        .filter((i) => i >= 0);
      if (keepIdx.length === 0) return { rows, meta };
      return {
        rows: keepIdx.map((i) => rows[i]),
        meta: keepIdx.map((i) => meta[i]),
      };
    });
    showToast('Removed empty rows.');
  };

  const handlePromoteRowToHeader = () => {
    if (!activeCell || activeCell.row <= 0) return;
    const idx = activeCell.row;
    commitActiveRows((rows, meta) => {
      if (idx >= rows.length) return { rows, meta };
      const [headerRow] = rows.splice(idx, 1);
      const [headerMeta] = meta.splice(idx, 1);
      rows.unshift(headerRow);
      meta.unshift(headerMeta);
      return { rows, meta };
    });
    setActiveCell({ row: 0, col: activeCell.col });
    showToast('Moved selected row to Row 1 header.');
  };

  const handleApplySixColFormat = (presetId: HeaderPresetId) => {
    handleHeaderPresetChange(presetId);
    if (!activeJob?.table) return;
    const headers = getHeaderColumns(presetId);
    commitActiveRows((rows, meta) => normalizeToSixColumnInvoice(rows, meta, headers));
    setExportOptions((prev) => ({
      ...prev,
      firstRowAsHeader: true,
      preserveLeadingZeros: true,
    }));
    const label = HEADER_PRESETS.find((p) => p.id === presetId)?.label ?? 'Header';
    showToast(`Formatted to 6 columns with ${label}.`);
  };

  const handleUndo = () => {
    if (!activeJob || activeJob.historyIndex <= 0) return;
    setJobs((prev) =>
      prev.map((j) => {
        if (j.id !== activeJob.id || !j.table || j.historyIndex <= 0) return j;
        const nextIdx = j.historyIndex - 1;
        return {
          ...j,
          historyIndex: nextIdx,
          table: { ...j.table, rows: cloneRows(j.history[nextIdx]) },
        };
      })
    );
  };

  const handleRedo = () => {
    if (!activeJob || activeJob.historyIndex >= activeJob.history.length - 1) return;
    setJobs((prev) =>
      prev.map((j) => {
        if (j.id !== activeJob.id || !j.table || j.historyIndex >= j.history.length - 1) {
          return j;
        }
        const nextIdx = j.historyIndex + 1;
        return {
          ...j,
          historyIndex: nextIdx,
          table: { ...j.table, rows: cloneRows(j.history[nextIdx]) },
        };
      })
    );
  };

  const handleExportSingle = (format: ExportFormat) => {
    if (!activeJob?.table) return;
    exportSingleTable(
      activeJob.table.rows,
      activeJob.fileName,
      format,
      exportOptions,
      activeJob.table.columnTypes
    );
    showToast(`Downloaded ${format.toUpperCase()} file.`);
  };

  const handleDownloadAll = () => {
    const count = exportBatchWorkbook(jobs, exportOptions);
    if (count > 0) {
      showToast(`Downloaded Excel workbook with ${count} sheets.`);
    }
  };

  const handleCopyForExcel = async () => {
    if (!activeJob?.table) return;
    try {
      await copyRowsForExcel(activeJob.table.rows);
      setCopiedRecently(true);
      showToast('Copied table — paste straight into Excel or Google Sheets.');
      setTimeout(() => setCopiedRecently(false), 1800);
    } catch {
      showToast('Clipboard access was blocked by your browser.', 'error');
    }
  };

  const handleRerunActive = (overrideEngine?: ExtractionEngine) => {
    if (!activeJob || activeJob.status === 'processing') return;
    void processJobById(activeJob.id, {
      engine: overrideEngine ?? engine,
      language,
      tableMode,
      preprocess,
      headerPresetId,
    });
  };

  const handleSwitchToAiAndRerun = () => {
    setEngine('ai');
    handleRerunActive('ai');
  };

  const handleRotateActive = (delta: number) => {
    if (!activeJob || activeJob.status === 'processing') return;
    const nextRot = (((activeJob.rotation + delta) % 360) + 360) % 360;
    void processJobById(activeJob.id, { rotation: nextRot, cropRect: null });
  };

  const handleApplyCrop = (rect: CropRect | null) => {
    if (!activeJob || activeJob.status === 'processing') return;
    void processJobById(activeJob.id, { cropRect: rect });
  };

  const openFilePicker = () => {
    fileInputRef.current?.click();
  };

  return (
    <div
      className="min-h-screen flex flex-col bg-[#F6F8F7] text-[#0F1A14]"
      onDragOver={(e) => {
        if (jobs.length > 0 && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsPageDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsPageDragging(false);
      }}
      onDrop={handleGlobalDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          if (files.length > 0) addFiles(files);
          e.target.value = '';
        }}
      />

      <Header onUploadClick={openFilePicker} />

      <main className="flex-1">
        {jobs.length === 0 ? (
          <UploadZone
            engine={engine}
            language={language}
            tableMode={tableMode}
            preprocess={preprocess}
            headerPresetId={headerPresetId}
            onEngineChange={setEngine}
            onLanguageChange={setLanguage}
            onTableModeChange={setTableMode}
            onPreprocessChange={setPreprocess}
            onHeaderPresetChange={handleHeaderPresetChange}
            onFilesSelected={addFiles}
            onOpenFilePicker={openFilePicker}
            onLoadSample={handleLoadSample}
            isGeneratingSample={isGeneratingSample}
          />
        ) : (
          <section
            id="workspace"
            className="max-w-[1440px] mx-auto px-4 sm:px-8 pt-6 pb-16 space-y-4"
          >
            <UploadZone
              compact
              engine={engine}
              language={language}
              tableMode={tableMode}
              preprocess={preprocess}
              headerPresetId={headerPresetId}
              onEngineChange={setEngine}
              onLanguageChange={setLanguage}
              onTableModeChange={setTableMode}
              onPreprocessChange={setPreprocess}
              onHeaderPresetChange={handleHeaderPresetChange}
              onFilesSelected={addFiles}
              onOpenFilePicker={openFilePicker}
              onLoadSample={handleLoadSample}
              isGeneratingSample={isGeneratingSample}
            />

            <BatchQueue
              jobs={jobs}
              activeJobId={activeJob?.id ?? null}
              isRunningBatch={isRunningBatch}
              onSelectJob={handleSelectJob}
              onRemoveJob={handleRemoveJob}
              onAddMore={openFilePicker}
              onConvertAll={() => void drainQueue()}
              onDownloadAll={handleDownloadAll}
              onClearAll={handleClearAll}
            />

            {activeJob && (
              <div className="bg-white border border-[#DCE2DE] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 min-w-0">
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-[#0F1A14] truncate max-w-[260px] sm:max-w-[340px]">
                      {activeJob.fileName}
                    </h2>
                    <p className="text-xs text-[#4C5B53] tabular-nums">
                      {activeJob.status === 'processing' && activeJob.statusText}
                      {activeJob.status === 'done' &&
                        activeJob.table &&
                        `Converted in ${((activeJob.durationMs ?? 0) / 1000).toFixed(1)}s · ${Math.max(0, activeJob.table.rows.length - 1)} data rows`}
                      {activeJob.status === 'queued' && 'Waiting in queue'}
                      {activeJob.status === 'error' && (activeJob.error ?? 'Conversion failed')}
                    </p>
                  </div>

                  <div className="flex items-center gap-0.5 p-0.5 bg-[#EFF3F0] rounded-lg">
                    <button
                      type="button"
                      onClick={() => setViewMode('split')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        viewMode === 'split'
                          ? 'bg-white text-[#0F1A14] shadow-sm'
                          : 'text-[#4C5B53] hover:text-[#0F1A14]'
                      }`}
                    >
                      <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Split
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('image')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        viewMode === 'image'
                          ? 'bg-white text-[#0F1A14] shadow-sm'
                          : 'text-[#4C5B53] hover:text-[#0F1A14]'
                      }`}
                    >
                      <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      Image
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('sheet')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        viewMode === 'sheet'
                          ? 'bg-white text-[#0F1A14] shadow-sm'
                          : 'text-[#4C5B53] hover:text-[#0F1A14]'
                      }`}
                    >
                      <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Sheet
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={activeJob.status === 'processing'}
                    onClick={() => handleRerunActive()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F1A14] bg-[#F6F8F7] hover:bg-[#E7ECE9] border border-[#DCE2DE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    title="Re-extract with current Engine, Language, Layout, and Header options"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${activeJob.status === 'processing' ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Re-extract
                  </button>

                  {activeJob.status === 'done' && activeJob.table && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleCopyForExcel()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F1A14] bg-[#F6F8F7] hover:bg-[#E7ECE9] border border-[#DCE2DE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedRecently ? (
                          <Check className="w-3.5 h-3.5 text-[#116B43]" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {copiedRecently ? 'Copied' : 'Copy'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExportSingle('csv')}
                        className="px-2.5 py-1.5 text-xs font-medium text-[#0F1A14] bg-white hover:bg-[#EFF3F0] border border-[#DCE2DE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportSingle('tsv')}
                        className="px-2.5 py-1.5 text-xs font-medium text-[#0F1A14] bg-white hover:bg-[#EFF3F0] border border-[#DCE2DE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        TSV
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportSingle('json')}
                        className="px-2.5 py-1.5 text-xs font-medium text-[#0F1A14] bg-white hover:bg-[#EFF3F0] border border-[#DCE2DE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        JSON
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExportSingle('xlsx')}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#116B43] hover:bg-[#0D5636] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        Download .xlsx
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {activeJob && (
              <div
                className={`grid gap-4 items-stretch ${
                  viewMode === 'split'
                    ? 'grid-cols-1 lg:grid-cols-12'
                    : 'grid-cols-1'
                }`}
              >
                {(viewMode === 'split' || viewMode === 'image') && (
                  <div
                    className={
                      viewMode === 'split' ? 'lg:col-span-5 h-[580px]' : 'h-[620px]'
                    }
                  >
                    <ImageInspector
                      job={activeJob}
                      activeCell={activeCell}
                      cropMode={cropMode}
                      onCropModeChange={setCropMode}
                      onApplyCrop={handleApplyCrop}
                      onRotate={handleRotateActive}
                    />
                  </div>
                )}

                {(viewMode === 'split' || viewMode === 'sheet') && (
                  <div
                    className={
                      viewMode === 'split' ? 'lg:col-span-7 h-[580px]' : 'h-[620px]'
                    }
                  >
                    {activeJob.status === 'processing' && (
                      <div className="h-full bg-white border border-[#DCE2DE] rounded-xl flex flex-col items-center justify-center p-8 text-center">
                        <Loader2 className="w-8 h-8 text-[#116B43] animate-spin mb-4" />
                        <p className="text-base font-semibold text-[#0F1A14]">
                          {activeJob.statusText}
                        </p>
                        <div className="mt-4 w-full max-w-xs h-2 bg-[#E8EEEA] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#116B43] transition-all duration-200"
                            style={{ width: `${Math.max(4, activeJob.progress)}%` }}
                          />
                        </div>
                        <p className="mt-2.5 text-xs font-mono tabular-nums text-[#4C5B53]">
                          {activeJob.progress}% · {engine === 'ai' ? 'Free AI Vision' : 'Offline Browser OCR'}
                        </p>
                      </div>
                    )}

                    {activeJob.status === 'queued' && (
                      <div className="h-full bg-white border border-[#DCE2DE] rounded-xl flex flex-col items-center justify-center p-8 text-center">
                        <FileSpreadsheet className="w-9 h-9 text-[#116B43]/70 mb-3" />
                        <p className="text-base font-semibold text-[#0F1A14]">
                          Ready to convert
                        </p>
                        <p className="mt-1 text-sm text-[#4C5B53]">
                          This image is queued for table extraction.
                        </p>
                        <button
                          type="button"
                          onClick={() => void processJobById(activeJob.id)}
                          className="mt-5 px-4 py-2 text-sm font-semibold text-white bg-[#116B43] hover:bg-[#0D5636] rounded-lg transition-colors cursor-pointer"
                        >
                          Convert Now
                        </button>
                      </div>
                    )}

                    {activeJob.status === 'error' && (
                      <div className="h-full bg-white border border-[#DCE2DE] rounded-xl flex flex-col items-center justify-center p-8 text-center">
                        <AlertCircle className="w-9 h-9 text-[#B91C1C] mb-3" />
                        <p className="text-base font-semibold text-[#0F1A14]">
                          Could not extract this table
                        </p>
                        <p className="mt-1 text-sm text-[#4C5B53] max-w-md">
                          {activeJob.error ?? 'Try again or switch extraction engines.'}
                        </p>
                        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => handleRerunActive()}
                            className="px-4 py-2 text-sm font-semibold text-white bg-[#116B43] hover:bg-[#0D5636] rounded-lg transition-colors cursor-pointer"
                          >
                            Retry
                          </button>
                          {engine === 'ai' && (
                            <button
                              type="button"
                              onClick={() => {
                                setEngine('ocr');
                                handleRerunActive('ocr');
                              }}
                              className="px-4 py-2 text-sm font-medium text-[#0F1A14] bg-[#F6F8F7] hover:bg-[#E7ECE9] border border-[#DCE2DE] rounded-lg transition-colors cursor-pointer"
                            >
                              Try Offline OCR
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {activeJob.status === 'done' && activeJob.table && (
                      <SpreadsheetEditor
                        rows={activeJob.table.rows}
                        meta={activeJob.table.meta}
                        columnTypes={activeJob.table.columnTypes}
                        avgConfidence={activeJob.table.avgConfidence}
                        hasWordConfidences={activeJob.table.words.length > 0}
                        skippedRowsCount={activeJob.table.skippedRowsCount}
                        activeCell={activeCell}
                        canUndo={activeJob.historyIndex > 0}
                        canRedo={activeJob.historyIndex < activeJob.history.length - 1}
                        exportOptions={exportOptions}
                        headerPresetId={headerPresetId}
                        onActiveCellChange={setActiveCell}
                        onCellChange={handleCellChange}
                        onAddRow={handleAddRow}
                        onDeleteRow={handleDeleteRow}
                        onAddCol={handleAddCol}
                        onDeleteCol={handleDeleteCol}
                        onTrimAll={handleTrimAll}
                        onRemoveEmptyRows={handleRemoveEmptyRows}
                        onPromoteRowToHeader={handlePromoteRowToHeader}
                        onApplySixColFormat={handleApplySixColFormat}
                        onSwitchToAiAndRerun={handleSwitchToAiAndRerun}
                        onStartCropMode={() => {
                          if (viewMode === 'sheet') setViewMode('split');
                          setCropMode(true);
                        }}
                        onUndo={handleUndo}
                        onRedo={handleRedo}
                        onExportOptionsChange={setExportOptions}
                      />
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        <InfoSections />
      </main>

      {isPageDragging && (
        <div
          className="fixed inset-0 z-50 bg-[#0F1A14]/35 backdrop-blur-[2px] flex items-center justify-center p-6 pointer-events-none"
          aria-hidden="true"
        >
          <div className="bg-white border-2 border-dashed border-[#116B43] rounded-2xl px-12 py-10 text-center shadow-lg">
            <FileSpreadsheet className="w-10 h-10 text-[#116B43] mx-auto mb-3" />
            <p className="text-lg font-semibold text-[#0F1A14]">
              Drop images to add to your batch
            </p>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg border text-sm font-medium shadow-md flex items-center gap-2 transition-all ${
            toast.tone === 'error'
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              : 'bg-[#0F1A14] border-[#0F1A14] text-white'
          }`}
        >
          {toast.tone === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <Check className="w-4 h-4 shrink-0 text-[#5EE2A3]" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
