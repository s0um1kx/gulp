import { useMemo, useState } from "react";
import type { ContentTag, VerdictTier } from "../../core/types.ts";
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
  const [selectedTag, setSelectedTag] = useState<ContentTag | "All">("All");

  const tagCounts = useMemo(() => {
    const map = new Map<ContentTag, number>();
    for (const item of items) {
      const tag = item.contentTag ?? "Random";
      map.set(tag, (map.get(tag) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [items]);

  const filteredItems = useMemo(() => {
    if (selectedTag === "All") return items;
    return items.filter((item) => (item.contentTag ?? "Random") === selectedTag);
  }, [items, selectedTag]);

  const visibleItems = filteredItems.slice(0, visibleLimit);

  if (items.length === 0) {
    return (
      <div className="gulp-fr items-center border-2 border-dashed border-[rgba(16,41,28,0.2)] p-12 text-center text-[15px] text-[var(--soft)] shadow-none">
        No screenshots in this pile yet.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {tagCounts.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedTag("All")}
            className={`gulp-chip cursor-pointer text-[12.5px] transition ${
              selectedTag === "All"
                ? "gulp-ring bg-white text-[var(--ink)]"
                : "bg-white/75 text-[var(--soft)] hover:bg-white"
            }`}
          >
            All ({items.length})
          </button>
          {tagCounts.map(([tag, count]) => (
            <button
              key={tag}
              type="button"
              onClick={() => setSelectedTag(tag)}
              className={`gulp-chip cursor-pointer text-[12.5px] transition ${
                selectedTag === tag
                  ? "gulp-ring bg-white text-[var(--ink)]"
                  : "bg-white/75 text-[var(--soft)] hover:bg-white"
              }`}
            >
              {tag} ({count})
            </button>
          ))}
        </div>
      )}

      {(tier === "safe" || selectedTag !== "All") && filteredItems.length > 0 && (
        <div className="gulp-fr flex-row flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <p className="m-0 text-[14.5px] text-[var(--soft)]">
            <span className="font-mono-tabular font-semibold text-[var(--ink)]">
              {filteredItems.length}
            </span>{" "}
            {selectedTag === "All" ? "screenshot" : `${selectedTag} screenshot`}
            {filteredItems.length === 1 ? "" : "s"}{" "}
            {tier === "safe"
              ? "marked Safe with plain-English proof. Trash stays reversible for 30 days."
              : "shown in this tag."}
          </p>
          <button
            type="button"
            disabled={tier === "safe" && !bulkUnlocked}
            onClick={() => onMoveToTrash(filteredItems.map((i) => i.id))}
            className={`gulp-btn ${tier === "safe" ? "gulp-btn-lily" : "gulp-btn-primary"}`}
          >
            {tier === "safe" && !bulkUnlocked
              ? "Finish 5-item gut check to bulk trash"
              : `Move ${filteredItems.length} to trash`}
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

      {filteredItems.length > visibleLimit && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
            className="gulp-btn"
          >
            Show {Math.min(PAGE_SIZE, filteredItems.length - visibleLimit)} more (
            {filteredItems.length - visibleLimit} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
