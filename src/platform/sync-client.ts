import type { ScreenshotItem } from "../core/types.ts";
import type { StoragePort } from "./ports.ts";

export interface AuthUser {
  id: string;
  email: string;
}

interface RemoteItemDto {
  id: string;
  sha256: string;
  dhash: string | null;
  originalFilename: string | null;
  relativePath: string | null;
  sourceMode: "directory_handle" | "file_import";
  byteSize: number;
  width: number;
  height: number;
  capturedAt: number;
  createdAt: number;
  updatedAt: number;
  state: ScreenshotItem["state"];
  errorMessage?: string;
  retryCount: number;
  ocrEngine: string;
  ocrText: string;
  ocrGist: string;
  ocrMeanConf: number;
  ocrMinCodeConf: number;
  ocrDurationMs: number;
  signals: ScreenshotItem["signals"];
  contentTag: ScreenshotItem["contentTag"];
  tags: ScreenshotItem["tags"];
  verdictTier: ScreenshotItem["verdictTier"];
  verdictCategory: ScreenshotItem["verdictCategory"];
  reasonLine: string;
  ruleEvidence: string[];
  trashedAt: number | null;
  trashedFilename: string | null;
  purgeAfterAt: number | null;
  userFeedback: ScreenshotItem["userFeedback"];
  hasThumb: boolean;
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    return data.error || fallback;
  } catch {
    return fallback;
  }
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  try {
    const res = await fetch("/api/auth/me", { credentials: "same-origin" });
    if (!res.ok) return null;
    const data = (await res.json()) as { user: AuthUser | null };
    return data.user ?? null;
  } catch {
    return null;
  }
}

export async function registerUser(email: string, password: string): Promise<AuthUser> {
  const res = await fetch("/api/auth/register", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Registration failed"));
  }
  const data = (await res.json()) as { user: AuthUser };
  return data.user;
}

export async function loginUser(email: string, password: string): Promise<AuthUser> {
  const res = await fetch("/api/auth/login", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Login failed"));
  }
  const data = (await res.json()) as { user: AuthUser };
  return data.user;
}

export async function logoutUser(): Promise<void> {
  await fetch("/api/auth/logout", {
    method: "POST",
    credentials: "same-origin",
  }).catch(() => undefined);
}

