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
      <div className="rounded-2xl border border-dashed border-slate-800 p-10 text-center text-sm text-slate-400">
        No screenshots in this pile yet.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {tier === "safe" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3">
          <p className="text-sm text-slate-300">
            {items.length} screenshot{items.length === 1 ? "" : "s"} marked Safe with explicit
            reasons. Moving to trash is reversible for 30 days.
          </p>
          <button
            type="button"
            disabled={!bulkUnlocked}
            onClick={() => onMoveToTrash(items.map((i) => i.id))}
            className="rounded-lg bg-rose-500 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {bulkUnlocked
              ? `Move all ${items.length} Safe to trash`
              : "Finish 5-item trust check to bulk trash"}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
            className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800"
          >
            Show {Math.min(PAGE_SIZE, items.length - visibleLimit)} more (
            {items.length - visibleLimit} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
