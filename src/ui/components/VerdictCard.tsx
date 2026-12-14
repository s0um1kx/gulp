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

const DOT_COLOR: Record<ItemProjection["verdictTier"], string> = {
  safe: "bg-[#4096F7]",
  review: "bg-[#F59E0B]",
  keep: "bg-[#8A909E]",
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
    <article className="card-editorial flex flex-col overflow-hidden">
      <div className="relative h-48 bg-[#F4F5F7]">
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={item.originalFilename ?? "Screenshot thumbnail"}
            className="h-full w-full object-contain p-2"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-[#8A909E]">
            Loading preview...
          </div>
        )}
        <span className="floating-chip absolute top-3 left-3">
          <span className={`h-2 w-2 rounded-full ${DOT_COLOR[item.verdictTier]}`} />
          <span>{BADGE_LABEL[item.verdictTier]}</span>
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <div className="font-mono-tabular truncate text-[12px] text-[#8A909E]">
            {item.originalFilename ?? item.id} · {(item.byteSize / 1024).toFixed(0)} KB
          </div>
          <p className="mt-1.5 text-[15px] leading-[1.45] font-medium text-[#16181D]">
            {item.reasonLine}
          </p>
          <p className="mt-1.5 line-clamp-2 text-[12px] leading-[1.45] text-[#5B616E]">
            {item.ocrGist || "No readable text detected"}
          </p>
        </div>

        {(item.signals.dates.length > 0 ||
          item.signals.codes.length > 0 ||
          item.signals.urls.length > 0 ||
          item.signals.amounts.length > 0) && (
          <div className="flex flex-wrap gap-1.5">
            {item.signals.codes.slice(0, 2).map((c) => (
              <span
                key={`code-${c.raw}`}
                className="font-mono-tabular rounded-full bg-[rgba(64,150,247,0.1)] px-2.5 py-0.5 text-[11px] font-medium text-[#1F74D8]"
              >
                {c.kind.toUpperCase()}: {c.raw}
              </span>
            ))}
            {item.signals.dates.slice(0, 2).map((d) => (
              <span
                key={`date-${d.iso}`}
                className="font-mono-tabular rounded-full bg-[#EFEFF2] px-2.5 py-0.5 text-[11px] font-medium text-[#3A3F4B]"
              >
                Date: {d.iso}
              </span>
            ))}
            {item.signals.urls.slice(0, 2).map((u) => (
              <span
                key={`url-${u.domain}`}
                className="font-mono-tabular rounded-full bg-[rgba(245,158,11,0.12)] px-2.5 py-0.5 text-[11px] font-medium text-[#92400E]"
              >
                Link: {u.domain}
              </span>
            ))}
            {item.signals.amounts.slice(0, 2).map((a) => (
              <span
                key={`amt-${a.raw}`}
                className="font-mono-tabular rounded-full bg-[#EFEFF2] px-2.5 py-0.5 text-[11px] font-medium text-[#3A3F4B]"
              >
                {a.raw}
              </span>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={handleToggleExpand}
          className="self-start text-xs font-medium text-[#4096F7] transition hover:text-[#1F74D8]"
        >
          {expanded ? "Hide rule evidence" : "Inspect rule & OCR text"}
        </button>

        {expanded && (
          <div className="rounded-[14px] border border-[rgba(22,24,29,0.07)] bg-[#F8F9FB] p-3 text-xs text-[#5B616E]">
            <div className="font-mono-tabular">Category: {item.verdictCategory}</div>
            <div className="font-mono-tabular mt-0.5">
              OCR confidence: mean {Math.round(item.ocrMeanConf)}% · code{" "}
              {Math.round(item.ocrMinCodeConf)}%
            </div>
            {item.ruleEvidence.length > 0 && (
              <div className="mt-1.5 text-[#16181D]">
                Evidence: {item.ruleEvidence.join(", ")}
              </div>
            )}
            {fullItem && (
              <pre className="font-mono-tabular mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap rounded-[10px] border border-[rgba(22,24,29,0.06)] bg-white p-2.5 text-[11px] leading-[1.5] text-[#5B616E]">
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
              className="rounded-full bg-[#4096F7] px-3.5 py-1.5 text-xs font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition hover:bg-[#2B84EC] active:scale-[0.97]"
            >
              Move to trash
            </button>
          )}
          {item.verdictTier === "safe" && (
            <button
              type="button"
              onClick={() => onWronglyMarkedSafe(item.id)}
              className="rounded-full border border-amber-200 bg-amber-50/80 px-3.5 py-1.5 text-xs font-medium text-amber-900 transition hover:bg-amber-100/70"
            >
              Wrong call, keep this
            </button>
          )}
          {item.verdictTier === "review" && (
            <button
              type="button"
              onClick={() => onKeep(item.id)}
              className="rounded-full border border-[rgba(22,24,29,0.14)] bg-white px-3.5 py-1.5 text-xs font-medium text-[#16181D] transition hover:bg-[#F8F9FB]"
            >
              Keep
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
