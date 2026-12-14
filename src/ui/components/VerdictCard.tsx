import { useEffect, useState } from "react";
import type { ScreenshotItem } from "../../core/types.ts";
import type { ItemProjection, StoragePort } from "../../platform/ports.ts";

interface VerdictCardProps {
  item: ItemProjection;
  storage: StoragePort;
  onMoveToTrash: (id: string) => void;
  onKeep: (id: string) => void;
  onWronglyMarkedSafe: (id: string) => void;
}

const BADGE_STYLE: Record<ItemProjection["verdictTier"], string> = {
  safe: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  review: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  keep: "bg-slate-800 text-slate-300 border-slate-700",
};

const BADGE_LABEL: Record<ItemProjection["verdictTier"], string> = {
  safe: "Safe to delete",
  review: "Review",
  keep: "Keep",
};

export function VerdictCard({
  item,
  storage,
  onMoveToTrash,
  onKeep,
  onWronglyMarkedSafe,
}: VerdictCardProps) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [fullItem, setFullItem] = useState<ScreenshotItem | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    storage.getThumbnail(item.id).then((blob) => {
      if (!active || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setThumbUrl(objectUrl);
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item.id, storage]);

  const handleToggleExpand = async () => {
    const next = !expanded;
    setExpanded(next);
    if (next && !fullItem) {
      const loaded = await storage.getItem(item.id);
      if (loaded) setFullItem(loaded);
    }
  };

  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/80">
      <div className="relative h-44 bg-slate-950">
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={item.originalFilename ?? "Screenshot thumbnail"}
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-slate-500">
            Loading preview...
          </div>
        )}
        <span
          className={`absolute top-2 left-2 rounded-full border px-2.5 py-0.5 text-xs font-medium backdrop-blur ${BADGE_STYLE[item.verdictTier]}`}
        >
          {BADGE_LABEL[item.verdictTier]}
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-2.5 p-3.5">
        <div>
          <div className="truncate text-xs font-medium text-slate-400">
            {item.originalFilename ?? item.id} · {(item.byteSize / 1024).toFixed(0)} KB
          </div>
          <p className="mt-1 text-sm font-medium text-slate-100">{item.reasonLine}</p>
        </div>

        <button
          type="button"
          onClick={handleToggleExpand}
          className="self-start text-xs text-sky-400 hover:text-sky-300"
        >
          {expanded ? "Hide rule evidence" : "Inspect rule & OCR text"}
        </button>

        {expanded && (
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs text-slate-300">
            <div>Category: {item.verdictCategory}</div>
            <div>
              OCR confidence: mean {Math.round(item.ocrMeanConf)}% · code{" "}
              {Math.round(item.ocrMinCodeConf)}%
            </div>
            {item.ruleEvidence.length > 0 && (
              <div className="mt-1 text-slate-400">
                Evidence: {item.ruleEvidence.join(", ")}
              </div>
            )}
            {fullItem && (
              <pre className="mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap rounded bg-slate-900 p-2 text-[11px] text-slate-400">
                {fullItem.ocrText || "(No text extracted)"}
              </pre>
            )}
          </div>
        )}

        <div className="mt-auto flex flex-wrap gap-2 pt-2">
          {item.verdictTier !== "keep" && (
            <button
              type="button"
              onClick={() => onMoveToTrash(item.id)}
              className="rounded-lg bg-rose-500/90 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400"
            >
              Move to trash
            </button>
          )}
          {item.verdictTier === "safe" && (
            <button
              type="button"
              onClick={() => onWronglyMarkedSafe(item.id)}
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
            >
              Wrongly marked safe
            </button>
          )}
          {item.verdictTier === "review" && (
            <button
              type="button"
              onClick={() => onKeep(item.id)}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Keep
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
