import type { StorageSummary } from "../../app/trash-service.ts";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface StorageBannerProps {
  summary: StorageSummary;
  onCopyChecklist: () => void;
  copiedToast: boolean;
}

export function StorageBanner({ summary, onCopyChecklist, copiedToast }: StorageBannerProps) {
  if (summary.bytesReclaimedOnDisk === 0 && summary.bytesReadyToFreeInGallery === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-4">
        {summary.bytesReclaimedOnDisk > 0 && (
          <span className="text-emerald-300">
            Reclaimed {formatBytes(summary.bytesReclaimedOnDisk)} on disk (.gulp-trash/)
          </span>
        )}
        {summary.bytesReadyToFreeInGallery > 0 && (
          <span className="text-amber-300">
            {formatBytes(summary.bytesReadyToFreeInGallery)} ready to delete in your device gallery
            (browser copy mode)
          </span>
        )}
      </div>

      {summary.bytesReadyToFreeInGallery > 0 && (
        <button
          type="button"
          onClick={onCopyChecklist}
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
        >
          {copiedToast ? "Copied filenames" : "Copy gallery cleanup list"}
        </button>
      )}
    </div>
  );
}
