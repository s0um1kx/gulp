import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { generateDemoVaultFiles } from "../app/demo-vault.ts";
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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderFallbackRef = useRef<HTMLInputElement | null>(null);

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
    if (event.dataTransfer.files.length > 0) {
      await pipeline.ingestBrowserFiles(Array.from(event.dataTransfer.files));
    }
  };

  const handleLoadDemoVault = async () => {
    setStatusNotice("Generating 12 local sample screenshots...");
    const files = await generateDemoVaultFiles();
    setStatusNotice(null);
    await pipeline.ingestBrowserFiles(files);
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
      reasonLine: "Flagged by you as wrongly marked safe — kept",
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
      className="mx-auto min-h-screen max-w-6xl space-y-6 px-4 py-6 sm:px-6"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Gulp</h1>
          <p className="text-sm text-slate-400">
            Local-first screenshot triage. Nothing leaves your browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {supportsDirectoryPicker && (
            <button
              type="button"
              onClick={handlePickDesktopFolder}
              className="rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400"
            >
              Pick folder (Desktop Mode)
            </button>
          )}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-800"
          >
            Import screenshots
          </button>
          {!supportsDirectoryPicker && (
            <button
              type="button"
              onClick={() => folderFallbackRef.current?.click()}
              className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-medium text-slate-100 hover:bg-slate-800"
            >
              Import folder (Copy Mode)
            </button>
          )}
          <button
            type="button"
            onClick={handleLoadDemoVault}
            className="rounded-xl border border-slate-700 px-3.5 py-2 text-sm text-slate-300 hover:bg-slate-900"
          >
            Load 12 sample screenshots
          </button>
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
      </header>

      {needsReconnectDirIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          <span>Folder write access needs re-approval after reload before trashing or restoring.</span>
          <button
            type="button"
            onClick={handleReconnectFolders}
            className="rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-300"
          >
            Reconnect folder permission
          </button>
        </div>
      )}

      {progress.phase !== "idle" && (
        <div className="rounded-xl border border-sky-500/30 bg-slate-900 px-4 py-3 text-sm text-slate-200">
          <div className="flex items-center justify-between">
            <span>
              {progress.phase === "scanning" && "Scanning folder..."}
              {progress.phase === "hashing" &&
                `Pass 1 (hashes & duplicates): ${progress.completed}/${progress.total} ${progress.currentName ?? ""}`}
              {progress.phase === "ocr" &&
                `Pass 2 (local OCR): ${progress.completed + 1}/${progress.total} ${progress.currentName ?? ""}`}
            </span>
          </div>
        </div>
      )}

      {statusNotice && (
        <div className="flex items-center justify-between rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm text-slate-200">
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-xs text-slate-400 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {failedCount > 0 && (
        <div className="flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200">
          <span>{failedCount} image(s) timed out or failed OCR.</span>
          <button
            type="button"
            onClick={() => pipeline.retryFailedItems()}
            className="rounded-lg bg-rose-500 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-400"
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
        <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 p-12 text-center">
          <h2 className="text-lg font-semibold text-slate-100">
            Drop screenshots here or load the 12-item Demo Vault
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-400">
            Desktop Chrome/Edge moves confirmed Safe screenshots into a local .gulp-trash folder
            with 30-day Undo. Other browsers run in Copy Mode with filename checklists.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <nav className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
            {(
              [
                { id: "safe", label: `Safe to delete (${safeItems.length})` },
                { id: "review", label: `Review (${reviewItems.length})` },
                { id: "keep", label: `Keep (${keepItems.length})` },
                { id: "trash", label: `Trash 30d (${trashedItems.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-3.5 py-2 text-sm font-medium ${
                  activeTab === tab.id
                    ? "bg-slate-100 text-slate-950"
                    : "text-slate-300 hover:bg-slate-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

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
    </div>
  );
}
