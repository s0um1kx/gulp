import { useEffect, useState, type DragEvent } from "react";
import type { VerdictTier } from "../../core/types.ts";
import type { ItemProjection, StoragePort } from "../../platform/ports.ts";

interface CanvasViewProps {
  safeItems: ItemProjection[];
  reviewItems: ItemProjection[];
  keepItems: ItemProjection[];
  storage: StoragePort;
  bulkUnlocked: boolean;
  onMoveToTrash: (ids: string[]) => void;
  onSetTier: (id: string, tier: VerdictTier) => void;
  onWronglyMarkedSafe: (id: string) => void;
  onOpenPileCards: (tier: VerdictTier) => void;
}

const PILE_META: Record<
  VerdictTier,
  {
    label: string;
    chipClass: string;
    tintClass: string;
    desktopOffsetClass: string;
  }
> = {
  safe: {
    label: "Safe to delete",
    chipClass: "gulp-chip-safe",
    tintClass: "gulp-tp-safe",
    desktopOffsetClass: "lg:mt-3",
  },
  review: {
    label: "Review",
    chipClass: "gulp-chip-review",
    tintClass: "gulp-tp-review",
    desktopOffsetClass: "lg:mt-0",
  },
  keep: {
    label: "Keep",
    chipClass: "gulp-chip-keep",
    tintClass: "gulp-tp-keep",
    desktopOffsetClass: "lg:mt-6",
  },
};

function StackPreview({
  item,
  storage,
  tintClass,
  onZoom,
}: {
  item: ItemProjection | undefined;
  storage: StoragePort;
  tintClass: string;
  onZoom: (url: string, title: string) => void;
}) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!item) {
      setThumbUrl(null);
      return;
    }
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
  }, [item, storage]);

  return (
    <div
      onClick={(e) => {
        if (!thumbUrl || !item) return;
        e.stopPropagation();
        onZoom(thumbUrl, item.originalFilename ?? item.id);
      }}
      title={thumbUrl ? "Click to enlarge screenshot" : undefined}
      className={`gulp-tp h-[190px] sm:h-[205px] ${tintClass} ${thumbUrl ? "cursor-zoom-in" : ""}`}
    >
      {thumbUrl && item ? (
        <img
          src={thumbUrl}
          alt={item.originalFilename ?? "Screenshot preview"}
          className="h-full w-full rounded-[10px] object-contain"
        />
      ) : (
        <>
          <i />
          <i />
        </>
      )}
    </div>
  );
}

