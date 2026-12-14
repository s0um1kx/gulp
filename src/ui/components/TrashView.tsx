import { useState } from "react";
import { daysRemainingInTrash, type StorageSummary } from "../../app/trash-service.ts";
import type { ItemProjection } from "../../platform/ports.ts";

interface TrashViewProps {
  items: ItemProjection[];
  summary: StorageSummary;
  copiedToast: boolean;
  onUndo: (ids: string[]) => void;
  onEmptyTrash: (ids: string[]) => void;
  onCopyChecklist: () => void;
  onExportMarkdown: () => void;
  onExportJson: () => void;
}

export function TrashView({
  items,
  summary,
  copiedToast,
  onUndo,
  onEmptyTrash,
  onCopyChecklist,
  onExportMarkdown,
  onExportJson,
}: TrashViewProps) {
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const now = Date.now();
  const copyModeCount = items.filter((i) => i.sourceMode === "file_import").length;

  return (
    <div className="mx-auto flex w-full max-w-[540px] flex-col gap-4">
      {summary.bytesReadyToFreeInGallery > 0 && (
        <div className="gulp-fr gap-2.5 p-[18px]">
          <h2 className="font-display m-0 text-[22px] leading-[1.1] font-extrabold tracking-[-0.04em]">
            {copyModeCount} screenshot{copyModeCount === 1 ? " is" : "s are"} ready to delete from
            your device
          </h2>
          <p className="m-0 text-[15px] text-[var(--soft)]">
            Browsers can&apos;t delete from your gallery. Copy the list, then clear them in Google
            or Apple Photos.
          </p>
          <button
            type="button"
            onClick={onCopyChecklist}
            className="gulp-btn gulp-btn-primary mt-1 min-h-[52px]"
          >
            {copiedToast ? "Copied filenames and dates" : "Copy filenames and dates"}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="gulp-chip gulp-chip-neutral">In Gulp trash</span>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExportMarkdown}
            className="gulp-btn gulp-btn-sm bg-white/80"
          >
            Export Markdown
          </button>
          <button
            type="button"
            onClick={onExportJson}
            className="gulp-btn gulp-btn-sm bg-white/80"
          >
            Export JSON log
          </button>

          {items.length > 0 && !confirmEmpty && (
            <button
              type="button"
              onClick={() => setConfirmEmpty(true)}
              className="gulp-btn gulp-btn-sm bg-white/80"
            >
              Empty trash
            </button>
          )}

          {confirmEmpty && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onEmptyTrash(items.map((i) => i.id));
                  setConfirmEmpty(false);
                }}
                className="gulp-btn gulp-btn-primary gulp-btn-sm"
              >
                Confirm permanent delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmEmpty(false)}
                className="gulp-btn gulp-btn-sm bg-white/80"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="gulp-fr items-center border-2 border-dashed border-[rgba(16,41,28,0.2)] p-12 text-center text-[15px] text-[var(--soft)] shadow-none">
          Trash is empty.
        </div>
      ) : (
        <div className="gulp-fr px-4 py-1">
          {items.map((item, index) => {
            const daysLeft = daysRemainingInTrash(item, now);
            return (
              <div
                key={item.id}
                className={`gulp-row ${index === 0 ? "border-t-0" : ""}`}
              >
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-[16px] font-semibold text-[var(--ink)]">
                    {item.originalFilename ?? item.id}
                  </b>
                  <p className="m-0 text-[14px] text-[var(--soft)]">
                    {daysLeft} day{daysLeft === 1 ? "" : "s"} left to recover
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onUndo([item.id])}
                  className="gulp-btn shrink-0"
                >
                  Undo
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
