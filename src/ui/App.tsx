import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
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
import { OnboardingGate } from "./components/OnboardingGate.tsx";
import { PileView } from "./components/PileView.tsx";
import { StorageBanner } from "./components/StorageBanner.tsx";
import { TrashView } from "./components/TrashView.tsx";

type ActiveTab = VerdictTier | "trash";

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

interface DraggableStickerProps {
  label: string;
}

function DraggableBookmarkSticker({ label }: DraggableStickerProps) {
  const [offset, setOffset] = useState({ x: 0, y: 0, rotate: -4 });
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    startRef.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
    setDragging(true);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging || !startRef.current) return;
    const dx = Math.max(-72, Math.min(72, e.clientX - startRef.current.x));
    const dy = Math.max(-56, Math.min(56, e.clientY - startRef.current.y));
    setOffset({ x: dx, y: dy, rotate: dx * 0.14 - 4 });
  };

  const handlePointerUp = () => {
    setDragging(false);
    startRef.current = null;
    setOffset({ x: 0, y: 0, rotate: -4 });
  };

  return (
    <div
      role="presentation"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      title="Drag me"
      style={{
        transform: `translate3d(${offset.x}px, ${offset.y}px, 0) rotate(${offset.rotate}deg)`,
        transition: dragging
          ? "none"
          : "transform 480ms cubic-bezier(0.34, 1.4, 0.64, 1)",
      }}
      className="floating-chip absolute right-5 bottom-5 z-20 cursor-grab select-none touch-none active:cursor-grabbing"
    >
      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#4096F7] text-[11px] font-semibold text-white">
        G
      </span>
      <span>{label}</span>
    </div>
  );
}

