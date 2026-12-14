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
    <div className="gulp-fr flex-row flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {summary.bytesReclaimedOnDisk > 0 && (
          <span className="gulp-chip gulp-chip-safe">
            <span className="font-mono-tabular">
              {formatBytes(summary.bytesReclaimedOnDisk)}
            </span>
            <span>reclaimed on disk (.gulp-trash/)</span>
          </span>
        )}
        {summary.bytesReadyToFreeInGallery > 0 && (
          <span className="gulp-chip gulp-chip-review">
            <span className="font-mono-tabular">
              {formatBytes(summary.bytesReadyToFreeInGallery)}
            </span>
            <span>ready to delete from your device (copy mode)</span>
          </span>
        )}
      </div>

      {summary.bytesReadyToFreeInGallery > 0 && (
        <button
          type="button"
          onClick={onCopyChecklist}
          className="gulp-btn gulp-btn-sm"
        >
          {copiedToast ? "Copied filenames" : "Copy filenames and dates"}
        </button>
      )}
    </div>
  );
}
