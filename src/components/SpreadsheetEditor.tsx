import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Columns3,
  Plus,
  Redo2,
  Rows3,
  Scissors,
  Search,
  TableProperties,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  HEADER_PRESETS,
  type ActiveCellCoord,
  type CellMeta,
  type ColumnSemanticType,
  type ExportOptions,
  type HeaderPresetId,
} from '../types/converter';
import {
  colIndexToLetter,
  isCodeLikeValue,
  isNumericCellText,
} from '../utils/exportExcel';
import { hasArabicText } from '../utils/tableExtractor';

interface SpreadsheetEditorProps {
  rows: string[][];
  meta: CellMeta[][];
  columnTypes?: ColumnSemanticType[];
  avgConfidence: number;
  hasWordConfidences: boolean;
  skippedRowsCount?: number;
  activeCell: ActiveCellCoord | null;
  canUndo: boolean;
  canRedo: boolean;
  exportOptions: ExportOptions;
  headerPresetId: HeaderPresetId;
  onActiveCellChange: (coord: ActiveCellCoord | null) => void;
  onCellChange: (row: number, col: number, value: string) => void;
  onAddRow: (afterIndex?: number) => void;
  onDeleteRow: (rowIndex: number) => void;
  onAddCol: (afterIndex?: number) => void;
  onDeleteCol: (colIndex: number) => void;
  onTrimAll: () => void;
  onRemoveEmptyRows: () => void;
  onPromoteRowToHeader: () => void;
  onApplySixColFormat: (presetId: HeaderPresetId) => void;
  onSwitchToAiAndRerun: () => void;
  onStartCropMode: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onExportOptionsChange: (next: ExportOptions) => void;
}

