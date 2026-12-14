import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { ScreenshotItem } from "../core/types.ts";
import type { ItemProjection, StoragePort, StoredHandleRecord } from "./ports.ts";

interface GulpDB extends DBSchema {
  items: {
    key: string;
    value: ScreenshotItem;
    indexes: {
      state: ScreenshotItem["state"];
      verdictTier: ScreenshotItem["verdictTier"];
      sha256: string;
      directoryId: string;
      purgeAfterAt: number;
    };
  };
  blobs: {
    key: string;
    value: {
      itemId: string;
      blob: Blob;
      mimeType: string;
    };
  };
  handles: {
    key: string;
    value: StoredHandleRecord;
  };
}

let dbPromise: Promise<IDBPDatabase<GulpDB>> | null = null;

function getDb(): Promise<IDBPDatabase<GulpDB>> {
  if (!dbPromise) {
    dbPromise = openDB<GulpDB>("gulp-db", 1, {
      upgrade(db) {
        const itemStore = db.createObjectStore("items", { keyPath: "id" });
        itemStore.createIndex("state", "state");
        itemStore.createIndex("verdictTier", "verdictTier");
        itemStore.createIndex("sha256", "sha256");
        itemStore.createIndex("directoryId", "directoryId");
        itemStore.createIndex("purgeAfterAt", "purgeAfterAt");
        db.createObjectStore("blobs", { keyPath: "itemId" });
        db.createObjectStore("handles", { keyPath: "id" });
      },
    });
  }
  return dbPromise;
}

export function toProjection(item: ScreenshotItem): ItemProjection {
  const { ocrText: _ocrText, thumbnailWebp: _thumb, ...projection } = item;
  return projection;
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    return false;
  }
  return false;
}

export class IdbStorageAdapter implements StoragePort {
  async putItem(item: ScreenshotItem): Promise<void> {
    const db = await getDb();
    await db.put("items", item);
  }

  async getItem(id: string): Promise<ScreenshotItem | undefined> {
    const db = await getDb();
    return db.get("items", id);
  }

  async listProjections(): Promise<ItemProjection[]> {
    const db = await getDb();
    const all = await db.getAll("items");
    return all.map(toProjection);
  }

  async listItemsByState(state: ScreenshotItem["state"]): Promise<ScreenshotItem[]> {
    const db = await getDb();
    return db.getAllFromIndex("items", "state", state);
  }

  async getThumbnail(id: string): Promise<Blob | null> {
    const db = await getDb();
    const item = await db.get("items", id);
    return item?.thumbnailWebp ?? null;
  }

  async putBlob(itemId: string, blob: Blob, mimeType: string): Promise<void> {
    const db = await getDb();
    await db.put("blobs", { itemId, blob, mimeType });
  }

  async getBlob(itemId: string): Promise<Blob | null> {
    const db = await getDb();
    const row = await db.get("blobs", itemId);
    return row?.blob ?? null;
  }

  async deleteBlob(itemId: string): Promise<void> {
    const db = await getDb();
    await db.delete("blobs", itemId);
  }

  async saveDirectoryHandle(record: StoredHandleRecord): Promise<void> {
    const db = await getDb();
    await db.put("handles", record);
  }

  async getDirectoryHandle(id: string): Promise<StoredHandleRecord | undefined> {
    const db = await getDb();
    return db.get("handles", id);
  }

  async listDirectoryHandles(): Promise<StoredHandleRecord[]> {
    const db = await getDb();
    return db.getAll("handles");
  }

  async clearAllItems(): Promise<void> {
    const db = await getDb();
    const tx = db.transaction(["items", "blobs"], "readwrite");
    await Promise.all([tx.objectStore("items").clear(), tx.objectStore("blobs").clear(), tx.done]);
  }
}
