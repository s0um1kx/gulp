import { assignDuplicates, findBurstCaptures } from "../core/duplicates.ts";
import {
  type DuplicateReference,
  type ExtractedSignals,
  type ScreenshotItem,
} from "../core/types.ts";
import { evaluateScreenshot } from "../core/verdict.ts";
import { requestPersistentStorage } from "../platform/db.ts";
import { hashAndThumb, prepareForOcr } from "../platform/image-prep.ts";
import {
  FileMissingError,
  type FolderPort,
  type OcrPort,
  type StoragePort,
} from "../platform/ports.ts";

export interface PipelineProgress {
  phase: "idle" | "scanning" | "hashing" | "ocr";
  total: number;
  completed: number;
  currentName?: string;
}

export interface PipelineDeps {
  storage: StoragePort;
  ocr: OcrPort;
  folder?: FolderPort;
  onProgress?: (progress: PipelineProgress) => void;
  onItemsUpdated?: () => Promise<void> | void;
  nowMs?: () => number;
}

const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp"];
const MAX_AUTO_RETRIES = 2;

function isSupportedImage(name: string): boolean {
  const lower = name.toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function parseCaptureTimestampFromFilename(filename: string | null, fallbackMs: number): number {
  if (!filename) return fallbackMs;
  const spaced = filename.match(/\b(20\d{2})-(\d{2})-(\d{2})[ _-](\d{2})[-:]?(\d{2})[-:]?(\d{2})\b/);
  if (spaced) {
    const ms = new Date(
      Number(spaced[1]),
      Number(spaced[2]) - 1,
      Number(spaced[3]),
      Number(spaced[4]),
      Number(spaced[5]),
      Number(spaced[6]),
    ).getTime();
    if (Number.isFinite(ms)) return ms;
  }
  const compact = filename.match(/\b(20\d{2})(\d{2})(\d{2})[_-](\d{2})(\d{2})(\d{2})\b/);
  if (compact) {
    const ms = new Date(
      Number(compact[1]),
      Number(compact[2]) - 1,
      Number(compact[3]),
      Number(compact[4]),
      Number(compact[5]),
      Number(compact[6]),
    ).getTime();
    if (Number.isFinite(ms)) return ms;
  }
  return fallbackMs;
}

function emptySignals(): ExtractedSignals {
  return { dates: [], codes: [], urls: [], amounts: [] };
}

function buildQueuedItem(params: {
  id: string;
  sha256: string;
  dhash: string;
  originalFilename: string;
  relativePath: string | null;
  directoryId: string | null;
  sourceMode: "directory_handle" | "file_import";
  byteSize: number;
  width: number;
  height: number;
  capturedAt: number;
  now: number;
  thumbnailWebp: Blob;
}): ScreenshotItem {
  return {
    id: params.id,
    schemaVersion: 1,
    sha256: params.sha256,
    dhash: params.dhash,
    originalFilename: params.originalFilename,
    relativePath: params.relativePath,
    directoryId: params.directoryId,
    sourceMode: params.sourceMode,
    byteSize: params.byteSize,
    width: params.width,
    height: params.height,
    capturedAt: params.capturedAt,
    createdAt: params.now,
    updatedAt: params.now,
    state: "queued",
    retryCount: 0,
    ocrEngine: "",
    ocrText: "",
    ocrGist: "",
    ocrMeanConf: 0,
    ocrMinCodeConf: 0,
    ocrDurationMs: 0,
    signals: emptySignals(),
    contentTag: "Random",
    tags: ["Random"],
    verdictTier: "keep",
    verdictCategory: "low_confidence_keep",
    reasonLine: "Queued for local text scan...",
    ruleEvidence: [],
    trashedAt: null,
    trashedFilename: null,
    purgeAfterAt: null,
    userFeedback: null,
    thumbnailWebp: params.thumbnailWebp,
  };
}

export class IngestionPipeline {
  private readonly deps: PipelineDeps;
  private running = false;

  constructor(deps: PipelineDeps) {
    this.deps = deps;
  }

  private now(): number {
    return this.deps.nowMs ? this.deps.nowMs() : Date.now();
  }

  private emit(progress: PipelineProgress): void {
    this.deps.onProgress?.(progress);
  }

  private async notifyUpdated(): Promise<void> {
    await this.deps.onItemsUpdated?.();
  }

  async recomputeDuplicates(): Promise<Map<string, DuplicateReference>> {
    const projections = await this.deps.storage.listProjections();
    const active = projections.filter(
      (p) => p.state === "queued" || p.state === "ocr_done" || p.state === "triaged",
    );
    const dupMap = assignDuplicates(active);
    const now = this.now();

    for (const [id, duplicateOf] of dupMap.entries()) {
      const item = await this.deps.storage.getItem(id);
      if (!item || item.verdictCategory === "duplicate") continue;
      const result = evaluateScreenshot(
        {
          id: item.id,
          ocrText: item.ocrText,
          ocrMeanConf: item.ocrMeanConf,
          ocrMinCodeConf: item.ocrMinCodeConf,
          width: item.width,
          height: item.height,
          capturedAt: item.capturedAt,
          duplicateOf,
        },
        now,
      );
      await this.deps.storage.putItem({
        ...item,
        updatedAt: now,
        ocrGist: result.ocrGist,
        signals: result.signals,
        contentTag: result.contentTag,
        tags: result.tags,
        verdictTier: result.verdictTier,
        verdictCategory: result.verdictCategory,
        reasonLine: result.reasonLine,
        ruleEvidence: result.ruleEvidence,
      });
    }

    await this.notifyUpdated();
    return dupMap;
  }

  async ingestDesktopDirectory(directoryId: string): Promise<void> {
    if (!this.deps.folder) {
      throw new Error("FolderPort not configured for desktop ingestion");
    }
    await requestPersistentStorage();

    this.emit({ phase: "scanning", total: 0, completed: 0 });
    const existing = await this.deps.storage.listProjections();
    const seenKeys = new Set(
      existing
        .filter((e) => e.directoryId === directoryId && e.state !== "purged")
        .map((e) => `${e.relativePath}|${e.byteSize}|${e.capturedAt}`),
    );

    const filesToIndex = [];
    for await (const scanned of this.deps.folder.scanImages(directoryId)) {
      const key = `${scanned.relativePath}|${scanned.byteSize}|${scanned.lastModified}`;
      if (!seenKeys.has(key)) {
        filesToIndex.push(scanned);
      }
    }

    // Pass 1: Fast hash + thumbnail (never copies originals to IDB blobs)
    for (let i = 0; i < filesToIndex.length; i++) {
      const scanned = filesToIndex[i]!;
      this.emit({
        phase: "hashing",
        total: filesToIndex.length,
        completed: i,
        currentName: scanned.name,
      });
      try {
        const file = await this.deps.folder.readFile(directoryId, scanned.relativePath);
        const prep = await hashAndThumb(file);
        const item = buildQueuedItem({
          id: crypto.randomUUID(),
          sha256: prep.sha256,
          dhash: prep.dhash,
          originalFilename: scanned.name,
          relativePath: scanned.relativePath,
          directoryId,
          sourceMode: "directory_handle",
          byteSize: scanned.byteSize,
          width: prep.width,
          height: prep.height,
          capturedAt: parseCaptureTimestampFromFilename(
            scanned.name,
            scanned.lastModified || this.now(),
          ),
          now: this.now(),
          thumbnailWebp: prep.thumbnailWebp,
        });
        await this.deps.storage.putItem(item);
      } catch (err) {
        if (err instanceof FileMissingError) continue;
        throw err;
      }
    }

    const dupMap = await this.recomputeDuplicates();
    await this.runPendingOcrQueue(dupMap);
  }

  async ingestBrowserFiles(files: File[]): Promise<void> {
    await requestPersistentStorage();
    const imageFiles = files.filter((f) => isSupportedImage(f.name));
    if (imageFiles.length === 0) return;

    const existing = await this.deps.storage.listProjections();
    const seenKeys = new Set(
      existing
        .filter((e) => e.sourceMode === "file_import" && e.state !== "purged")
        .map((e) => `${e.originalFilename}|${e.byteSize}|${e.capturedAt}`),
    );

    // Pass 1: Fast hash + thumbnail + store original blob for copy mode
    for (let i = 0; i < imageFiles.length; i++) {
      const file = imageFiles[i]!;
      const capturedAt = parseCaptureTimestampFromFilename(
        file.name,
        file.lastModified || this.now(),
      );
      const key = `${file.name}|${file.size}|${capturedAt}`;
      if (seenKeys.has(key)) continue;

      this.emit({
        phase: "hashing",
        total: imageFiles.length,
        completed: i,
        currentName: file.name,
      });

      const prep = await hashAndThumb(file);
      const id = crypto.randomUUID();
      const item = buildQueuedItem({
        id,
        sha256: prep.sha256,
        dhash: prep.dhash,
        originalFilename: file.name,
        relativePath: file.webkitRelativePath || file.name,
        directoryId: null,
        sourceMode: "file_import",
        byteSize: file.size,
        width: prep.width,
        height: prep.height,
        capturedAt,
        now: this.now(),
        thumbnailWebp: prep.thumbnailWebp,
      });
      await this.deps.storage.putItem(item);
      await this.deps.storage.putBlob(id, file, file.type || "image/png");
    }

    const dupMap = await this.recomputeDuplicates();
    await this.runPendingOcrQueue(dupMap);
  }

  async runPendingOcrQueue(existingDupMap?: Map<string, DuplicateReference>): Promise<void> {
    if (this.running) return;
    this.running = true;

    try {
      const dupMap = existingDupMap ?? (await this.recomputeDuplicates());
      const projections = await this.deps.storage.listProjections();
      const active = projections.filter(
        (p) => p.state === "queued" || p.state === "ocr_done" || p.state === "triaged",
      );
      const burstMap = findBurstCaptures(active, new Set(dupMap.keys()));
      const pending = projections.filter(
        (p) =>
          (p.state === "queued" || p.state === "ocr_done") &&
          p.retryCount < MAX_AUTO_RETRIES,
      );

      for (let i = 0; i < pending.length; i++) {
        const proj = pending[i]!;
        const item = await this.deps.storage.getItem(proj.id);
        if (!item) continue;

        this.emit({
          phase: "ocr",
          total: pending.length,
          completed: i,
          currentName: item.originalFilename ?? item.id,
        });

        try {
          let working = item;
          if (working.state === "queued") {
            const blob = await this.loadSourceBlob(working);
            if (!blob) {
              await this.deps.storage.putItem({
                ...working,
                state: "missing_on_disk",
                errorMessage: "source_blob_missing",
              });
              await this.notifyUpdated();
              continue;
            }
            const tiles = await prepareForOcr(blob);
            const ocrRes = await this.deps.ocr.recognize(tiles);
            working = {
              ...working,
              state: "ocr_done",
              ocrEngine: ocrRes.engine,
              ocrText: ocrRes.text,
              ocrMeanConf: ocrRes.meanConf,
              ocrMinCodeConf: ocrRes.minCodeConf,
              ocrDurationMs: ocrRes.durationMs,
            };
            await this.deps.storage.putItem(working);
          }

          const dupRef = dupMap.get(working.id);
          const burstRef = burstMap.get(working.id);
          const evalRes = evaluateScreenshot(
            {
              id: working.id,
              ocrText: working.ocrText,
              ocrMeanConf: working.ocrMeanConf,
              ocrMinCodeConf: working.ocrMinCodeConf,
              width: working.width,
              height: working.height,
              capturedAt: working.capturedAt,
              duplicateOf: dupRef,
              burstOf: burstRef,
            },
            this.now(),
          );

          await this.deps.storage.putItem({
            ...working,
            updatedAt: this.now(),
            state: "triaged",
            ocrGist: evalRes.ocrGist,
            signals: evalRes.signals,
            contentTag: evalRes.contentTag,
            tags: evalRes.tags,
            verdictTier: evalRes.verdictTier,
            verdictCategory: evalRes.verdictCategory,
            reasonLine: evalRes.reasonLine,
            ruleEvidence: evalRes.ruleEvidence,
          });
        } catch (err) {
          if (err instanceof FileMissingError) {
            await this.deps.storage.putItem({
              ...item,
              state: "missing_on_disk",
              errorMessage: err.message,
            });
          } else {
            await this.deps.storage.putItem({
              ...item,
              state: "failed",
              retryCount: item.retryCount + 1,
              errorMessage: err instanceof Error ? err.message : String(err),
            });
          }
        }
        await this.notifyUpdated();
      }
    } finally {
      this.running = false;
      this.emit({ phase: "idle", total: 0, completed: 0 });
    }
  }

  async retryFailedItems(): Promise<void> {
    const failed = await this.deps.storage.listItemsByState("failed");
    for (const item of failed) {
      await this.deps.storage.putItem({
        ...item,
        capturedAt: parseCaptureTimestampFromFilename(item.originalFilename, item.capturedAt),
        state: "queued",
        retryCount: 0,
        errorMessage: undefined,
      });
    }
    await this.notifyUpdated();
    await this.runPendingOcrQueue();
  }

  async reanalyzeAll(): Promise<void> {
    if (this.running) return;
    const projections = await this.deps.storage.listProjections();
    for (const proj of projections) {
      if (proj.state !== "triaged" && proj.state !== "failed") continue;
      const item = await this.deps.storage.getItem(proj.id);
      if (!item) continue;
      await this.deps.storage.putItem({
        ...item,
        capturedAt: parseCaptureTimestampFromFilename(item.originalFilename, item.capturedAt),
        state: "queued",
        retryCount: 0,
        errorMessage: undefined,
      });
    }
    await this.notifyUpdated();
    const dupMap = await this.recomputeDuplicates();
    await this.runPendingOcrQueue(dupMap);
  }

  private async loadSourceBlob(item: ScreenshotItem): Promise<Blob | null> {
    if (item.sourceMode === "directory_handle") {
      if (!this.deps.folder || !item.directoryId || !item.relativePath) return null;
      return await this.deps.folder.readFile(item.directoryId, item.relativePath);
    }
    return await this.deps.storage.getBlob(item.id);
  }
}
