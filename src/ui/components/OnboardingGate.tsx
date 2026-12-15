import { useEffect, useState } from "react";
import type { OnboardingState } from "../../app/onboarding.ts";
import type { ItemProjection, StoragePort } from "../../platform/ports.ts";

interface OnboardingGateProps {
  batch: ItemProjection[];
  state: OnboardingState;
  stats: { total: number; answered: number; agreed: number; readyToUnlock: boolean };
  storage: StoragePort;
  onDecide: (id: string, decision: "agree" | "disagree") => void;
  onComplete: () => void;
}

const TIER_LABEL: Record<ItemProjection["verdictTier"], string> = {
  safe: "Safe to delete",
  review: "Review",
  keep: "Keep",
};

const TIER_CHIP: Record<ItemProjection["verdictTier"], string> = {
  safe: "gulp-chip-safe",
  review: "gulp-chip-review",
  keep: "gulp-chip-keep",
};

const TIER_TINT: Record<ItemProjection["verdictTier"], string> = {
  safe: "gulp-tp-safe",
  review: "gulp-tp-review",
  keep: "gulp-tp-keep",
};

export function OnboardingGate({
  batch,
  state,
  stats,
  storage,
  onDecide,
  onComplete,
}: OnboardingGateProps) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState(false);

  const safeIdx = batch.length > 0 ? Math.min(activeIdx, batch.length - 1) : 0;
  const activeItem = batch[safeIdx];

  useEffect(() => {
    if (!activeItem) {
      setThumbUrl(null);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    storage.getThumbnail(activeItem.id).then((blob) => {
      if (!active || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setThumbUrl(objectUrl);
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [activeItem, storage]);

  if (state.completed || batch.length === 0 || !activeItem) return null;

  const decision = state.decisions[activeItem.id];

  const handleVote = (vote: "agree" | "disagree") => {
    onDecide(activeItem.id, vote);
    // Advance automatically to the next unanswered item so 5 checks take 5 taps
    const nextUnanswered = batch.findIndex(
      (item, idx) => idx > safeIdx && !state.decisions[item.id] && item.id !== activeItem.id,
    );
    if (nextUnanswered >= 0) {
      setActiveIdx(nextUnanswered);
    } else if (safeIdx + 1 < batch.length) {
      setActiveIdx(safeIdx + 1);
    }
  };

  if (collapsed) {
    return (
      <div className="gulp-fr flex-row flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-[14px]">
          <span className="font-display font-bold">Quick gut check</span>
          <span className="gulp-chip gulp-chip-neutral font-mono-tabular text-[12.5px]">
            {stats.answered}/{stats.total} reviewed
          </span>
        </div>
        <div className="flex items-center gap-2">
          {stats.readyToUnlock && (
            <button
              type="button"
              onClick={onComplete}
              className="gulp-btn gulp-btn-lily gulp-btn-sm"
            >
              Unlock bulk cleanup ({stats.agreed}/{stats.total})
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="gulp-btn gulp-btn-sm"
          >
            Resume
          </button>
        </div>
      </div>
    );
  }

  return (
    <section className="gulp-fr p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display m-0 text-[18px] font-extrabold tracking-[-0.03em] sm:text-[20px]">
            Quick gut check
          </h2>
          <span className="gulp-chip gulp-chip-neutral font-mono-tabular text-[12.5px]">
            {stats.answered}/{stats.total} reviewed
          </span>
          <span className="hidden text-[13px] text-[var(--soft)] sm:inline">
            Agreed {stats.agreed}/{stats.answered}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {batch.length > 1 && (
            <div className="flex items-center gap-1 text-[12px] text-[var(--soft)]">
              <button
                type="button"
                onClick={() => setActiveIdx((safeIdx - 1 + batch.length) % batch.length)}
                aria-label="Previous sample"
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[var(--pill-bg)] text-[var(--ink)] hover:opacity-80"
              >
                &lsaquo;
              </button>
              <span className="font-mono-tabular px-1">
                {safeIdx + 1}/{batch.length}
              </span>
              <button
                type="button"
                onClick={() => setActiveIdx((safeIdx + 1) % batch.length)}
                aria-label="Next sample"
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[var(--pill-bg)] text-[var(--ink)] hover:opacity-80"
              >
                &rsaquo;
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="gulp-btn gulp-btn-sm text-[12.5px]"
          >
            Minimize
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={() => thumbUrl && setZoomed(true)}
          title={thumbUrl ? "Tap to preview larger" : undefined}
          className={`gulp-tp h-[116px] w-full shrink-0 cursor-pointer p-2 sm:h-[96px] sm:w-[144px] ${
            TIER_TINT[activeItem.verdictTier]
          }`}
        >
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={activeItem.originalFilename ?? "Sample screenshot"}
              className="h-full w-full rounded-[10px] object-contain"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-[11px] text-[var(--soft)]">
              Loading...
            </div>
          )}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`gulp-chip text-[12px] ${TIER_CHIP[activeItem.verdictTier]}`}>
              {TIER_LABEL[activeItem.verdictTier]}
            </span>
            <span className="gulp-chip gulp-chip-neutral text-[11.5px]">
              {activeItem.contentTag ?? "Random"}
            </span>
            <span className="truncate text-[14px] font-semibold text-[var(--ink)]">
              {activeItem.originalFilename ?? activeItem.id}
            </span>
          </div>
          <p className="mt-1 text-[13.5px] leading-[1.35] text-[var(--ink)]">
            {activeItem.reasonLine}
          </p>
          {activeItem.ocrGist && (
            <p className="mt-0.5 truncate text-[12px] text-[var(--soft)]">
              {activeItem.ocrGist}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleVote("agree")}
            className={`gulp-btn gulp-btn-sm flex-1 sm:flex-initial ${
              decision === "agree" ? "gulp-btn-primary" : ""
            }`}
          >
            Agree
          </button>
          <button
            type="button"
            onClick={() => handleVote("disagree")}
            className={`gulp-btn gulp-btn-sm flex-1 sm:flex-initial ${
              decision === "disagree"
                ? "border-[var(--amber)] bg-[var(--amber)] text-[var(--ink)]"
                : ""
            }`}
          >
            Disagree
          </button>
          {stats.readyToUnlock && (
            <button
              type="button"
              onClick={onComplete}
              className="gulp-btn gulp-btn-lily gulp-btn-sm w-full sm:w-auto"
            >
              Unlock ({stats.agreed}/{stats.total})
            </button>
          )}
        </div>
      </div>

      {zoomed && thumbUrl && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomed(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="gulp-fr max-h-[90vh] w-full max-w-2xl p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[14px] font-semibold">
                {activeItem.originalFilename ?? activeItem.id}
              </span>
              <button
                type="button"
                onClick={() => setZoomed(false)}
                className="gulp-btn gulp-btn-sm"
              >
                Close
              </button>
            </div>
            <img
              src={thumbUrl}
              alt={activeItem.originalFilename ?? "Screenshot preview"}
              className="max-h-[75vh] w-full rounded-[14px] bg-[var(--mist)] object-contain p-2"
            />
          </div>
        </div>
      )}
    </section>
  );
}
