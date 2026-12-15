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
import type { VerdictTier } from "../core/types.ts";
import { IdbStorageAdapter } from "../platform/db.ts";
import { DesktopFolderAdapter } from "../platform/fs-desktop.ts";
import { WorkerOcrClient } from "../platform/ocr-client.ts";
import type { ItemProjection } from "../platform/ports.ts";
import {
  getCurrentUser,
  logoutUser,
  syncWithServer,
  type AuthUser,
} from "../platform/sync-client.ts";
import { AuthModal } from "./components/AuthModal.tsx";
import { CanvasView } from "./components/CanvasView.tsx";
import { GulpLogo } from "./components/GulpLogo.tsx";
import { ImportView } from "./components/ImportView.tsx";
import { LandingPage } from "./components/LandingPage.tsx";
import { OnboardingGate } from "./components/OnboardingGate.tsx";
import { PileView } from "./components/PileView.tsx";
import { ScanningView } from "./components/ScanningView.tsx";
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

const TIER_REASON_OVERRIDE: Record<VerdictTier, string> = {
  safe: "Marked Safe to delete by you",
  review: "Moved to Review by you",
  keep: "Marked Keep by you",
};

const TIER_CATEGORY_OVERRIDE: Record<VerdictTier, ItemProjection["verdictCategory"]> = {
  safe: "expired_promo",
  review: "stale_capture_review",
  keep: "low_confidence_keep",
};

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
  const [dragActive, setDragActive] = useState(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderFallbackRef = useRef<HTMLInputElement | null>(null);

  const refreshProjections = useCallback(async () => {
    const list = await storage.listProjections();
    setProjections(list);
  }, [storage]);

  const runSync = useCallback(async () => {
    setSyncing(true);
    try {
      await syncWithServer(storage);
      await refreshProjections();
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  }, [refreshProjections, storage]);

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
      const me = await getCurrentUser();
      if (!active || !me) return;
      setCurrentUser(me);
      await runSync();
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
      navigate({ view: "app", tab: "canvas" });
      await pipeline.ingestDesktopDirectory(dirId);
      if (currentUser) await runSync();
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
    navigate({ view: "app", tab: "canvas" });
    await pipeline.ingestBrowserFiles(Array.from(fileList));
    if (currentUser) await runSync();
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (event.dataTransfer.files.length > 0) {
      navigate({ view: "app", tab: "canvas" });
      await pipeline.ingestBrowserFiles(Array.from(event.dataTransfer.files));
      if (currentUser) await runSync();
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
    if (currentUser) await runSync();
  };

  const handleSetTier = async (id: string, tier: VerdictTier) => {
    const item = await storage.getItem(id);
    if (!item || item.verdictTier === tier) return;
    await storage.putItem({
      ...item,
      updatedAt: Date.now(),
      verdictTier: tier,
      verdictCategory: TIER_CATEGORY_OVERRIDE[tier],
      reasonLine: TIER_REASON_OVERRIDE[tier],
      userFeedback: tier === "keep" ? "kept" : item.userFeedback,
    });
    await refreshProjections();
    if (currentUser) await runSync();
  };

  const handleWronglyMarkedSafe = async (id: string) => {
    const item = await storage.getItem(id);
    if (!item) return;
    await storage.putItem({
      ...item,
      updatedAt: Date.now(),
      verdictTier: "keep",
      verdictCategory: "low_confidence_keep",
      reasonLine: "Flagged by you as wrongly marked safe, kept",
      userFeedback: "wrongly_marked_safe",
    });
    await refreshProjections();
    if (currentUser) await runSync();
  };

  const handleUndoTrash = async (ids: string[]) => {
    await restoreItemsFromTrash(ids, { storage, folder });
    await refreshProjections();
    if (currentUser) await runSync();
  };

  const handleEmptyTrash = async (ids: string[]) => {
    await purgeItems(ids, { storage, folder });
    await refreshProjections();
    if (currentUser) await runSync();
  };

  const handleAuthenticated = async (user: AuthUser) => {
    setCurrentUser(user);
    setAuthOpen(false);
    navigate({ view: "app", tab: "canvas" });
    await runSync();
  };

  const handleSignOut = async () => {
    await logoutUser();
    setCurrentUser(null);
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
  const activeTab = route.view === "app" ? route.tab : "canvas";
  const isCardsMode = activeTab === "safe" || activeTab === "review" || activeTab === "keep";

  return (
    <div
      className="min-h-screen text-[var(--ink)]"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
    >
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

      {route.view === "landing" ? (
        <LandingPage
          supportsDirectoryPicker={supportsDirectoryPicker}
          dragActive={dragActive}
          indexedCount={projections.length}
          userEmail={currentUser?.email ?? null}
          onOpenApp={() => navigate({ view: "app", tab: "canvas" })}
          onOpenAuth={() => (currentUser ? navigate({ view: "app", tab: "canvas" }) : setAuthOpen(true))}
          onPickFolder={handlePickDesktopFolder}
          onImportFiles={() => fileInputRef.current?.click()}
        />
      ) : (
        <div className="gulp-canvas-bg min-h-screen">
          <div className="mx-auto flex min-h-screen w-full max-w-[1280px] flex-col px-5 pt-5 pb-10 sm:px-10 sm:pt-7">
            <header className="grid grid-cols-1 items-center gap-4 md:grid-cols-[1fr_auto_1fr]">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => navigate({ view: "landing" })}
                  className="cursor-pointer border-0 bg-transparent p-0 text-left"
                >
                  <GulpLogo />
                </button>

                <div className="flex items-center gap-2 md:hidden">
                  <button
                    type="button"
                    onClick={() => (currentUser ? runSync() : setAuthOpen(true))}
                    className="gulp-btn gulp-btn-sm bg-white/80"
                  >
                    {currentUser ? (syncing ? "Syncing..." : "Sync") : "Sign in"}
                  </button>
                  <button
                    type="button"
                    onClick={
                      supportsDirectoryPicker
                        ? handlePickDesktopFolder
                        : () => fileInputRef.current?.click()
                    }
                    className="gulp-btn gulp-btn-sm bg-white/80"
                  >
                    + Add
                  </button>
                </div>
              </div>

              <nav aria-label="Workspace mode" className="gulp-tabs w-full justify-center md:w-auto">
                <button
                  type="button"
                  onClick={() => navigate({ view: "app", tab: "safe" })}
                  className={`gulp-tab flex-1 md:flex-initial ${isCardsMode ? "gulp-tab-on" : ""}`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-[18px] w-[18px] fill-none stroke-current"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="4" y="5" width="16" height="12" rx="2" />
                    <path d="M8 21h8" />
                  </svg>
                  <span>Cards</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigate({ view: "app", tab: "canvas" })}
                  className={`gulp-tab flex-1 md:flex-initial ${
                    activeTab === "canvas" ? "gulp-tab-on" : ""
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-[18px] w-[18px] fill-none stroke-current"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="3" y="3" width="14" height="14" rx="2" />
                    <path d="M13 13l7 3-3 1-1 3z" />
                  </svg>
                  <span>Canvas</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigate({ view: "app", tab: "trash" })}
                  className={`gulp-tab flex-1 md:flex-initial ${
                    activeTab === "trash" ? "gulp-tab-on" : ""
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-[18px] w-[18px] fill-none stroke-current"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13" />
                  </svg>
                  <span>Trash{trashedItems.length > 0 ? ` (${trashedItems.length})` : ""}</span>
                </button>
              </nav>

              <div className="hidden items-center justify-end gap-2 md:flex">
                {currentUser ? (
                  <>
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={runSync}
                      className="gulp-btn gulp-btn-sm bg-white/80"
                      title={`Signed in as ${currentUser.email}`}
                    >
                      {syncing ? "Syncing..." : `Sync (${currentUser.email.split("@")[0]})`}
                    </button>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="gulp-btn gulp-btn-sm bg-white/80"
                    >
                      Sign out
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAuthOpen(true)}
                    className="gulp-btn gulp-btn-sm bg-white/80"
                  >
                    Sign in
                  </button>
                )}
                {supportsDirectoryPicker ? (
                  <button
                    type="button"
                    onClick={handlePickDesktopFolder}
                    className="gulp-btn gulp-btn-sm bg-white/80"
                  >
                    Pick folder
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="gulp-btn gulp-btn-sm bg-white/80"
                  >
                    + Add
                  </button>
                )}
              </div>
            </header>

            <main className="mt-3 flex-1 space-y-3.5 sm:mt-4">
              {needsReconnectDirIds.length > 0 && (
                <div className="gulp-fr flex-row flex-wrap items-center justify-between gap-3 border-2 border-[var(--amber)] bg-[var(--tint-review)] px-5 py-3.5 text-sm">
                  <span className="font-medium">
                    Folder write access needs re-approval after reload before trashing or restoring.
                  </span>
                  <button
                    type="button"
                    onClick={handleReconnectFolders}
                    className="gulp-btn gulp-btn-primary gulp-btn-sm"
                  >
                    Reconnect folder
                  </button>
                </div>
              )}

              {statusNotice && (
                <div className="gulp-fr flex-row items-center justify-between gap-3 px-5 py-3 text-sm">
                  <span>{statusNotice}</span>
                  <button
                    type="button"
                    onClick={() => setStatusNotice(null)}
                    className="gulp-btn gulp-btn-sm"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {failedCount > 0 && (
                <div className="gulp-fr flex-row items-center justify-between gap-3 bg-[var(--tint-review)] px-5 py-3 text-sm">
                  <span className="font-medium">{failedCount} image(s) timed out or failed OCR.</span>
                  <button
                    type="button"
                    onClick={() => pipeline.retryFailedItems()}
                    className="gulp-btn gulp-btn-primary gulp-btn-sm"
                  >
                    Retry failed
                  </button>
                </div>
              )}

              {progress.phase !== "idle" ? (
                <ScanningView progress={progress} projections={projections} />
              ) : projections.length === 0 ? (
                <ImportView
                  supportsDirectoryPicker={supportsDirectoryPicker}
                  dragActive={dragActive}
                  indexedCount={0}
                  onOpenApp={() => navigate({ view: "app", tab: "canvas" })}
                  onPickFolder={handlePickDesktopFolder}
                  onImportFiles={() => fileInputRef.current?.click()}
                />
              ) : (
                <div className="space-y-3.5">
                  {activeTab !== "trash" && (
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
                        storage={storage}
                        onDecide={handleOnboardingDecision}
                        onComplete={handleCompleteOnboarding}
                      />
                    </>
                  )}

                  {activeTab === "canvas" ? (
                    <CanvasView
                      safeItems={safeItems}
                      reviewItems={reviewItems}
                      keepItems={keepItems}
                      storage={storage}
                      bulkUnlocked={onboarding.completed || calibrationBatch.length === 0}
                      onMoveToTrash={handleMoveToTrash}
                      onSetTier={handleSetTier}
                      onWronglyMarkedSafe={handleWronglyMarkedSafe}
                      onOpenPileCards={(tier) => navigate({ view: "app", tab: tier })}
                    />
                  ) : activeTab === "trash" ? (
                    <TrashView
                      items={trashedItems}
                      summary={storageSummary}
                      copiedToast={copiedToast}
                      onUndo={handleUndoTrash}
                      onEmptyTrash={handleEmptyTrash}
                      onCopyChecklist={() => handleExport("copy-list")}
                      onExportMarkdown={() => handleExport("md")}
                      onExportJson={() => handleExport("json")}
                    />
                  ) : (
                    <div className="space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {(
                            [
                              {
                                id: "safe",
                                label: "Safe to delete",
                                count: safeItems.length,
                                chip: "gulp-chip-safe",
                              },
                              {
                                id: "review",
                                label: "Review",
                                count: reviewItems.length,
                                chip: "gulp-chip-review",
                              },
                              {
                                id: "keep",
                                label: "Keep",
                                count: keepItems.length,
                                chip: "gulp-chip-keep",
                              },
                            ] as const
                          ).map((pile) => {
                            const selected = activeTab === pile.id;
                            return (
                              <button
                                key={pile.id}
                                type="button"
                                onClick={() => navigate({ view: "app", tab: pile.id })}
                                className={`gulp-chip cursor-pointer transition ${
                                  selected
                                    ? `${pile.chip} gulp-ring`
                                    : "bg-white/80 text-[var(--soft)] hover:bg-white hover:text-[var(--ink)]"
                                }`}
                              >
                                {pile.label}: {pile.count}
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {!supportsDirectoryPicker && (
                            <button
                              type="button"
                              onClick={() => folderFallbackRef.current?.click()}
                              className="gulp-btn gulp-btn-sm bg-white/80"
                            >
                              Import folder
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await pipeline.reanalyzeAll();
                              if (currentUser) await runSync();
                            }}
                            className="gulp-btn gulp-btn-sm bg-white/80"
                          >
                            Re-scan text
                          </button>
                        </div>
                      </div>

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
                        onKeep={(id) => handleSetTier(id, "keep")}
                        onWronglyMarkedSafe={handleWronglyMarkedSafe}
                      />
                    </div>
                  )}
                </div>
              )}
            </main>
          </div>
        </div>
      )}
      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
