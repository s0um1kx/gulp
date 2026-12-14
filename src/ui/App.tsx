import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  computeCalibrationStats,
  loadOnboardingState,
  pickCalibrationBatch,
  saveOnboardingState,
  type OnboardingState,
} from "../app/onboarding.ts";
import { IngestionPipeline, type PipelineProgress } from "../app/pipeline.ts";
import {
  computeStorageSummary,
  moveItemsToTrash,
  purgeExpiredTrash,
  purgeItems,
  restoreItemsFromTrash,
} from "../app/trash-service.ts";
import {
  exportCopyModeGalleryChecklist,
  exportJsonReport,
  exportMarkdownReport,
} from "../core/exporter.ts";
import { IdbStorageAdapter } from "../platform/db.ts";
import { DesktopFolderAdapter } from "../platform/fs-desktop.ts";
import { WorkerOcrClient } from "../platform/ocr-client.ts";
import type { ItemProjection } from "../platform/ports.ts";
import { LandingPage } from "./components/LandingPage.tsx";
import { OnboardingGate } from "./components/OnboardingGate.tsx";
import { PileView } from "./components/PileView.tsx";
import { StorageBanner } from "./components/StorageBanner.tsx";
import { TrashView } from "./components/TrashView.tsx";
import { useAppRoute } from "./routes.ts";

