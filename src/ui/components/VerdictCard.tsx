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

const CHIP_CLASS: Record<ItemProjection["verdictTier"], string> = {
  safe: "gulp-chip-safe",
  review: "gulp-chip-review",
  keep: "gulp-chip-keep",
};

const TINT_CLASS: Record<ItemProjection["verdictTier"], string> = {
  safe: "gulp-tp-safe",
  review: "gulp-tp-review",
  keep: "gulp-tp-keep",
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
    <article className="gulp-fr">
      <div className={`gulp-tp h-48 ${TINT_CLASS[item.verdictTier]}`}>
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={item.originalFilename ?? "Screenshot thumbnail"}
            className="h-full w-full rounded-[10px] object-contain"
          />
        ) : (
          <>
            <i />
            <i />
          </>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 px-1 pt-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`gulp-chip text-[13px] ${CHIP_CLASS[item.verdictTier]}`}>
            {BADGE_LABEL[item.verdictTier]}
          </span>
          <span className="gulp-chip gulp-chip-neutral text-[12px]">
            {item.contentTag ?? "Random"}
          </span>
        </div>

        <b className="truncate text-[16px] font-semibold text-[var(--ink)]">
          {item.originalFilename ?? item.id}
        </b>

        <p className="m-0 text-[14px] leading-[1.4] text-[var(--soft)]">{item.reasonLine}</p>

        <div className="font-mono-tabular text-[12px] text-[var(--soft)]">
          {(item.byteSize / 1024).toFixed(0)} KB · {item.ocrGist || "No readable text"}
        </div>

        {(item.signals.dates.length > 0 ||
          item.signals.codes.length > 0 ||
          item.signals.urls.length > 0 ||
          item.signals.amounts.length > 0) && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {item.signals.codes.slice(0, 2).map((c) => (
              <span
                key={`code-${c.raw}`}
                className="font-mono-tabular rounded-full bg-[var(--pill-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink)]"
              >
                {c.kind.toUpperCase()}: {c.raw}
              </span>
            ))}
            {item.signals.dates.slice(0, 2).map((d) => (
              <span
                key={`date-${d.iso}`}
                className="font-mono-tabular rounded-full bg-[var(--pill-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink)]"
              >
                Date: {d.iso}
              </span>
            ))}
            {item.signals.urls.slice(0, 2).map((u) => (
              <span
                key={`url-${u.domain}`}
                className="font-mono-tabular rounded-full bg-[var(--pill-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink)]"
              >
                Link: {u.domain}
              </span>
            ))}
            {item.signals.amounts.slice(0, 2).map((a) => (
              <span
                key={`amt-${a.raw}`}
                className="font-mono-tabular rounded-full bg-[var(--pill-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--ink)]"
              >
                {a.raw}
              </span>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={handleToggleExpand}
          className="cursor-pointer self-start text-[12.5px] font-semibold text-[var(--soft)] underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--ink)]"
        >
          {expanded ? "Hide receipts" : "Show receipts & OCR text"}
        </button>

        {expanded && (
          <div className="rounded-[14px] bg-[var(--canvas)] p-3 text-xs text-[var(--soft)]">
            <div className="font-mono-tabular text-[var(--ink)]">
              Category: {item.verdictCategory}
            </div>
            <div className="font-mono-tabular mt-0.5">
              OCR confidence: mean {Math.round(item.ocrMeanConf)}% · code{" "}
              {Math.round(item.ocrMinCodeConf)}%
            </div>
            {item.ruleEvidence.length > 0 && (
              <div className="mt-1.5 text-[var(--ink)]">
                Evidence: {item.ruleEvidence.join(", ")}
              </div>
            )}
            {fullItem && (
              <pre className="font-mono-tabular mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap rounded-[10px] border border-[var(--line)] bg-white p-2.5 text-[11px] leading-[1.5] text-[var(--soft)]">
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
              className="gulp-btn gulp-btn-primary gulp-btn-sm"
            >
              Move to trash
            </button>
          )}
          {item.verdictTier === "safe" && (
            <button
              type="button"
              onClick={() => onWronglyMarkedSafe(item.id)}
              className="gulp-btn gulp-btn-sm"
            >
              Wrong call, keep this
            </button>
          )}
          {item.verdictTier === "review" && (
            <button
              type="button"
              onClick={() => onKeep(item.id)}
              className="gulp-btn gulp-btn-sm"
            >
              Keep
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
