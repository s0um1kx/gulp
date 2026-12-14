import type { ScreenshotItem } from "../core/types.ts";

export class FileMissingError extends Error {
  constructor(path: string) {
    super(`File missing on disk: ${path}`);
    this.name = "FileMissingError";
  }
}

export class ByteMismatchError extends Error {
  constructor(expected: number, actual: number) {
    super(`Byte verification failed: expected ${expected}, got ${actual}`);
    this.name = "ByteMismatchError";
  }
}

export class PermissionDeniedError extends Error {
  constructor(directoryId: string) {
    super(`Read/write permission denied for directory: ${directoryId}`);
    this.name = "PermissionDeniedError";
  }
}

export interface ScannedFile {
  relativePath: string;
  name: string;
  byteSize: number;
  lastModified: number;
}

export interface FolderPort {
  readonly mode: "directory_handle" | "memory_fake";
  ensureWritePermission(directoryId: string): Promise<"granted" | "denied">;
  scanImages(directoryId: string): AsyncIterable<ScannedFile>;
  readFile(directoryId: string, relativePath: string): Promise<File>;
  moveToTrash(
    directoryId: string,
    relativePath: string,
    itemId: string,
  ): Promise<{ trashedFilename: string }>;
  restoreFromTrash(
    directoryId: string,
    trashedFilename: string,
    targetRelativePath: string,
    itemId: string,
  ): Promise<{ restoredPath: string }>;
  deleteFromTrash(directoryId: string, trashedFilename: string): Promise<void>;
}

export interface OcrResult {
  text: string;
  meanConf: number;
  minCodeConf: number;
  durationMs: number;
  engine: string;
}

export interface OcrPort {
  recognize(tiles: ImageData[]): Promise<OcrResult>;
  dispose(): void;
}

export type ItemProjection = Omit<ScreenshotItem, "ocrText" | "thumbnailWebp">;

export interface StoredHandleRecord {
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
  lastGrantedAt: number;
}

export interface StoragePort {
  putItem(item: ScreenshotItem): Promise<void>;
  getItem(id: string): Promise<ScreenshotItem | undefined>;
  listProjections(): Promise<ItemProjection[]>;
  listItemsByState(state: ScreenshotItem["state"]): Promise<ScreenshotItem[]>;
  getThumbnail(id: string): Promise<Blob | null>;
  putBlob(itemId: string, blob: Blob, mimeType: string): Promise<void>;
  getBlob(itemId: string): Promise<Blob | null>;
  deleteBlob(itemId: string): Promise<void>;
  clearAllItems(): Promise<void>;
}