export function SpreadsheetEditor({
  rows,
  meta,
  columnTypes,
  avgConfidence,
  hasWordConfidences,
  skippedRowsCount = 0,
  activeCell,
  canUndo,
  canRedo,
  exportOptions,
  headerPresetId,
  onActiveCellChange,
  onCellChange,
  onAddRow,
  onDeleteRow,
  onAddCol,
  onDeleteCol,
  onTrimAll,
  onRemoveEmptyRows,
  onPromoteRowToHeader,
  onApplySixColFormat,
  onSwitchToAiAndRerun,
  onStartCropMode,
  onUndo,
  onRedo,
  onExportOptionsChange,
}: SpreadsheetEditorProps) {
  const [editingCell, setEditingCell] = useState<ActiveCellCoord | null>(null);
  const [draftValue, setDraftValue] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const colCount = useMemo(
    () => Math.max(1, rows.reduce((m, r) => Math.max(m, r.length), 0)),
    [rows]
  );

  const stats = useMemo(() => {
    let numeric = 0;
    let lowConf = 0;
    let codeCount = 0;
    rows.forEach((r, ri) => {
      r.forEach((val, ci) => {
        if (val.trim()) {
          const isHeader = exportOptions.firstRowAsHeader && ri === 0;
          const colType = columnTypes?.[ci];
          if (!isHeader) {
            if (colType === 'code' || isCodeLikeValue(val)) {
              codeCount++;
            } else if (isNumericCellText(val, colType)) {
              numeric++;
            }
          }
        }
        const conf = meta[ri]?.[ci]?.confidence;
        if (conf !== null && conf !== undefined && conf < 70 && val.trim()) {
          lowConf++;
        }
      });
    });
    return { numeric, codeCount, lowConf };
  }, [rows, meta, columnTypes, exportOptions.firstRowAsHeader]);

  useEffect(() => {
    if (editingCell && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingCell]);

  const startEditing = (r: number, c: number, initialChar?: string) => {
    setEditingCell({ row: r, col: c });
    setDraftValue(initialChar !== undefined ? initialChar : rows[r]?.[c] ?? '');
    onActiveCellChange({ row: r, col: c });
  };

  const commitEdit = (move?: 'down' | 'right' | 'left' | 'up') => {
    if (!editingCell) return;
    const { row, col } = editingCell;
    const current = rows[row]?.[col] ?? '';
    if (draftValue !== current) {
      onCellChange(row, col, draftValue);
    }
    setEditingCell(null);

    if (move === 'down') {
      onActiveCellChange({ row: Math.min(rows.length - 1, row + 1), col });
    } else if (move === 'up') {
      onActiveCellChange({ row: Math.max(0, row - 1), col });
    } else if (move === 'right') {
      onActiveCellChange({ row, col: Math.min(colCount - 1, col + 1) });
    } else if (move === 'left') {
      onActiveCellChange({ row, col: Math.max(0, col - 1) });
    }
  };

  const handleCellKeyDown = (e: React.KeyboardEvent, r: number, c: number) => {
    if (editingCell) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      onActiveCellChange({ row: Math.min(rows.length - 1, r + 1), col: c });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      onActiveCellChange({ row: Math.max(0, r - 1), col: c });
    } else if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault();
      onActiveCellChange({ row: r, col: Math.min(colCount - 1, c + 1) });
    } else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault();
      onActiveCellChange({ row: r, col: Math.max(0, c - 1) });
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      startEditing(r, c);
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      onCellChange(r, c, '');
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      startEditing(r, c, e.key);
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isLowOcrQuality = hasWordConfidences && avgConfidence > 0 && avgConfidence < 65;

  return (
    <div className="flex flex-col h-full min-h-[460px] bg-white border border-[#DCE2DE] rounded-xl overflow-hidden">
      {/* Crisp compact toolbar */}
      <div className="px-3 py-2 border-b border-[#E5EBE7] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title="Undo edit"
            className="p-1.5 rounded-md text-[#4C5B53] hover:text-[#0F1A14] hover:bg-[#E7ECE9] transition-colors cursor-pointer disabled:opacity-35"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title="Redo edit"
            className="p-1.5 rounded-md text-[#4C5B53] hover:text-[#0F1A14] hover:bg-[#E7ECE9] transition-colors cursor-pointer disabled:opacity-35"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-[#DCE2DE] mx-0.5" aria-hidden="true" />

          <button
            type="button"
            onClick={() => onAddRow(activeCell?.row)}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#0F1A14] hover:bg-[#E7ECE9] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Add row"
          >
            <Plus className="w-3 h-3" />
            <Rows3 className="w-3.5 h-3.5 text-[#4C5B53]" />
            Row
          </button>
          <button
            type="button"
            onClick={() => onAddCol(activeCell?.col)}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#0F1A14] hover:bg-[#E7ECE9] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Add column"
          >
            <Plus className="w-3 h-3" />
            <Columns3 className="w-3.5 h-3.5 text-[#4C5B53]" />
            Col
          </button>

          <div className="h-4 w-px bg-[#DCE2DE] mx-0.5" aria-hidden="true" />

          <button
            type="button"
            onClick={() => onApplySixColFormat(headerPresetId)}
            title="Apply exact 6-column format (No. | Item Code | Description | Qty / Unit | Unit Price | Total) with header row"
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-[#116B43] bg-[#EAF4EF] hover:bg-[#D8EAE0] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <TableProperties className="w-3.5 h-3.5" />
            6-Col Header
          </button>

          <select
            aria-label="Header language preset"
            value={headerPresetId}
            onChange={(e) => onApplySixColFormat(e.target.value as HeaderPresetId)}
            className="h-7 px-1.5 bg-white border border-[#D4DCD7] rounded-md text-xs font-medium text-[#0F1A14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43]"
          >
            {HEADER_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label.replace(' Header', '')}
              </option>
            ))}
          </select>

          <div className="h-4 w-px bg-[#DCE2DE] mx-0.5 hidden sm:block" aria-hidden="true" />

          <button
            type="button"
            onClick={onTrimAll}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#4C5B53] hover:text-[#0F1A14] hover:bg-[#E7ECE9] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Trim extra spaces from all cells"
          >
            <Scissors className="w-3 h-3" />
            Trim
          </button>
          <button
            type="button"
            onClick={onRemoveEmptyRows}
            className="px-2 py-1 text-xs font-medium text-[#4C5B53] hover:text-[#0F1A14] hover:bg-[#E7ECE9] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Delete completely empty rows"
          >
            Drop Empty
          </button>
          {activeCell && activeCell.row > 0 && (
            <button
              type="button"
              onClick={onPromoteRowToHeader}
              className="px-2 py-1 text-xs font-medium text-[#116B43] hover:bg-[#EAF4EF] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Move selected row to top header position"
            >
              Make Header
            </button>
          )}
        </div>
      </div>

      {/* Formula bar + inline search side-by-side (zero orphan toolbar row!) */}
      <div className="px-3 py-1.5 border-b border-[#E5EBE7] bg-white flex items-center gap-2.5 text-xs">
        <span className="font-mono font-semibold text-[#116B43] bg-[#EAF4EF] px-2 py-0.5 rounded min-w-[42px] text-center tabular-nums shrink-0">
          {activeCell ? `${colIndexToLetter(activeCell.col)}${activeCell.row + 1}` : 'A1'}
        </span>
        <span className="text-[#B8C4BD]" aria-hidden="true">
          |
        </span>
        <span
          dir={
            activeCell && hasArabicText(rows[activeCell.row]?.[activeCell.col] ?? '')
              ? 'rtl'
              : 'ltr'
          }
          className="font-mono text-[#0F1A14] truncate flex-1 text-left"
        >
          {activeCell
            ? rows[activeCell.row]?.[activeCell.col] || (
                <span className="text-[#8B9891] font-sans italic">Empty cell — double-click to edit</span>
              )
            : 'Click any cell to edit'}
        </span>
        <div className="relative flex items-center shrink-0">
          <Search className="w-3 h-3 text-[#6B7A72] absolute left-2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Find…"
            className="h-6 w-28 sm:w-36 pl-6 pr-5 text-xs bg-[#F6F8F7] border border-[#DCE2DE] rounded text-[#0F1A14] placeholder:text-[#7D8C84] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#116B43]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-1 p-0.5 text-[#6B7A72] hover:text-[#0F1A14] cursor-pointer"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          )}
        </div>
      </div>

      {/* Helpful action strip only when offline OCR returned low confidence */}
      {isLowOcrQuality && (
        <div className="px-3.5 py-2 bg-[#FFFBEB] border-b border-[#FDE68A] flex flex-wrap items-center justify-between gap-2 text-xs text-[#92400E]">
          <div className="flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              Low offline OCR accuracy ({Math.round(avgConfidence)}%). Use Free AI for Arabic & complex invoices.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onStartCropMode}
              className="px-2 py-1 rounded font-medium bg-white border border-[#FCD34D] text-[#92400E] hover:bg-[#FEF3C7] transition-colors cursor-pointer"
            >
              Select Area
            </button>
            <button
              type="button"
              onClick={onSwitchToAiAndRerun}
              className="px-2.5 py-1 rounded font-semibold bg-[#116B43] text-white hover:bg-[#0D5636] transition-colors cursor-pointer"
            >
              Re-read with Free AI
            </button>
          </div>
        </div>
      )}

      {/* Interactive Spreadsheet Grid (border-separate avoids sticky column overlap/clipping) */}
      <div className="flex-1 overflow-auto sheet-scroll bg-white">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-20">
            <tr>
              <th className="sticky left-0 z-30 w-11 min-w-[44px] bg-[#EEF2EF] border-b border-r border-[#D4DDD8] text-[11px] font-medium text-[#6B7A72] select-none" />
              {Array.from({ length: colCount }, (_, c) => {
                const colType = columnTypes?.[c];
                const widthClass =
                  colType === 'number'
                    ? 'min-w-[66px] w-[68px]'
                    : colType === 'code'
                    ? 'min-w-[118px] w-[124px]'
                    : colType === 'text'
                    ? 'min-w-[260px]'
                    : colType === 'qty'
                    ? 'min-w-[96px]'
                    : colType === 'price' || colType === 'total'
                    ? 'min-w-[90px]'
                    : 'min-w-[110px]';
                return (
                  <th
                    key={c}
                    className={`group relative ${widthClass} h-7 px-2 bg-[#EEF2EF] border-b border-r border-[#D4DDD8] text-[11px] font-semibold font-mono text-[#4C5B53] select-none`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="mx-auto">{colIndexToLetter(c)}</span>
                      {colCount > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteCol(c)}
                          title={`Delete column ${colIndexToLetter(c)}`}
                          className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-[#6B7A72] hover:text-[#B91C1C] hover:bg-[#FEECEC] transition-opacity cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {rows.map((row, r) => {
              const isHeaderRow = exportOptions.firstRowAsHeader && r === 0;
              return (
                <tr key={r} className="group/row">
                  <td className="sticky left-0 z-10 w-11 min-w-[44px] h-9 px-1 bg-[#F4F7F5] border-b border-r border-[#D4DDD8] text-center text-[11px] font-mono tabular-nums text-[#6B7A72] select-none">
                    <div className="flex items-center justify-between">
                      <span className="flex-1 text-center">{r + 1}</span>
                      {rows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteRow(r)}
                          title={`Delete row ${r + 1}`}
                          className="opacity-0 group-hover/row:opacity-100 p-0.5 rounded text-[#6B7A72] hover:text-[#B91C1C] hover:bg-[#FEECEC] transition-opacity cursor-pointer"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  </td>

                  {Array.from({ length: colCount }, (_, c) => {
                    const value = row[c] ?? '';
                    const colType = columnTypes?.[c];
                    const isSelected = activeCell?.row === r && activeCell?.col === c;
                    const isEditing = editingCell?.row === r && editingCell?.col === c;
                    const conf = meta[r]?.[c]?.confidence;
                    const isLowConf =
                      conf !== null && conf !== undefined && conf < 70 && value.trim().length > 0;
                    const isArabic = hasArabicText(value);
                    const isCodeText =
                      !isHeaderRow &&
                      exportOptions.preserveLeadingZeros &&
                      (colType === 'code' || isCodeLikeValue(value)) &&
                      value.trim().length > 0;
                    const isNumeric =
                      !isHeaderRow && !isCodeText && isNumericCellText(value, colType);
                    const isSearchMatch =
                      normalizedQuery.length > 0 && value.toLowerCase().includes(normalizedQuery);

                    const textDir = isArabic ? 'rtl' : 'ltr';
                    const alignClass = isHeaderRow
                      ? colType === 'number' || colType === 'price' || colType === 'total'
                        ? 'text-right'
                        : colType === 'text' && isArabic
                        ? 'text-right'
                        : 'text-left'
                      : colType === 'number' || colType === 'price' || colType === 'total' || isNumeric
                      ? 'text-right'
                      : colType === 'text' || isArabic
                      ? isArabic
                        ? 'text-right'
                        : 'text-left'
                      : 'text-left';

                    return (
                      <td
                        key={c}
                        tabIndex={0}
                        onClick={() => onActiveCellChange({ row: r, col: c })}
                        onDoubleClick={() => startEditing(r, c)}
                        onKeyDown={(e) => handleCellKeyDown(e, r, c)}
                        title={
                          isLowConf
                            ? `Low OCR confidence (${Math.round(conf)}%) — double-click to verify`
                            : isCodeText
                            ? 'Stored as text to preserve leading zeros in Excel'
                            : value.length > 28
                            ? value
                            : undefined
                        }
                        className={`relative h-9 px-2.5 border-b border-r border-[#E4EAE6] align-middle outline-none transition-colors cursor-cell ${
                          colType === 'text' ? 'max-w-[360px]' : 'max-w-[240px]'
                        } ${
                          isSelected
                            ? 'ring-2 ring-inset ring-[#116B43] bg-[#F2F9F5] z-[1]'
                            : isSearchMatch
                            ? 'bg-[#FEF3C7]'
                            : isLowConf
                            ? 'bg-[#FFF8EB]'
                            : isHeaderRow
                            ? 'bg-[#E9F1EC]'
                            : 'bg-white hover:bg-[#F8FAF9]'
                        } ${isHeaderRow ? 'font-semibold text-[#0F1A14]' : 'text-[#18261E]'} ${
                          isNumeric || isCodeText
                            ? 'font-mono tabular-nums text-[13px]'
                            : 'text-[13px]'
                        } ${alignClass}`}
                      >
                        {isCodeText && !isEditing && (
                          <span
                            aria-hidden="true"
                            className="absolute top-0 left-0 w-0 h-0 border-t-[6px] border-t-[#116B43] border-r-[6px] border-r-transparent"
                          />
                        )}

                        {isEditing ? (
                          <input
                            ref={inputRef}
                            type="text"
                            dir={hasArabicText(draftValue) ? 'rtl' : 'ltr'}
                            value={draftValue}
                            onChange={(e) => setDraftValue(e.target.value)}
                            onBlur={() => commitEdit()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitEdit(e.shiftKey ? 'up' : 'down');
                              } else if (e.key === 'Tab') {
                                e.preventDefault();
                                commitEdit(e.shiftKey ? 'left' : 'right');
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                setEditingCell(null);
                              }
                            }}
                            className={`absolute inset-0 w-full h-full px-2.5 bg-white text-[#0F1A14] focus:outline-none ${
                              isNumeric || isCodeText ? 'font-mono' : ''
                            } ${alignClass}`}
                          />
                        ) : (
                          <div dir={textDir} className="truncate">
                            {value}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Bottom Summary & Export Format Options */}
      <div className="px-3.5 py-2.5 border-t border-[#E5EBE7] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-3 text-xs text-[#4C5B53]">
        <div className="flex flex-wrap items-center gap-2 tabular-nums">
          <span className="font-mono font-medium text-[#0F1A14]">
            {rows.length}×{colCount}
          </span>
          <span aria-hidden="true">·</span>
          <span>{stats.numeric} numeric</span>
          {stats.codeCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{stats.codeCount} text codes</span>
            </>
          )}
          {hasWordConfidences && (
            <>
              <span aria-hidden="true">·</span>
              <span>{Math.round(avgConfidence)}% avg OCR</span>
            </>
          )}
          {skippedRowsCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{skippedRowsCount} noise lines skipped</span>
            </>
          )}
          {stats.lowConf > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {stats.lowConf} to verify
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3.5">
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={exportOptions.firstRowAsHeader}
              onChange={(e) =>
                onExportOptionsChange({ ...exportOptions, firstRowAsHeader: e.target.checked })
              }
              className="w-3.5 h-3.5 rounded border-[#BFCAC3] accent-[#116B43]"
            />
            <span>Row 1 is header</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={exportOptions.preserveLeadingZeros}
              onChange={(e) =>
                onExportOptionsChange({ ...exportOptions, preserveLeadingZeros: e.target.checked })
              }
              className="w-3.5 h-3.5 rounded border-[#BFCAC3] accent-[#116B43]"
            />
            <span>Keep 0-codes as text</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={exportOptions.parseNumbers}
              onChange={(e) =>
                onExportOptionsChange({ ...exportOptions, parseNumbers: e.target.checked })
              }
              className="w-3.5 h-3.5 rounded border-[#BFCAC3] accent-[#116B43]"
            />
            <span>Format numbers</span>
          </label>
        </div>
      </div>
    </div>
  );
}
