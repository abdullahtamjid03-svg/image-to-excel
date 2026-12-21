import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { ConversionJob } from '../types/converter';

interface BatchQueueProps {
  jobs: ConversionJob[];
  activeJobId: string | null;
  isRunningBatch: boolean;
  onSelectJob: (id: string) => void;
  onRemoveJob: (id: string) => void;
  onAddMore: () => void;
  onConvertAll: () => void;
  onDownloadAll: () => void;
  onClearAll: () => void;
}

export function BatchQueue({
  jobs,
  activeJobId,
  isRunningBatch,
  onSelectJob,
  onRemoveJob,
  onAddMore,
  onConvertAll,
  onDownloadAll,
  onClearAll,
}: BatchQueueProps) {
  const readyCount = jobs.filter((j) => j.status === 'done' && j.table).length;
  const queuedCount = jobs.filter((j) => j.status === 'queued' || j.status === 'error').length;

  return (
    <div className="bg-white border border-[#DCE2DE] rounded-xl p-3 flex flex-col gap-3">
      {/* Top action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#4C5B53] tabular-nums">
          <span className="font-semibold text-[#0F1A14]">
            {jobs.length} {jobs.length === 1 ? 'image' : 'images'}
          </span>
          <span aria-hidden="true">·</span>
          <span>{readyCount} converted</span>
          {queuedCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{queuedCount} pending</span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onAddMore}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F1A14] bg-[#F6F8F7] hover:bg-[#E7ECE9] border border-[#DCE2DE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Images
          </button>

          {queuedCount > 0 && (
            <button
              type="button"
              disabled={isRunningBatch}
              onClick={onConvertAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#116B43] bg-[#EAF4EF] hover:bg-[#D9ECE2] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {isRunningBatch ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Convert All
            </button>
          )}

          {readyCount > 1 && (
            <button
              type="button"
              onClick={onDownloadAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#116B43] hover:bg-[#0D5636] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export All ({readyCount} sheets)
            </button>
          )}

          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#4C5B53] hover:text-[#B91C1C] hover:bg-[#FEECEC] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Remove all images"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Clear
          </button>
        </div>
      </div>

      {/* Horizontal file tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 sheet-scroll">
        {jobs.map((job) => {
          const isActive = job.id === activeJobId;
          const rowCount = job.table?.rows.length ?? 0;
          const colCount = job.table?.rows[0]?.length ?? 0;

          return (
            <div
              key={job.id}
              onClick={() => onSelectJob(job.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectJob(job.id);
                }
              }}
              className={`group flex items-center gap-2.5 pl-2 pr-1.5 py-1.5 rounded-lg border shrink-0 max-w-[260px] cursor-pointer transition-colors ${
                isActive
                  ? 'border-[#116B43] bg-[#F2F8F5]'
                  : 'border-[#DCE2DE] bg-white hover:border-[#B5C1BA]'
              }`}
            >
              <img
                src={job.originalUrl}
                alt={job.fileName}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded object-cover border border-[#E2E7E4] bg-white shrink-0"
              />

              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[#0F1A14] truncate max-w-[155px]">
                  {job.fileName}
                </div>
                <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#4C5B53] tabular-nums whitespace-nowrap">
                  {job.status === 'processing' && (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin text-[#116B43] shrink-0" />
                      <span className="text-[#116B43] font-medium">{job.progress}%</span>
                    </>
                  )}
                  {job.status === 'done' && (
                    <>
                      <CheckCircle2 className="w-3 h-3 text-[#116B43] shrink-0" />
                      <span>
                        {rowCount}×{colCount}
                      </span>
                    </>
                  )}
                  {job.status === 'queued' && (
                    <>
                      <Clock className="w-3 h-3 text-[#4C5B53] shrink-0" />
                      <span>Queued</span>
                    </>
                  )}
                  {job.status === 'error' && (
                    <>
                      <AlertCircle className="w-3 h-3 text-[#B91C1C] shrink-0" />
                      <span className="text-[#B91C1C]">Failed</span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                aria-label={`Remove ${job.fileName}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveJob(job.id);
                }}
                className="p-1 rounded text-[#6B7A72] hover:text-[#B91C1C] hover:bg-[#FEECEC] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