export function CanvasView({
  safeItems,
  reviewItems,
  keepItems,
  storage,
  bulkUnlocked,
  onMoveToTrash,
  onSetTier,
  onWronglyMarkedSafe,
  onOpenPileCards,
}: CanvasViewProps) {
  const [selectedTier, setSelectedTier] = useState<VerdictTier>(() =>
    reviewItems.length > 0 ? "review" : safeItems.length > 0 ? "safe" : "keep",
  );
  const [pileIndex, setPileIndex] = useState<Record<VerdictTier, number>>({
    safe: 0,
    review: 0,
    keep: 0,
  });
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [dropTargetTier, setDropTargetTier] = useState<VerdictTier | null>(null);
  const [zoomedPreview, setZoomedPreview] = useState<{ url: string; title: string } | null>(null);

  const piles: Record<VerdictTier, ItemProjection[]> = {
    safe: safeItems,
    review: reviewItems,
    keep: keepItems,
  };

  const stepIndex = (tier: VerdictTier, delta: number) => {
    const count = piles[tier].length;
    if (count <= 1) return;
    setPileIndex((prev) => ({
      ...prev,
      [tier]: (prev[tier] + delta + count) % count,
    }));
  };

  const handleDragStart = (e: DragEvent<HTMLDivElement>, id: string) => {
    setDraggingItemId(id);
    e.dataTransfer.setData("text/plain", id);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDropOnPile = (e: DragEvent<HTMLDivElement>, targetTier: VerdictTier) => {
    e.preventDefault();
    const droppedId = e.dataTransfer.getData("text/plain") || draggingItemId;
    setDropTargetTier(null);
    setDraggingItemId(null);
    if (!droppedId) return;
    onSetTier(droppedId, targetTier);
    setSelectedTier(targetTier);
  };

  return (
    <div className="flex flex-col gap-4 pt-1">
      {/* Mobile pile switcher eliminates vertical stacking scroll across 3 decks */}
      <div className="flex items-center justify-center gap-1.5 lg:hidden">
        {(["safe", "review", "keep"] as const).map((tier) => {
          const meta = PILE_META[tier];
          const active = selectedTier === tier;
          return (
            <button
              key={tier}
              type="button"
              onClick={() => setSelectedTier(tier)}
              className={`gulp-chip cursor-pointer text-[12.5px] transition ${
                active
                  ? `${meta.chipClass} gulp-ring`
                  : "bg-white/85 text-[var(--soft)] hover:bg-white"
              }`}
            >
              {tier === "safe" ? "Safe" : meta.label}: {piles[tier].length}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-6 lg:grid lg:grid-cols-3 lg:items-start lg:gap-8">
        {(["safe", "review", "keep"] as const).map((tier) => {
          const items = piles[tier];
          const meta = PILE_META[tier];
          const safeIdx = items.length > 0 ? pileIndex[tier] % items.length : 0;
          const activeItem = items[safeIdx];
          const isSelected = selectedTier === tier;
          const isDropTarget = dropTargetTier === tier;

          return (
            <div
              key={tier}
              onDragOver={(e) => {
                e.preventDefault();
                if (dropTargetTier !== tier) setDropTargetTier(tier);
              }}
              onDragLeave={() => {
                if (dropTargetTier === tier) setDropTargetTier(null);
              }}
              onDrop={(e) => handleDropOnPile(e, tier)}
              className={`${
                isSelected ? "flex" : "hidden lg:flex"
              } mx-auto w-full max-w-[330px] flex-col gap-1.5 transition-transform ${
                meta.desktopOffsetClass
              } ${isDropTarget ? "scale-[1.02]" : ""}`}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onOpenPileCards(tier)}
                  className={`gulp-chip cursor-pointer transition hover:opacity-90 ${meta.chipClass}`}
                  title={`Open all ${meta.label} cards`}
                >
                  {meta.label}: {items.length}
                </button>

                {items.length > 1 && (
                  <div className="flex items-center gap-1 text-[12px] font-medium text-[var(--soft)]">
                    <button
                      type="button"
                      onClick={() => stepIndex(tier, -1)}
                      aria-label={`Previous ${meta.label} card`}
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/80 text-[var(--ink)] hover:bg-white"
                    >
                      &lsaquo;
                    </button>
                    <span className="font-mono-tabular px-1">
                      {safeIdx + 1}/{items.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepIndex(tier, 1)}
                      aria-label={`Next ${meta.label} card`}
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/80 text-[var(--ink)] hover:bg-white"
                    >
                      &rsaquo;
                    </button>
                  </div>
                )}
              </div>

              <div className="gulp-stack">
                {items.length > 2 && (
                  <div
                    className="gulp-bk"
                    style={{
                      transform: tier === "review" ? "rotate(4deg)" : "rotate(-5deg)",
                    }}
                  />
                )}
                {items.length > 1 && (
                  <div
                    className="gulp-bk"
                    style={{
                      transform: tier === "review" ? "rotate(-3deg)" : "rotate(3deg)",
                    }}
                  />
                )}

                {activeItem ? (
                  <div
                    role="button"
                    tabIndex={0}
                    draggable
                    onDragStart={(e) => handleDragStart(e, activeItem.id)}
                    onDragEnd={() => {
                      setDraggingItemId(null);
                      setDropTargetTier(null);
                    }}
                    onClick={() => setSelectedTier(tier)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedTier(tier);
                      }
                    }}
                    className={`gulp-fr cursor-grab active:cursor-grabbing ${
                      isSelected || isDropTarget ? "gulp-ring" : ""
                    }`}
                  >
                    {(isSelected || isDropTarget) && (
                      <>
                        <span className="gulp-hd" style={{ top: -10, left: -10 }} />
                        <span className="gulp-hd" style={{ top: -10, right: -10 }} />
                        <span className="gulp-hd" style={{ bottom: -10, left: -10 }} />
                        <span className="gulp-hd" style={{ bottom: -10, right: -10 }} />
                      </>
                    )}

                    <StackPreview
                      item={activeItem}
                      storage={storage}
                      tintClass={meta.tintClass}
                      onZoom={(url, title) => setZoomedPreview({ url, title })}
                    />

                    <div className="flex items-center justify-between gap-2 px-1">
                      <b className="truncate text-[15px] font-semibold text-[var(--ink)]">
                        {activeItem.originalFilename ?? activeItem.id}
                      </b>
                      <span className="gulp-chip gulp-chip-neutral shrink-0 px-2.5 py-0.5 text-[11.5px]">
                        {activeItem.contentTag ?? "Random"}
                      </span>
                    </div>
                    <p className="m-0 line-clamp-2 px-1 text-[13.5px] leading-[1.38] text-[var(--soft)]">
                      {activeItem.reasonLine}
                    </p>

                    {tier === "review" && (
                      <div className="mt-1 grid grid-cols-[1fr_1.5fr] gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSetTier(activeItem.id, "keep");
                          }}
                          className="gulp-btn gulp-btn-sm"
                        >
                          Keep
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onMoveToTrash([activeItem.id]);
                          }}
                          className="gulp-btn gulp-btn-primary gulp-btn-sm"
                        >
                          Move to trash
                        </button>
                      </div>
                    )}

                    {tier === "safe" && isSelected && (
                      <div className="mt-1 grid grid-cols-[1fr_1.3fr] gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onWronglyMarkedSafe(activeItem.id);
                          }}
                          className="gulp-btn gulp-btn-sm text-[13px]"
                        >
                          Wrong call
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onMoveToTrash([activeItem.id]);
                          }}
                          className="gulp-btn gulp-btn-primary gulp-btn-sm text-[13px]"
                        >
                          Trash this
                        </button>
                      </div>
                    )}

                    {tier === "keep" && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenPileCards("keep");
                        }}
                        className="gulp-btn gulp-btn-sm mt-1 w-full text-[13px]"
                      >
                        Browse all {items.length} Keep cards
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    className={`gulp-fr items-center justify-center border-2 border-dashed py-12 text-center ${
                      isDropTarget
                        ? "gulp-ring border-[var(--ink)]"
                        : "border-[rgba(16,41,28,0.2)] shadow-none"
                    }`}
                  >
                    <p className="m-0 text-[14px] text-[var(--soft)]">
                      No screenshots in {meta.label}. Drop a card here to move it.
                    </p>
                  </div>
                )}
              </div>

              {tier === "safe" && safeItems.length > 0 && (
                <div className="mt-2 flex flex-col items-center gap-1">
                  <button
                    type="button"
                    disabled={!bulkUnlocked}
                    onClick={() => onMoveToTrash(safeItems.map((i) => i.id))}
                    className="gulp-btn gulp-btn-lily gulp-btn-sm"
                  >
                    {bulkUnlocked
                      ? `Move ${safeItems.length} to trash`
                      : "Finish gut check to bulk trash"}
                  </button>
                  <p className="m-0 text-center text-[13px] text-[var(--soft)]">
                    30 days left to recover
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="mt-2 text-center text-[13px] text-[var(--soft)]">
        Tap any screenshot to zoom, or drag a card between stacks on desktop.
      </p>

      {zoomedPreview && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomedPreview(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="gulp-fr max-h-[90vh] w-full max-w-3xl p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[14px] font-semibold">{zoomedPreview.title}</span>
              <button
                type="button"
                onClick={() => setZoomedPreview(null)}
                className="gulp-btn gulp-btn-sm"
              >
                Close
              </button>
            </div>
            <img
              src={zoomedPreview.url}
              alt={zoomedPreview.title}
              className="max-h-[75vh] w-full rounded-[14px] bg-[var(--mist)] object-contain p-2"
            />
          </div>
        </div>
      )}
    </div>
  );
}
