import {
  ByteMismatchError,
  FileMissingError,
  PermissionDeniedError,
  type FolderPort,
  type ScannedFile,
} from "./ports.ts";

interface MemoryEntry {
  bytes: Uint8Array;
  lastModified: number;
  type: string;
}

const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp"];

function isImagePath(path: string): boolean {
  const lower = path.toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function withCollisionSuffix(relativePath: string, shortId: string): string {
  const slashIdx = relativePath.lastIndexOf("/");
  const dir = slashIdx >= 0 ? relativePath.slice(0, slashIdx + 1) : "";
  const name = slashIdx >= 0 ? relativePath.slice(slashIdx + 1) : relativePath;
  const dotIdx = name.lastIndexOf(".");
  if (dotIdx <= 0) return `${dir}${name} (restored ${shortId})`;
  return `${dir}${name.slice(0, dotIdx)} (restored ${shortId})${name.slice(dotIdx)}`;
}

export class MemoryFolderAdapter implements FolderPort {
  readonly mode = "memory_fake" as const;
  private readonly dirs = new Map<string, Map<string, MemoryEntry>>();
  private readonly trash = new Map<string, Map<string, MemoryEntry>>();
  private readonly permissions = new Map<string, "granted" | "denied">();
  public simulateWriteCorruption = false;

  seedFile(
    directoryId: string,
    relativePath: string,
    bytes: Uint8Array,
    lastModified = Date.now(),
  ): void {
    let files = this.dirs.get(directoryId);
    if (!files) {
      files = new Map();
      this.dirs.set(directoryId, files);
      this.permissions.set(directoryId, "granted");
    }
    files.set(relativePath, { bytes, lastModified, type: "image/png" });
  }

  setPermission(directoryId: string, state: "granted" | "denied"): void {
    this.permissions.set(directoryId, state);
  }

  hasFile(directoryId: string, relativePath: string): boolean {
    return this.dirs.get(directoryId)?.has(relativePath) ?? false;
  }

  hasTrashedFile(directoryId: string, trashedFilename: string): boolean {
    return this.trash.get(directoryId)?.has(trashedFilename) ?? false;
  }

  async ensureWritePermission(directoryId: string): Promise<"granted" | "denied"> {
    return this.permissions.get(directoryId) ?? "denied";
  }

  async *scanImages(directoryId: string): AsyncIterable<ScannedFile> {
    const files = this.dirs.get(directoryId);
    if (!files) return;
    for (const [relativePath, entry] of files.entries()) {
      const segments = relativePath.split("/");
      if (segments.some((s) => s.startsWith("."))) continue;
      if (!isImagePath(relativePath)) continue;
      const name = segments[segments.length - 1] ?? relativePath;
      yield {
        relativePath,
        name,
        byteSize: entry.bytes.byteLength,
        lastModified: entry.lastModified,
      };
    }
  }

  async readFile(directoryId: string, relativePath: string): Promise<File> {
    const entry = this.dirs.get(directoryId)?.get(relativePath);
    if (!entry) throw new FileMissingError(relativePath);
    return new File([entry.bytes.slice()], relativePath.split("/").pop() ?? relativePath, {
      type: entry.type,
      lastModified: entry.lastModified,
    });
  }

  async moveToTrash(
    directoryId: string,
    relativePath: string,
    itemId: string,
  ): Promise<{ trashedFilename: string }> {
    if ((await this.ensureWritePermission(directoryId)) !== "granted") {
      throw new PermissionDeniedError(directoryId);
    }
    const files = this.dirs.get(directoryId);
    const entry = files?.get(relativePath);
    if (!files || !entry) throw new FileMissingError(relativePath);

    const baseName = relativePath.split("/").pop() ?? relativePath;
    const trashedFilename = `${itemId.slice(0, 8)}__${baseName}`;

    const writtenBytes = this.simulateWriteCorruption
      ? entry.bytes.slice(0, Math.max(0, entry.bytes.byteLength - 1))
      : new Uint8Array(entry.bytes);

    if (writtenBytes.byteLength !== entry.bytes.byteLength) {
      throw new ByteMismatchError(entry.bytes.byteLength, writtenBytes.byteLength);
    }

    let trashBucket = this.trash.get(directoryId);
    if (!trashBucket) {
      trashBucket = new Map();
      this.trash.set(directoryId, trashBucket);
    }
    trashBucket.set(trashedFilename, {
      bytes: writtenBytes,
      lastModified: entry.lastModified,
      type: entry.type,
    });
    files.delete(relativePath);
    return { trashedFilename };
  }

  async restoreFromTrash(
    directoryId: string,
    trashedFilename: string,
    targetRelativePath: string,
    itemId: string,
  ): Promise<{ restoredPath: string }> {
    if ((await this.ensureWritePermission(directoryId)) !== "granted") {
      throw new PermissionDeniedError(directoryId);
    }
    const trashBucket = this.trash.get(directoryId);
    const entry = trashBucket?.get(trashedFilename);
    if (!trashBucket || !entry) {
      throw new FileMissingError(`.gulp-trash/${trashedFilename}`);
    }

    let files = this.dirs.get(directoryId);
    if (!files) {
      files = new Map();
      this.dirs.set(directoryId, files);
    }

    const restoredPath = files.has(targetRelativePath)
      ? withCollisionSuffix(targetRelativePath, itemId.slice(0, 6))
      : targetRelativePath;

    files.set(restoredPath, {
      bytes: new Uint8Array(entry.bytes),
      lastModified: entry.lastModified,
      type: entry.type,
    });
    trashBucket.delete(trashedFilename);
    return { restoredPath };
  }

  async deleteFromTrash(directoryId: string, trashedFilename: string): Promise<void> {
    if ((await this.ensureWritePermission(directoryId)) !== "granted") {
      throw new PermissionDeniedError(directoryId);
    }
    this.trash.get(directoryId)?.delete(trashedFilename);
  }
}