const supportsDirectoryPicker =
  typeof window !== "undefined" && "showDirectoryPicker" in window;

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function App() {
  const { route, navigate } = useAppRoute();
  const storage = useMemo(() => new IdbStorageAdapter(), []);
  const folder = useMemo(
    () =>
      new DesktopFolderAdapter(async (dirId) => {
        const rec = await storage.getDirectoryHandle(dirId);
        return rec?.handle ?? null;
      }),
    [storage],
  );
  const ocr = useMemo(() => new WorkerOcrClient(), []);

  const [projections, setProjections] = useState<ItemProjection[]>([]);
  const [progress, setProgress] = useState<PipelineProgress>({
    phase: "idle",
    total: 0,
    completed: 0,
  });
  const [needsReconnectDirIds, setNeedsReconnectDirIds] = useState<string[]>([]);
  const [onboarding, setOnboarding] = useState<OnboardingState>(() => loadOnboardingState());
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [copiedToast, setCopiedToast] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderFallbackRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const refreshProjections = useCallback(async () => {
    const list = await storage.listProjections();
    setProjections(list);
  }, [storage]);

  const pipeline = useMemo(
    () =>
      new IngestionPipeline({
        storage,
        ocr,
        folder,
        onProgress: setProgress,
        onItemsUpdated: refreshProjections,
      }),
    [folder, ocr, refreshProjections, storage],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      await refreshProjections();
      const handles = await storage.listDirectoryHandles();
      const reconnectIds: string[] = [];
      for (const h of handles) {
        const perm = await folder.checkWritePermission(h.id);
        if (perm !== "granted") {
          reconnectIds.push(h.id);
        }
      }
      if (!active) return;
      setNeedsReconnectDirIds(reconnectIds);
      await purgeExpiredTrash({ storage, folder });
      await refreshProjections();
      if (reconnectIds.length === 0) {
        await pipeline.runPendingOcrQueue();
      }
    })();

    return () => {
      active = false;
      ocr.dispose();
    };
  }, [folder, ocr, pipeline, refreshProjections, storage]);

  const handlePickDesktopFolder = async () => {
    try {
      const picker = (
        window as unknown as {
          showDirectoryPicker: (opts?: { mode?: "read" | "readwrite" }) => Promise<FileSystemDirectoryHandle>;
        }
      ).showDirectoryPicker;
      const handle = await picker({ mode: "readwrite" });
      const existing = await storage.listDirectoryHandles();
      let dirId: string | null = null;
      for (const rec of existing) {
        if (await rec.handle.isSameEntry(handle)) {
          dirId = rec.id;
          break;
        }
      }
      if (!dirId) {
        dirId = crypto.randomUUID();
      }
      await storage.saveDirectoryHandle({
        id: dirId,
        name: handle.name,
        handle,
        lastGrantedAt: Date.now(),
      });
      setNeedsReconnectDirIds((prev) => prev.filter((id) => id !== dirId));
      navigate({ view: "app", tab: "safe" });
      await pipeline.ingestDesktopDirectory(dirId);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setStatusNotice(err instanceof Error ? err.message : "Could not open folder");
    }
  };

  const handleReconnectFolders = async () => {
    const remaining: string[] = [];
    for (const dirId of needsReconnectDirIds) {
      const result = await folder.ensureWritePermission(dirId);
      if (result !== "granted") remaining.push(dirId);
    }
    setNeedsReconnectDirIds(remaining);
    if (remaining.length === 0) {
      await pipeline.runPendingOcrQueue();
    }
  };

  const handleBrowserFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    navigate({ view: "app", tab: "safe" });
    await pipeline.ingestBrowserFiles(Array.from(fileList));
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (event.dataTransfer.files.length > 0) {
      navigate({ view: "app", tab: "safe" });
      await pipeline.ingestBrowserFiles(Array.from(event.dataTransfer.files));
    }
  };

  const handleMoveToTrash = async (ids: string[]) => {
    const res = await moveItemsToTrash(ids, { storage, folder });
    if (res.missingIds.length > 0) {
      setStatusNotice(
        `${res.missingIds.length} file(s) were already moved or deleted outside Gulp.`,
      );
    }
    await refreshProjections();
  };

  const handleKeepItem = async (id: string) => {
    const item = await storage.getItem(id);
    if (!item) return;
    await storage.putItem({
      ...item,
      verdictTier: "keep",
      verdictCategory: "low_confidence_keep",
      reasonLine: "Marked Keep by you",
      userFeedback: "kept",
    });
    await refreshProjections();
  };

  const handleWronglyMarkedSafe = async (id: string) => {
    const item = await storage.getItem(id);
    if (!item) return;
    await storage.putItem({
      ...item,
      verdictTier: "keep",
      verdictCategory: "low_confidence_keep",
      reasonLine: "Flagged by you as wrongly marked safe, kept",
      userFeedback: "wrongly_marked_safe",
    });
    await refreshProjections();
  };

  const handleUndoTrash = async (ids: string[]) => {
    await restoreItemsFromTrash(ids, { storage, folder });
    await refreshProjections();
  };

  const handleEmptyTrash = async (ids: string[]) => {
    await purgeItems(ids, { storage, folder });
    await refreshProjections();
  };

  const handleExport = async (kind: "md" | "json" | "copy-list") => {
    const allItems = await Promise.all(projections.map((p) => storage.getItem(p.id)));
    const valid = allItems.filter((item): item is NonNullable<typeof item> => Boolean(item));
    const now = Date.now();
    if (kind === "md") {
      downloadTextFile("gulp-report.md", exportMarkdownReport(valid, now), "text/markdown");
    } else if (kind === "json") {
      downloadTextFile("gulp-log.json", exportJsonReport(valid, now), "application/json");
    } else {
      const checklist = exportCopyModeGalleryChecklist(valid);
      await navigator.clipboard?.writeText(checklist).catch(() => undefined);
      setCopiedToast(true);
      setTimeout(() => setCopiedToast(false), 2500);
    }
  };

  const handleOnboardingDecision = (id: string, decision: "agree" | "disagree") => {
    const next: OnboardingState = {
      ...onboarding,
      decisions: { ...onboarding.decisions, [id]: decision },
    };
    setOnboarding(next);
    saveOnboardingState(next);
  };

  const handleCompleteOnboarding = () => {
    const next: OnboardingState = { ...onboarding, completed: true };
    setOnboarding(next);
    saveOnboardingState(next);
  };

  const triaged = useMemo(
    () => projections.filter((p) => p.state === "triaged"),
    [projections],
  );
  const safeItems = useMemo(() => triaged.filter((p) => p.verdictTier === "safe"), [triaged]);
  const reviewItems = useMemo(() => triaged.filter((p) => p.verdictTier === "review"), [triaged]);
  const keepItems = useMemo(() => triaged.filter((p) => p.verdictTier === "keep"), [triaged]);
  const trashedItems = useMemo(
    () => projections.filter((p) => p.state === "trashed"),
    [projections],
  );
  const failedCount = useMemo(
    () => projections.filter((p) => p.state === "failed").length,
    [projections],
  );

  const calibrationBatch = useMemo(() => pickCalibrationBatch(projections, 5), [projections]);
  const calibrationStats = useMemo(
    () => computeCalibrationStats(onboarding, calibrationBatch),
    [calibrationBatch, onboarding],
  );
  const storageSummary = useMemo(() => computeStorageSummary(projections), [projections]);
  const activeTab = route.view === "app" ? route.tab : "safe";

  return (
    <div
      className="min-h-screen bg-white text-[#16181D]"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
    >
      {/* Sticky Minimal Header (72px) */}
      <header
        className={`sticky top-0 z-40 h-[72px] transition-all duration-200 ${
          scrolled
            ? "border-b border-[rgba(22,24,29,0.07)] bg-white/82 backdrop-blur-md"
            : "border-b border-transparent bg-white/95"
        }`}
      >
        <div className="mx-auto flex h-full max-w-[1200px] items-center justify-between gap-4 px-5 sm:px-8">
          <button
            type="button"
            onClick={() => navigate({ view: "landing" })}
            className="flex cursor-pointer items-center gap-3 text-left"
          >
            <img
              src="/icon.svg"
              alt="Gulp"
              className="squircle-icon h-10 w-10 shrink-0"
            />
            <span className="heading-editorial text-[24px] leading-none">Gulp</span>
            <span className="hidden rounded-full border border-[rgba(22,24,29,0.06)] bg-[#EFEFF2] px-2.5 py-1 text-[12px] font-medium text-[#3A3F4B] sm:inline-flex">
              Local-first
            </span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {route.view === "landing" && (
              <button
                type="button"
                onClick={() => navigate({ view: "app", tab: "safe" })}
                className="btn-pill-secondary"
              >
                Open workspace
              </button>
            )}
            {supportsDirectoryPicker && (
              <button
                type="button"
                onClick={handlePickDesktopFolder}
                className="btn-pill-primary"
              >
                Pick folder
              </button>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={supportsDirectoryPicker ? "btn-pill-secondary" : "btn-pill-primary"}
            >
              Import screenshots
            </button>
            {!supportsDirectoryPicker && (
              <button
                type="button"
                onClick={() => folderFallbackRef.current?.click()}
                className="btn-pill-secondary hidden sm:inline-flex"
              >
                Import folder
              </button>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => handleBrowserFiles(e.target.files)}
          />
          <input
            ref={folderFallbackRef}
            type="file"
            multiple
            {...({ webkitdirectory: "" } as Record<string, string>)}
            className="hidden"
            onChange={(e) => handleBrowserFiles(e.target.files)}
          />
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] space-y-6 px-5 pt-6 pb-20 sm:px-8">
        {needsReconnectDirIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-amber-200 bg-amber-50/80 px-5 py-3.5 text-sm text-amber-900">
            <span>Folder write access needs re-approval after reload before trashing or restoring.</span>
            <button
              type="button"
              onClick={handleReconnectFolders}
              className="rounded-full bg-amber-500 px-4 py-1.5 text-xs font-medium text-white transition hover:bg-amber-600"
            >
              Reconnect folder
            </button>
          </div>
        )}

        {progress.phase !== "idle" && (
          <div className="rounded-[20px] border border-[rgba(64,150,247,0.22)] bg-[rgba(64,150,247,0.06)] px-5 py-3.5 text-sm text-[#1F74D8]">
            <div className="flex items-center justify-between gap-3">
              <span className="font-medium">
                {progress.phase === "scanning" && "Scanning folder..."}
                {progress.phase === "hashing" &&
                  `Pass 1 (hashes & duplicates): ${progress.completed}/${progress.total} ${progress.currentName ?? ""}`}
                {progress.phase === "ocr" &&
                  `Pass 2 (local OCR): ${progress.completed + 1}/${progress.total} ${progress.currentName ?? ""}`}
              </span>
              {progress.total > 0 && (
                <span className="font-mono-tabular text-xs text-[#1F74D8]">
                  {Math.min(100, Math.round(((progress.completed + (progress.phase === "ocr" ? 1 : 0)) / progress.total) * 100))}%
                </span>
              )}
            </div>
          </div>
        )}

        {statusNotice && (
          <div className="flex items-center justify-between gap-3 rounded-[20px] border border-[rgba(22,24,29,0.08)] bg-[#F8F9FB] px-5 py-3 text-sm text-[#16181D]">
            <span>{statusNotice}</span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="rounded-full px-3 py-1 text-xs font-medium text-[#5B616E] hover:bg-white hover:text-[#16181D]"
            >
              Dismiss
            </button>
          </div>
        )}

        {failedCount > 0 && (
          <div className="flex items-center justify-between gap-3 rounded-[20px] border border-rose-200 bg-rose-50/80 px-5 py-3 text-sm text-rose-800">
            <span>{failedCount} image(s) timed out or failed OCR.</span>
            <button
              type="button"
              onClick={() => pipeline.retryFailedItems()}
              className="rounded-full bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-rose-700"
            >
              Retry failed
            </button>
          </div>
        )}

        {route.view === "app" && (
          <>
            <StorageBanner
              summary={storageSummary}
              onCopyChecklist={() => handleExport("copy-list")}
              copiedToast={copiedToast}
            />

            <OnboardingGate
              batch={calibrationBatch}
              state={onboarding}
              stats={calibrationStats}
              onDecide={handleOnboardingDecision}
              onComplete={handleCompleteOnboarding}
            />
          </>
        )}

        {route.view === "landing" ? (
          <LandingPage
            supportsDirectoryPicker={supportsDirectoryPicker}
            dragActive={dragActive}
            indexedCount={projections.length}
            onOpenApp={() => navigate({ view: "app", tab: "safe" })}
            onPickFolder={handlePickDesktopFolder}
            onImportFiles={() => fileInputRef.current?.click()}
          />
        ) : projections.length === 0 ? (
          <div
            className={`rounded-[28px] border border-dashed bg-[#F8F9FB] p-12 text-center transition-colors ${
              dragActive ? "border-[#4096F7] bg-[rgba(64,150,247,0.06)]" : "border-[rgba(22,24,29,0.12)]"
            }`}
          >
            <h1 className="heading-editorial text-[32px] text-[#16181D]">
              Add screenshots to start triaging
            </h1>
            <p className="mx-auto mt-2 max-w-[46ch] text-[15px] leading-[1.6] text-[#5B616E]">
              Drop PNG, JPG, or WebP screenshots anywhere on this page, or choose a folder.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {supportsDirectoryPicker && (
                <button
                  type="button"
                  onClick={handlePickDesktopFolder}
                  className="btn-pill-primary"
                >
                  Pick screenshots folder
                </button>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={supportsDirectoryPicker ? "btn-pill-secondary" : "btn-pill-primary"}
              >
                Import screenshots
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <nav
                aria-label="Screenshot piles"
                className="inline-flex flex-wrap items-center gap-1 rounded-full border border-[rgba(22,24,29,0.06)] bg-[#F4F5F7] p-1.5"
              >
                {(
                  [
                    { id: "safe", label: "Safe to delete", count: safeItems.length },
                    { id: "review", label: "Review", count: reviewItems.length },
                    { id: "keep", label: "Keep", count: keepItems.length },
                    { id: "trash", label: "Trash 30d", count: trashedItems.length },
                  ] as const
                ).map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => navigate({ view: "app", tab: tab.id })}
                      className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-[14px] font-medium transition-all duration-200 ${
                        isActive
                          ? "bg-white text-[#16181D] shadow-[var(--shadow-xs)]"
                          : "text-[#5B616E] hover:text-[#16181D]"
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`font-mono-tabular rounded-full px-2 py-0.5 text-[11px] ${
                          isActive
                            ? "bg-[rgba(64,150,247,0.12)] text-[#1F74D8]"
                            : "bg-white/70 text-[#8A909E]"
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </nav>

              <button
                type="button"
                disabled={progress.phase !== "idle"}
                onClick={() => pipeline.reanalyzeAll()}
                className="btn-pill-secondary disabled:opacity-40"
              >
                {progress.phase === "ocr" ? "Scanning..." : "Re-scan text"}
              </button>
            </div>

            {activeTab === "trash" ? (
              <TrashView
                items={trashedItems}
                onUndo={handleUndoTrash}
                onEmptyTrash={handleEmptyTrash}
                onExportMarkdown={() => handleExport("md")}
                onExportJson={() => handleExport("json")}
              />
            ) : (
              <PileView
                tier={activeTab}
                items={
                  activeTab === "safe"
                    ? safeItems
                    : activeTab === "review"
                      ? reviewItems
                      : keepItems
                }
                storage={storage}
                bulkUnlocked={onboarding.completed || calibrationBatch.length === 0}
                onMoveToTrash={handleMoveToTrash}
                onKeep={handleKeepItem}
                onWronglyMarkedSafe={handleWronglyMarkedSafe}
              />
            )}
          </div>
        )}
      </main>

      <footer className="border-t border-[rgba(22,24,29,0.07)] bg-white">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-5 py-8 text-[13px] text-[#8A909E] sm:px-8">
          <div className="flex items-center gap-2.5">
            <span className="heading-editorial text-[18px] text-[#16181D]">Gulp</span>
            <span>Zero network calls for your screenshots.</span>
          </div>
          <span>Local .gulp-trash recovery keeps confirmed files for 30 days.</span>
        </div>
      </footer>
    </div>
  );
}
