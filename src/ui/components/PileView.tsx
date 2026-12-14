import { useState } from "react";
import type { VerdictTier } from "../../core/types.ts";
import type { ItemProjection, StoragePort } from "../../platform/ports.ts";
import { VerdictCard } from "./VerdictCard.tsx";

interface PileViewProps {
  tier: VerdictTier;
  items: ItemProjection[];
  storage: StoragePort;
  bulkUnlocked: boolean;
  onMoveToTrash: (ids: string[]) => void;
  onKeep: (id: string) => void;
  onWronglyMarkedSafe: (id: string) => void;
}

const PAGE_SIZE = 48;

export function PileView({
  tier,
  items,
  storage,
  bulkUnlocked,
  onMoveToTrash,
  onKeep,
  onWronglyMarkedSafe,
}: PileViewProps) {
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const visibleItems = items.slice(0, visibleLimit);

  if (items.length === 0) {
    return (
      <div className="gulp-fr items-center border-2 border-dashed border-[rgba(16,41,28,0.2)] p-12 text-center text-[15px] text-[var(--soft)] shadow-none">
        No screenshots in this pile yet.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {tier === "safe" && (
        <div className="gulp-fr flex-row flex-wrap items-center justify-between gap-4 px-5 py-4">
          <p className="m-0 text-[15px] text-[var(--soft)]">
            <span className="font-mono-tabular font-semibold text-[var(--ink)]">{items.length}</span>{" "}
            screenshot{items.length === 1 ? "" : "s"} marked Safe with plain-English proof. Moving
            to trash stays reversible for 30 days.
          </p>
          <button
            type="button"
            disabled={!bulkUnlocked}
            onClick={() => onMoveToTrash(items.map((i) => i.id))}
            className="gulp-btn gulp-btn-lily"
          >
            {bulkUnlocked
              ? `Move ${items.length} to trash`
              : "Finish 5-item gut check to bulk trash"}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {visibleItems.map((item) => (
          <VerdictCard
            key={item.id}
            item={item}
            storage={storage}
            onMoveToTrash={(id) => onMoveToTrash([id])}
            onKeep={onKeep}
            onWronglyMarkedSafe={onWronglyMarkedSafe}
          />
        ))}
      </div>

      {items.length > visibleLimit && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
            className="gulp-btn"
          >
            Show {Math.min(PAGE_SIZE, items.length - visibleLimit)} more (
            {items.length - visibleLimit} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
