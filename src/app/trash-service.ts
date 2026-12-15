import { THIRTY_DAYS_MS, type ScreenshotItem } from "../core/types.ts";
import {
  FileMissingError,
  type FolderPort,
  type ItemProjection,
  type StoragePort,
} from "../platform/ports.ts";

export interface TrashBatchResult {
  trashedIds: string[];
  missingIds: string[];
}

export interface StorageSummary {
  bytesReclaimedOnDisk: number;
  bytesReadyToFreeInGallery: number;
  trashedDesktopCount: number;
  trashedCopyCount: number;
}

export async function moveItemsToTrash(
  ids: string[],
  deps: { storage: StoragePort; folder?: FolderPort; nowMs?: number },
): Promise<TrashBatchResult> {
  const now = deps.nowMs ?? Date.now();
  const trashedIds: string[] = [];
  const missingIds: string[] = [];

  for (const id of ids) {
    const item = await deps.storage.getItem(id);
    if (!item || (item.state !== "triaged" && item.state !== "restored")) continue;

    if (item.sourceMode === "directory_handle") {
      if (!deps.folder || !item.directoryId || !item.relativePath) {
        throw new Error(`Missing directory metadata for desktop item ${id}`);
      }
      try {
        const { trashedFilename } = await deps.folder.moveToTrash(
          item.directoryId,
          item.relativePath,
          item.id,
        );
        await deps.storage.putItem({
          ...item,
          updatedAt: now,
          state: "trashed",
          trashedAt: now,
          trashedFilename,
          purgeAfterAt: now + THIRTY_DAYS_MS,
          userFeedback: item.userFeedback ?? "confirmed_safe",
        });
        trashedIds.push(id);
      } catch (err) {
        if (err instanceof FileMissingError) {
          await deps.storage.putItem({
            ...item,
            state: "missing_on_disk",
            errorMessage: err.message,
          });
          missingIds.push(id);
          continue;
        }
        throw err;
      }
    } else {
      await deps.storage.putItem({
        ...item,
        updatedAt: now,
        state: "trashed",
        trashedAt: now,
        trashedFilename: null,
        purgeAfterAt: now + THIRTY_DAYS_MS,
        userFeedback: item.userFeedback ?? "confirmed_safe",
      });
      trashedIds.push(id);
    }
  }

  return { trashedIds, missingIds };
}

export async function restoreItemsFromTrash(
  ids: string[],
  deps: { storage: StoragePort; folder?: FolderPort },
): Promise<{ restoredIds: string[]; missingIds: string[] }> {
  const restoredIds: string[] = [];
  const missingIds: string[] = [];

  for (const id of ids) {
    const item = await deps.storage.getItem(id);
    if (!item || item.state !== "trashed") continue;

    let nextRelativePath = item.relativePath;
    if (item.sourceMode === "directory_handle") {
      if (!deps.folder || !item.directoryId || !item.trashedFilename || !item.relativePath) {
        throw new Error(`Missing trash metadata for desktop item ${id}`);
      }
      try {
        const { restoredPath } = await deps.folder.restoreFromTrash(
          item.directoryId,
          item.trashedFilename,
          item.relativePath,
          item.id,
        );
        nextRelativePath = restoredPath;
      } catch (err) {
        if (err instanceof FileMissingError) {
          await deps.storage.putItem({
            ...item,
            state: "missing_on_disk",
            errorMessage: err.message,
          });
          missingIds.push(id);
          continue;
        }
        throw err;
      }
    }

    await deps.storage.putItem({
      ...item,
      updatedAt: Date.now(),
      state: "triaged",
      relativePath: nextRelativePath,
      trashedAt: null,
      trashedFilename: null,
      purgeAfterAt: null,
      verdictTier: "keep",
      verdictCategory: "low_confidence_keep",
      reasonLine: "Restored by you — keeping this safely",
      userFeedback: "kept",
    });
    restoredIds.push(id);
  }

  return { restoredIds, missingIds };
}

export async function purgeItems(
  ids: string[],
  deps: { storage: StoragePort; folder?: FolderPort },
): Promise<string[]> {
  const purgedIds: string[] = [];
  for (const id of ids) {
    const item = await deps.storage.getItem(id);
    if (!item || item.state !== "trashed") continue;

    if (item.sourceMode === "directory_handle" && item.directoryId && item.trashedFilename) {
      await deps.folder?.deleteFromTrash(item.directoryId, item.trashedFilename);
    } else if (item.sourceMode === "file_import") {
      await deps.storage.deleteBlob(item.id);
    }

    await deps.storage.putItem({
      ...item,
      updatedAt: Date.now(),
      state: "purged",
      trashedAt: null,
      trashedFilename: null,
      purgeAfterAt: null,
      thumbnailWebp: null,
    });
    purgedIds.push(id);
  }
  return purgedIds;
}

export async function purgeExpiredTrash(deps: {
  storage: StoragePort;
  folder?: FolderPort;
  nowMs?: number;
}): Promise<string[]> {
  const now = deps.nowMs ?? Date.now();
  const trashed = await deps.storage.listItemsByState("trashed");
  const expiredIds = trashed
    .filter((item) => item.purgeAfterAt !== null && item.purgeAfterAt <= now)
    .map((item) => item.id);
  return purgeItems(expiredIds, deps);
}

export function computeStorageSummary(
  items: Array<Pick<ScreenshotItem | ItemProjection, "sourceMode" | "state" | "byteSize">>,
): StorageSummary {
  let bytesReclaimedOnDisk = 0;
  let bytesReadyToFreeInGallery = 0;
  let trashedDesktopCount = 0;
  let trashedCopyCount = 0;

  for (const item of items) {
    if (item.sourceMode === "directory_handle" && (item.state === "trashed" || item.state === "purged")) {
      bytesReclaimedOnDisk += item.byteSize;
      if (item.state === "trashed") trashedDesktopCount++;
    } else if (item.sourceMode === "file_import" && (item.state === "trashed" || item.state === "purged")) {
      bytesReadyToFreeInGallery += item.byteSize;
      if (item.state === "trashed") trashedCopyCount++;
    }
  }

  return {
    bytesReclaimedOnDisk,
    bytesReadyToFreeInGallery,
    trashedDesktopCount,
    trashedCopyCount,
  };
}

export function daysRemainingInTrash(
  item: Pick<ScreenshotItem | ItemProjection, "purgeAfterAt">,
  nowMs: number,
): number {
  if (item.purgeAfterAt === null) return 0;
  return Math.max(0, Math.ceil((item.purgeAfterAt - nowMs) / (24 * 60 * 60 * 1000)));
}