async function fetchRemoteThumb(itemId: string): Promise<Blob | null> {
  try {
    const res = await fetch(`/api/items/${encodeURIComponent(itemId)}/thumb`, {
      credentials: "same-origin",
    });
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

async function uploadRemoteThumb(itemId: string, blob: Blob): Promise<void> {
  await fetch(`/api/items/${encodeURIComponent(itemId)}/thumb`, {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": blob.type || "image/webp" },
    body: blob,
  });
}

export async function syncWithServer(
  storage: StoragePort,
): Promise<{ pulled: number; pushed: number }> {
  const res = await fetch("/api/items", { credentials: "same-origin" });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, "Could not fetch synced items"));
  }
  const { items: remoteList } = (await res.json()) as { items: RemoteItemDto[] };
  const remoteById = new Map(remoteList.map((r) => [r.id, r]));

  const localProjections = await storage.listProjections();
  const localById = new Map(localProjections.map((l) => [l.id, l]));

  let pulled = 0;
  for (const remote of remoteList) {
    const localProj = localById.get(remote.id);
    const localUpdated = localProj ? (localProj.updatedAt ?? localProj.createdAt) : -1;
    const localThumb = localProj ? await storage.getThumbnail(remote.id) : null;

    if (!localProj || remote.updatedAt > localUpdated || (remote.hasThumb && !localThumb)) {
      const existingFull = localProj ? await storage.getItem(remote.id) : undefined;
      const thumb =
        localThumb ?? (remote.hasThumb ? await fetchRemoteThumb(remote.id) : null);

      const merged: ScreenshotItem = {
        id: remote.id,
        schemaVersion: 1,
        sha256: remote.sha256,
        dhash: remote.dhash,
        originalFilename: remote.originalFilename,
        relativePath: remote.relativePath,
        // Keep local handle if this browser owns it; otherwise treat synced copy as portable
        directoryId: existingFull?.directoryId ?? null,
        sourceMode: existingFull?.directoryId ? existingFull.sourceMode : "file_import",
        byteSize: remote.byteSize,
        width: remote.width,
        height: remote.height,
        capturedAt: remote.capturedAt,
        createdAt: remote.createdAt,
        updatedAt: remote.updatedAt,
        state: remote.state,
        errorMessage: remote.errorMessage,
        retryCount: remote.retryCount,
        ocrEngine: remote.ocrEngine,
        ocrText: remote.ocrText,
        ocrGist: remote.ocrGist,
        ocrMeanConf: remote.ocrMeanConf,
        ocrMinCodeConf: remote.ocrMinCodeConf,
        ocrDurationMs: remote.ocrDurationMs,
        signals: remote.signals,
        contentTag: remote.contentTag,
        tags: remote.tags,
        verdictTier: remote.verdictTier,
        verdictCategory: remote.verdictCategory,
        reasonLine: remote.reasonLine,
        ruleEvidence: remote.ruleEvidence,
        trashedAt: remote.trashedAt,
        trashedFilename: remote.trashedFilename,
        purgeAfterAt: remote.purgeAfterAt,
        userFeedback: remote.userFeedback,
        thumbnailWebp: thumb,
      };
      await storage.putItem(merged);
      pulled++;
    }
  }

  const toPush: ScreenshotItem[] = [];
  for (const localProj of localProjections) {
    if (localProj.state === "queued" || localProj.state === "ocr_done") continue;
    const remote = remoteById.get(localProj.id);
    const localUpdated = localProj.updatedAt ?? localProj.createdAt;
    if (!remote || localUpdated > remote.updatedAt || (!remote.hasThumb && localProj.state !== "purged")) {
      const full = await storage.getItem(localProj.id);
      if (full) toPush.push(full);
    }
  }

  // Upload metadata in batches of 50
  for (let i = 0; i < toPush.length; i += 50) {
    const batch = toPush.slice(i, i + 50).map((item) => ({
      id: item.id,
      sha256: item.sha256,
      dhash: item.dhash,
      originalFilename: item.originalFilename,
      relativePath: item.relativePath,
      sourceMode: item.sourceMode,
      byteSize: item.byteSize,
      width: item.width,
      height: item.height,
      capturedAt: item.capturedAt,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt ?? item.createdAt,
      state: item.state,
      errorMessage: item.errorMessage,
      retryCount: item.retryCount,
      ocrEngine: item.ocrEngine,
      ocrText: item.ocrText,
      ocrGist: item.ocrGist,
      ocrMeanConf: item.ocrMeanConf,
      ocrMinCodeConf: item.ocrMinCodeConf,
      ocrDurationMs: item.ocrDurationMs,
      signals: item.signals,
      contentTag: item.contentTag ?? "Random",
      tags: item.tags ?? [item.contentTag ?? "Random"],
      verdictTier: item.verdictTier,
      verdictCategory: item.verdictCategory,
      reasonLine: item.reasonLine,
      ruleEvidence: item.ruleEvidence,
      trashedAt: item.trashedAt,
      trashedFilename: item.trashedFilename,
      purgeAfterAt: item.purgeAfterAt,
      userFeedback: item.userFeedback,
    }));

    const putRes = await fetch("/api/items", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: batch }),
    });
    if (!putRes.ok) {
      throw new Error(await parseErrorMessage(putRes, "Failed to upload items"));
    }
  }

  for (const item of toPush) {
    const remote = remoteById.get(item.id);
    if (item.thumbnailWebp && (!remote || !remote.hasThumb)) {
      await uploadRemoteThumb(item.id, item.thumbnailWebp);
    }
  }

  return { pulled, pushed: toPush.length };
}