export function App() {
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
  const [activeTab, setActiveTab] = useState<ActiveTab>("safe");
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
    await pipeline.ingestBrowserFiles(Array.from(fileList));
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (event.dataTransfer.files.length > 0) {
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
          <div className="flex items-center gap-3">
            <img
              src="/icon.svg"
              alt="Gulp"
              className="squircle-icon h-10 w-10 shrink-0"
            />
            <span className="heading-editorial text-[24px] leading-none">Gulp</span>
            <span className="hidden rounded-full border border-[rgba(22,24,29,0.06)] bg-[#EFEFF2] px-2.5 py-1 text-[12px] font-medium text-[#3A3F4B] sm:inline-flex">
              Local-first
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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

        {projections.length === 0 ? (
          <div className="space-y-16 pt-4">
            {/* Editorial Asymmetric 12-Column Hero */}
            <section className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="space-y-6 lg:col-span-5">
                <h1 className="heading-editorial animate-fade-up text-[42px] sm:text-[54px] lg:text-[62px]">
                  Clear what expired.
                </h1>
                <p
                  className="animate-fade-up max-w-[40ch] text-[16px] leading-[1.6] text-[#5B616E] sm:text-[18px]"
                  style={{ animationDelay: "120ms" }}
                >
                  Local-first screenshot triage in your browser. Every delete suggestion comes
                  with plain-English proof and a 30-day undo folder.
                </p>

                <div
                  className="animate-fade-up flex flex-wrap items-center gap-3 pt-1"
                  style={{ animationDelay: "200ms" }}
                >
                  {supportsDirectoryPicker ? (
                    <>
                      <button
                        type="button"
                        onClick={handlePickDesktopFolder}
                        className="btn-pill-primary px-6 py-3 text-[15px]"
                      >
                        Pick screenshots folder
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="btn-pill-secondary px-5 py-3 text-[15px]"
                      >
                        Import screenshots
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="btn-pill-primary px-6 py-3 text-[15px]"
                    >
                      Import screenshots
                    </button>
                  )}
                </div>
              </div>

              {/* Elevated Neutral Showcase Stage (rounded-32px #F4F5F7) */}
              <div className="lg:col-span-7">
                <div
                  className={`stage-plinth animate-device-rise relative flex min-h-[470px] flex-col items-center justify-end overflow-hidden px-6 pt-10 transition-colors sm:min-h-[540px] sm:px-10 ${
                    dragActive ? "ring-2 ring-[#4096F7] ring-offset-2" : ""
                  }`}
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(255,255,255,0.85),transparent_70%)]"
                  />

                  {/* Floating Frosted Contextual Chips */}
                  <div
                    className="floating-chip absolute top-7 left-6 z-10 hidden sm:inline-flex"
                    style={{ transform: "rotate(-2.5deg)" }}
                  >
                    <span className="h-2 w-2 rounded-full bg-[#4096F7]" />
                    <span>Expired OTP · 14 Oct</span>
                  </div>
                  <div
                    className="floating-chip absolute top-14 right-7 z-10 hidden sm:inline-flex"
                    style={{ transform: "rotate(2.2deg)" }}
                  >
                    <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
                    <span>Link detected</span>
                  </div>
                  <div
                    className="floating-chip absolute bottom-24 left-6 z-10 hidden sm:inline-flex"
                    style={{ transform: "rotate(1.8deg)" }}
                  >
                    <span className="h-2 w-2 rounded-full bg-[#8A909E]" />
                    <span>Protected · Chat</span>
                  </div>

                  {/* Centered Light Device Frame peeking up from bottom */}
                  <div className="ambient-float relative z-10 w-full max-w-[360px] translate-y-3 rounded-t-[44px] border border-[rgba(22,24,29,0.09)] bg-white p-4 pb-8 shadow-[var(--shadow-device)]">
                    <div className="mx-auto mb-4 h-1.5 w-16 rounded-full bg-[#E5E7EB]" />

                    <div className="mb-3 flex items-center justify-between px-1">
                      <span className="heading-editorial text-[20px]">Gulp</span>
                      <span className="rounded-full bg-[rgba(64,150,247,0.1)] px-2.5 py-1 text-[11px] font-medium text-[#1F74D8]">
                        30-day undo
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      <div className="rounded-[18px] border border-[rgba(22,24,29,0.06)] bg-[#F8F9FB] p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-full bg-[rgba(64,150,247,0.1)] px-2.5 py-0.5 text-[11px] font-medium text-[#1F74D8]">
                            Safe to delete
                          </span>
                          <span className="font-mono-tabular text-[11px] text-[#8A909E]">
                            184 KB
                          </span>
                        </div>
                        <p className="mt-2 text-[13px] font-medium text-[#16181D]">
                          Expired OTP code from 14 Oct 2025
                        </p>
                      </div>

                      <div className="rounded-[18px] border border-[rgba(22,24,29,0.06)] bg-[#F8F9FB] p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-full bg-[rgba(245,158,11,0.12)] px-2.5 py-0.5 text-[11px] font-medium text-[#92400E]">
                            Review
                          </span>
                          <span className="font-mono-tabular text-[11px] text-[#8A909E]">
                            412 KB
                          </span>
                        </div>
                        <p className="mt-2 text-[13px] font-medium text-[#16181D]">
                          Link detected (amazon.in), check before deleting
                        </p>
                      </div>

                      <div className="rounded-[18px] border border-[rgba(22,24,29,0.06)] bg-[#F8F9FB] p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-full bg-[#EFEFF2] px-2.5 py-0.5 text-[11px] font-medium text-[#3A3F4B]">
                            Keep
                          </span>
                          <span className="font-mono-tabular text-[11px] text-[#8A909E]">
                            920 KB
                          </span>
                        </div>
                        <p className="mt-2 text-[13px] font-medium text-[#16181D]">
                          Looks like a chat conversation, keeping it safe
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 text-center text-[12px] text-[#8A909E]">
                      Or drop PNG, JPG, or WebP screenshots anywhere
                    </div>
                  </div>

                  <DraggableBookmarkSticker label="30-day safety net" />
                </div>
              </div>
            </section>

            {/* 3-Card Light Editorial Flow */}
            <section className="grid grid-cols-1 gap-5 md:grid-cols-3">
              <div className="rounded-[24px] border border-[rgba(22,24,29,0.06)] bg-[#F8F9FB] p-6">
                <span className="rounded-full bg-white px-3 py-1 text-[12px] font-medium text-[#5B616E] shadow-[var(--shadow-xs)]">
                  Pass 1 & 2
                </span>
                <h2 className="heading-editorial mt-4 text-[24px]">
                  Local OCR and hashes
                </h2>
                <p className="mt-2 text-[14px] leading-[1.6] text-[#5B616E]">
                  Exact SHA-256 and perceptual dHash spot copies in seconds, then offline WASM OCR
                  reads dates and codes inside your browser.
                </p>
              </div>

              <div className="rounded-[24px] border border-[rgba(22,24,29,0.06)] bg-[#F8F9FB] p-6">
                <span className="rounded-full bg-white px-3 py-1 text-[12px] font-medium text-[#5B616E] shadow-[var(--shadow-xs)]">
                  Hard guardrails
                </span>
                <h2 className="heading-editorial mt-4 text-[24px]">
                  Protected by default
                </h2>
                <p className="mt-2 text-[14px] leading-[1.6] text-[#5B616E]">
                  Chats, low-text photos with faces, and financial or medical documents stay in Keep
                  automatically.
                </p>
              </div>

              <div className="rounded-[24px] border border-[rgba(22,24,29,0.06)] bg-[#F8F9FB] p-6">
                <span className="rounded-full bg-white px-3 py-1 text-[12px] font-medium text-[#5B616E] shadow-[var(--shadow-xs)]">
                  Reversible
                </span>
                <h2 className="heading-editorial mt-4 text-[24px]">
                  30-day .gulp-trash
                </h2>
                <p className="mt-2 text-[14px] leading-[1.6] text-[#5B616E]">
                  Desktop Chrome and Edge move confirmed shots into a local .gulp-trash folder with
                  1-tap Undo. Other browsers build a copy-ready cleanup list.
                </p>
              </div>
            </section>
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
                      onClick={() => setActiveTab(tab.id)}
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
