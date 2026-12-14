import { useState } from "react";
import { daysRemainingInTrash } from "../../app/trash-service.ts";
import type { ItemProjection } from "../../platform/ports.ts";

interface TrashViewProps {
  items: ItemProjection[];
  onUndo: (ids: string[]) => void;
  onEmptyTrash: (ids: string[]) => void;
  onExportMarkdown: () => void;
  onExportJson: () => void;
}

export function TrashView({
  items,
  onUndo,
  onEmptyTrash,
  onExportMarkdown,
  onExportJson,
}: TrashViewProps) {
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const now = Date.now();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3">
        <div className="text-sm text-slate-300">
          {items.length} item{items.length === 1 ? "" : "s"} in 30-day recovery trash.
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExportMarkdown}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            Export Markdown
          </button>
          <button
            type="button"
            onClick={onExportJson}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            Export JSON log
          </button>

          {items.length > 0 && !confirmEmpty && (
            <button
              type="button"
              onClick={() => setConfirmEmpty(true)}
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20"
            >
              Empty trash now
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
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                Confirm permanent delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmEmpty(false)}
                className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 p-10 text-center text-sm text-slate-400">
          Trash is empty.
        </div>
      ) : (
        <div className="grid gap-2.5">
          {items.map((item) => {
            const daysLeft = daysRemainingInTrash(item, now);
            return (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-4 py-3 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-slate-200">
                    {item.originalFilename ?? item.id}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-400">
                    {daysLeft} day{daysLeft === 1 ? "" : "s"} left to recover · {item.reasonLine}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onUndo([item.id])}
                  className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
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
