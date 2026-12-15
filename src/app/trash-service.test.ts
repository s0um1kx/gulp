import { describe, expect, it } from "vitest";
import { THIRTY_DAYS_MS, type ScreenshotItem } from "../core/types.ts";
import { MemoryFolderAdapter } from "../platform/fs-memory.ts";
import type { ItemProjection, StoragePort } from "../platform/ports.ts";
import {
  computeStorageSummary,
  moveItemsToTrash,
  purgeExpiredTrash,
  restoreItemsFromTrash,
} from "./trash-service.ts";

class MemoryStorage implements StoragePort {
  private readonly items = new Map<string, ScreenshotItem>();
  private readonly blobs = new Map<string, Blob>();

  async putItem(item: ScreenshotItem): Promise<void> {
    this.items.set(item.id, item);
  }
  async getItem(id: string): Promise<ScreenshotItem | undefined> {
    return this.items.get(id);
  }
  async listProjections(): Promise<ItemProjection[]> {
    return Array.from(this.items.values()).map(({ ocrText: _o, thumbnailWebp: _t, ...rest }) => rest);
  }
  async listItemsByState(state: ScreenshotItem["state"]): Promise<ScreenshotItem[]> {
    return Array.from(this.items.values()).filter((i) => i.state === state);
  }
  async getThumbnail(id: string): Promise<Blob | null> {
    return this.items.get(id)?.thumbnailWebp ?? null;
  }
  async putBlob(itemId: string, blob: Blob): Promise<void> {
    this.blobs.set(itemId, blob);
  }
  async getBlob(itemId: string): Promise<Blob | null> {
    return this.blobs.get(itemId) ?? null;
  }
  async deleteBlob(itemId: string): Promise<void> {
    this.blobs.delete(itemId);
  }
  async clearAllItems(): Promise<void> {
    this.items.clear();
    this.blobs.clear();
  }
}

function makeItem(overrides: Partial<ScreenshotItem> & { id: string }): ScreenshotItem {
  return {
    schemaVersion: 1,
    sha256: `sha-${overrides.id}`,
    dhash: null,
    originalFilename: `${overrides.id}.png`,
    relativePath: `${overrides.id}.png`,
    directoryId: "dir-1",
    sourceMode: "directory_handle",
    byteSize: 1024,
    width: 1080,
    height: 2400,
    capturedAt: 1000,
    createdAt: 1000,
    state: "triaged",
    retryCount: 0,
    ocrEngine: "test",
    ocrText: "",
    ocrGist: "",
    ocrMeanConf: 90,
    ocrMinCodeConf: 90,
    ocrDurationMs: 10,
    signals: { dates: [], codes: [], urls: [], amounts: [] },
    contentTag: "OTP / Auth",
    tags: ["OTP / Auth"],
    verdictTier: "safe",
    verdictCategory: "expired_otp",
    reasonLine: "Expired OTP",
    ruleEvidence: [],
    trashedAt: null,
    trashedFilename: null,
    purgeAfterAt: null,
    userFeedback: null,
    thumbnailWebp: null,
    ...overrides,
  };
}

describe("trash-service", () => {
  it("moves desktop files to .gulp-trash, skips missing files without aborting, and restores cleanly", async () => {
    const storage = new MemoryStorage();
    const folder = new MemoryFolderAdapter();
    folder.seedFile("dir-1", "a.png", new Uint8Array(500));

    await storage.putItem(makeItem({ id: "a", relativePath: "a.png", byteSize: 500 }));
    await storage.putItem(makeItem({ id: "missing", relativePath: "gone.png", byteSize: 300 }));

    const now = 1_000_000;
    const res = await moveItemsToTrash(["missing", "a"], { storage, folder, nowMs: now });
    expect(res.missingIds).toEqual(["missing"]);
    expect(res.trashedIds).toEqual(["a"]);
    expect((await storage.getItem("missing"))?.state).toBe("missing_on_disk");

    const trashedA = await storage.getItem("a");
    expect(trashedA?.state).toBe("trashed");
    expect(trashedA?.purgeAfterAt).toBe(now + THIRTY_DAYS_MS);
    expect(folder.hasFile("dir-1", "a.png")).toBe(false);

    // Undo restore
    await restoreItemsFromTrash(["a"], { storage, folder });
    expect(folder.hasFile("dir-1", "a.png")).toBe(true);
    const restoredA = await storage.getItem("a");
    expect(restoredA?.state).toBe("triaged");
    expect(restoredA?.verdictTier).toBe("keep");
    expect(restoredA?.userFeedback).toBe("kept");
  });

  it("purges expired 30-day trash and separates desktop vs copy-mode storage metrics", async () => {
    const storage = new MemoryStorage();
    const folder = new MemoryFolderAdapter();
    folder.seedFile("dir-1", "old.png", new Uint8Array(2000));

    await storage.putItem(makeItem({ id: "old", relativePath: "old.png", byteSize: 2000 }));
    await storage.putItem(
      makeItem({
        id: "copy1",
        sourceMode: "file_import",
        directoryId: null,
        relativePath: "copy1.png",
        byteSize: 4000,
      }),
    );
    await storage.putBlob("copy1", new Blob([new Uint8Array(4000)]));

    await moveItemsToTrash(["old", "copy1"], { storage, folder, nowMs: 100 });
    const summary = computeStorageSummary(await storage.listProjections());
    expect(summary.bytesReclaimedOnDisk).toBe(2000);
    expect(summary.bytesReadyToFreeInGallery).toBe(4000);

    const purged = await purgeExpiredTrash({ storage, folder, nowMs: 100 + THIRTY_DAYS_MS + 1 });
    expect(purged).toEqual(["old", "copy1"]);
    expect(await storage.getBlob("copy1")).toBeNull();
    expect((await storage.getItem("old"))?.state).toBe("purged");
  });
});
