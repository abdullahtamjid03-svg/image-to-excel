import { useRef, useState } from 'react';
import {
  Crop,
  Grid3X3,
  Maximize2,
  RotateCcw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ActiveCellCoord,
  ConversionJob,
  CropRect,
  OcrWord,
} from '../types/converter';

interface ImageInspectorProps {
  job: ConversionJob;
  activeCell: ActiveCellCoord | null;
  cropMode: boolean;
  onCropModeChange: (enabled: boolean) => void;
  onApplyCrop: (rect: CropRect | null) => void;
  onRotate: (delta: number) => void;
}

export function ImageInspector({
  job,
  activeCell,
  cropMode,
  onCropModeChange,
  onApplyCrop,
  onRotate,
}: ImageInspectorProps) {
  const [sourceView, setSourceView] = useState<'original' | 'processed'>('original');
  const [showOverlay, setShowOverlay] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [hoveredWord, setHoveredWord] = useState<OcrWord | null>(null);

  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [draftRect, setDraftRect] = useState<CropRect | null>(null);
  const imgWrapRef = useRef<HTMLDivElement>(null);

  const imgSrc =
    sourceView === 'processed' && job.processedUrl ? job.processedUrl : job.originalUrl;

  const table = job.table;
  const hasOcrBoxes = Boolean(table && table.words.length > 0);
  const activeBBox =
    activeCell && table?.meta[activeCell.row]?.[activeCell.col]?.bbox
      ? table.meta[activeCell.row][activeCell.col].bbox
      : null;

  const canShowOverlay =
    showOverlay &&
    !cropMode &&
    hasOcrBoxes &&
    table &&
    !job.cropRect &&
    table.processedWidth > 0 &&
    table.processedHeight > 0 &&
    (sourceView === 'processed' || job.rotation === 0);

  const getRelativePoint = (clientX: number, clientY: number) => {
    const el = imgWrapRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cropMode || sourceView !== 'original') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getRelativePoint(e.clientX, e.clientY);
    setDragStart(pt);
    setDraftRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart || !cropMode) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    const x = Math.min(dragStart.x, pt.x);
    const y = Math.min(dragStart.y, pt.y);
    const w = Math.abs(pt.x - dragStart.x);
    const h = Math.abs(pt.y - dragStart.y);
    setDraftRect({ x, y, w, h });
  };

  const handlePointerUp = () => {
    if (!dragStart || !cropMode) return;
    const finalRect = draftRect;
    setDragStart(null);
    setDraftRect(null);
    if (finalRect && finalRect.w > 0.04 && finalRect.h > 0.04) {
      onCropModeChange(false);
      onApplyCrop(finalRect);
    }
  };

  const displayedCrop = draftRect ?? (sourceView === 'original' ? job.cropRect : null);

  return (
    <div className="flex flex-col h-full min-h-[460px] bg-white border border-[#DCE2DE] rounded-xl overflow-hidden">
      {/* Toolbar */}
      <div className="px-3 py-2 border-b border-[#E5EBE7] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-0.5 bg-[#E9EFEC] rounded-lg">
          <button
            type="button"
            onClick={() => setSourceView('original')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              sourceView === 'original'
                ? 'bg-white text-[#0F1A14] shadow-sm'
                : 'text-[#4C5B53] hover:text-[#0F1A14]'
            }`}
          >
            Original
          </button>
          <button
            type="button"
            disabled={!job.processedUrl}
            onClick={() => {
              onCropModeChange(false);
              setSourceView('processed');
            }}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 ${
              sourceView === 'processed'
                ? 'bg-white text-[#0F1A14] shadow-sm'
                : 'text-[#4C5B53] hover:text-[#0F1A14]'
            }`}
          >
            Processed
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setSourceView('original');
              onCropModeChange(!cropMode);
            }}
            disabled={job.status === 'processing'}
            title="Drag a box over just the table rows to ignore headers, logos, and stamps"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
              cropMode
                ? 'border-[#116B43] bg-[#116B43] text-white'
                : 'border-[#DCE2DE] bg-white text-[#0F1A14] hover:bg-[#EFF3F0]'
            }`}
          >
            <Crop className="w-3.5 h-3.5" aria-hidden="true" />
            {cropMode ? 'Cancel Crop' : 'Select Area'}
          </button>

          {job.cropRect && !cropMode && (
            <button
              type="button"
              onClick={() => onApplyCrop(null)}
              title="Reset crop to full image"
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="w-3 h-3" />
              Reset
            </button>
          )}

          {hasOcrBoxes && (
            <button
              type="button"
              onClick={() => setShowOverlay((v) => !v)}
              title="Toggle detected table grid and OCR word boxes"
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showOverlay
                  ? 'border-[#116B43]/30 bg-[#EAF4EF] text-[#116B43]'
                  : 'border-[#DCE2DE] bg-white text-[#4C5B53] hover:text-[#0F1A14]'
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" aria-hidden="true" />
              Grid
            </button>
          )}

          <button
            type="button"
            onClick={() => onRotate(-90)}
            disabled={job.status === 'processing'}
            title="Rotate 90° left and re-run"
            className="p-1.5 rounded-md text-[#4C5B53] hover:text-[#0F1A14] hover:bg-[#E7ECE9] transition-colors cursor-pointer disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onRotate(90)}
            disabled={job.status === 'processing'}
            title="Rotate 90° right and re-run"
            className="p-1.5 rounded-md text-[#4C5B53] hover:text-[#0F1A14] hover:bg-[#E7ECE9] transition-colors cursor-pointer disabled:opacity-40"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-[#DCE2DE] mx-0.5 hidden sm:block" aria-hidden="true" />

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
            title="Zoom out"
            className="p-1.5 rounded-md text-[#4C5B53] hover:text-[#0F1A14] hover:bg-[#E7ECE9] transition-colors cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono tabular-nums text-[#4C5B53] w-9 text-center hidden sm:inline">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.75, Number((z + 0.25).toFixed(2))))}
            title="Zoom in"
            className="p-1.5 rounded-md text-[#4C5B53] hover:text-[#0F1A14] hover:bg-[#E7ECE9] transition-colors cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            title="Fit to pane"
            className="p-1.5 rounded-md text-[#4C5B53] hover:text-[#0F1A14] hover:bg-[#E7ECE9] transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {cropMode && (
        <div className="px-3.5 py-2 bg-[#EAF4EF] border-b border-[#CFE4D8] text-xs font-medium text-[#0D5636]">
          Click and drag a rectangle around just the table rows. Release to re-extract that area.
        </div>
      )}

      {/* Scrollable image canvas */}
      <div className="relative flex-1 overflow-auto bg-[#EFF3F0] p-4 sheet-scroll flex items-start justify-center">
        <div
          ref={imgWrapRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`relative inline-block bg-white shadow-sm border border-[#DCE2DE] ${
            cropMode ? 'cursor-crosshair touch-none' : ''
          }`}
          style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: zoom === 1 ? '100%' : 'none' }}
        >
          <img
            src={imgSrc}
            alt={job.fileName}
            draggable={false}
            referrerPolicy="no-referrer"
            className="block w-full h-auto select-none"
            style={
              sourceView === 'original' && job.rotation !== 0
                ? { transform: `rotate(${job.rotation}deg)` }
                : undefined
            }
          />

          {/* Active crop rectangle visual overlay */}
          {displayedCrop && displayedCrop.w > 0.005 && displayedCrop.h > 0.005 && (
            <div
              className="absolute border-2 border-[#116B43] bg-[#116B43]/12 pointer-events-none"
              style={{
                left: `${displayedCrop.x * 100}%`,
                top: `${displayedCrop.y * 100}%`,
                width: `${displayedCrop.w * 100}%`,
                height: `${displayedCrop.h * 100}%`,
                boxShadow: '0 0 0 9999px rgba(15, 26, 20, 0.35)',
              }}
            />
          )}

          {canShowOverlay && table && (
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              viewBox={`0 0 ${table.processedWidth} ${table.processedHeight}`}
              preserveAspectRatio="none"
            >
              {table.grid.columnBounds.map((x, i) => (
                <line
                  key={`col-${i}`}
                  x1={x}
                  y1={table.grid.rowBounds[0] ?? 0}
                  x2={x}
                  y2={
                    table.grid.rowBounds[table.grid.rowBounds.length - 1] ?? table.processedHeight
                  }
                  stroke="#116B43"
                  strokeOpacity="0.45"
                  strokeWidth={Math.max(1.5, table.processedWidth / 650)}
                  strokeDasharray="8 6"
                />
              ))}

              {table.grid.rowBounds.map((y, i) => (
                <line
                  key={`row-${i}`}
                  x1={table.grid.columnBounds[0] ?? 0}
                  y1={y}
                  x2={
                    table.grid.columnBounds[table.grid.columnBounds.length - 1] ??
                    table.processedWidth
                  }
                  y2={y}
                  stroke="#116B43"
                  strokeOpacity="0.32"
                  strokeWidth={Math.max(1, table.processedWidth / 850)}
                />
              ))}

              {table.words.map((w, idx) => {
                const isLow = w.confidence < 70;
                return (
                  <rect
                    key={idx}
                    x={w.bbox.x0}
                    y={w.bbox.y0}
                    width={Math.max(1, w.bbox.x1 - w.bbox.x0)}
                    height={Math.max(1, w.bbox.y1 - w.bbox.y0)}
                    fill={isLow ? 'rgba(217, 119, 6, 0.16)' : 'rgba(17, 107, 67, 0.08)'}
                    stroke={isLow ? 'rgba(180, 83, 9, 0.7)' : 'rgba(17, 107, 67, 0.35)'}
                    strokeWidth={Math.max(1, table.processedWidth / 950)}
                    className="pointer-events-auto cursor-crosshair"
                    onMouseEnter={() => setHoveredWord(w)}
                    onMouseLeave={() => setHoveredWord(null)}
                  />
                );
              })}

              {activeBBox && (
                <rect
                  x={activeBBox.x0 - 4}
                  y={activeBBox.y0 - 4}
                  width={Math.max(4, activeBBox.x1 - activeBBox.x0 + 8)}
                  height={Math.max(4, activeBBox.y1 - activeBBox.y0 + 8)}
                  fill="rgba(17, 107, 67, 0.18)"
                  stroke="#116B43"
                  strokeWidth={Math.max(3, table.processedWidth / 340)}
                  rx={3}
                />
              )}
            </svg>
          )}
        </div>
      </div>

      {/* Quiet inspection footer */}
      <div className="px-3.5 py-2 border-t border-[#E5EBE7] bg-[#FAFBF9] flex items-center justify-between gap-2 text-xs text-[#4C5B53] min-h-[34px]">
        {hoveredWord ? (
          <div className="truncate font-mono">
            <span className="text-[#0F1A14] font-medium">“{hoveredWord.text}”</span>
            <span className="mx-1.5 text-[#9AA6A0]">·</span>
            <span className={hoveredWord.confidence < 70 ? 'text-[#B45309] font-medium' : ''}>
              {Math.round(hoveredWord.confidence)}% confidence
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 truncate">
            {job.cropRect ? (
              <span className="text-[#116B43] font-medium">Cropped table region</span>
            ) : table ? (
              <span>
                {hasOcrBoxes
                  ? table.grid.usedBorders
                    ? 'Bordered grid detected'
                    : 'Column gaps detected'
                  : 'Full image preview'}
              </span>
            ) : (
              <span>Ready to inspect</span>
            )}
            {table && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums font-mono">
                  {table.processedWidth}×{table.processedHeight}px
                </span>
              </>
            )}
          </div>
        )}

        {job.rotation !== 0 && sourceView === 'original' && (
          <span className="text-[11px] font-mono tabular-nums text-[#4C5B53] shrink-0">
            {job.rotation}°
          </span>
        )}
      </div>
    </div>
  );
}
