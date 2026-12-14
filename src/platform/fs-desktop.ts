import {
  ByteMismatchError,
  FileMissingError,
  PermissionDeniedError,
  type FolderPort,
  type ScannedFile,
} from "./ports.ts";

const TRASH_DIR_NAME = ".gulp-trash";
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function isSupportedImageName(name: string): boolean {
  const dotIdx = name.lastIndexOf(".");
  if (dotIdx < 0) return false;
  return IMAGE_EXTENSIONS.has(name.slice(dotIdx).toLowerCase());
}

function sanitizeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, "_");
}

function splitPath(relativePath: string): { segments: string[]; fileName: string } {
  const parts = relativePath.split("/").filter((s) => s.length > 0);
  const fileName = parts.pop();
  if (!fileName) {
    throw new FileMissingError(relativePath);
  }
  return { segments: parts, fileName };
}

function withCollisionSuffix(fileName: string, shortId: string): string {
  const dotIdx = fileName.lastIndexOf(".");
  if (dotIdx <= 0) return `${fileName} (restored ${shortId})`;
  return `${fileName.slice(0, dotIdx)} (restored ${shortId})${fileName.slice(dotIdx)}`;
}

function isNotFoundError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "NotFoundError";
}

interface PermissionCapableHandle extends FileSystemDirectoryHandle {
  queryPermission(desc: { mode: "read" | "readwrite" }): Promise<PermissionState>;
  requestPermission(desc: { mode: "read" | "readwrite" }): Promise<PermissionState>;
}

export class DesktopFolderAdapter implements FolderPort {
  readonly mode = "directory_handle" as const;
  private readonly getRootHandle: (directoryId: string) => Promise<FileSystemDirectoryHandle | null>;

  constructor(getRootHandle: (directoryId: string) => Promise<FileSystemDirectoryHandle | null>) {
    this.getRootHandle = getRootHandle;
  }

  private async requireRoot(directoryId: string): Promise<FileSystemDirectoryHandle> {
    const handle = await this.getRootHandle(directoryId);
    if (!handle) {
      throw new PermissionDeniedError(directoryId);
    }
    return handle;
  }

  async checkWritePermission(directoryId: string): Promise<"granted" | "prompt" | "denied"> {
    const handle = await this.getRootHandle(directoryId);
    if (!handle) return "denied";
    const permHandle = handle as PermissionCapableHandle;
    return await permHandle.queryPermission({ mode: "readwrite" });
  }

  async ensureWritePermission(directoryId: string): Promise<"granted" | "denied"> {
    const handle = await this.getRootHandle(directoryId);
    if (!handle) return "denied";
    const permHandle = handle as PermissionCapableHandle;
    const current = await permHandle.queryPermission({ mode: "readwrite" });
    if (current === "granted") return "granted";
    const requested = await permHandle.requestPermission({ mode: "readwrite" });
    return requested === "granted" ? "granted" : "denied";
  }

  async *scanImages(directoryId: string): AsyncIterable<ScannedFile> {
    const root = await this.requireRoot(directoryId);

    async function* walk(
      dir: FileSystemDirectoryHandle,
      prefix: string,
    ): AsyncIterable<ScannedFile> {
      const iterable = dir as unknown as {
        entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
      };
      for await (const [name, entry] of iterable.entries()) {
        if (name.startsWith(".")) continue;
        const relPath = prefix ? `${prefix}/${name}` : name;
        if (entry.kind === "directory") {
          yield* walk(entry as FileSystemDirectoryHandle, relPath);
        } else if (entry.kind === "file" && isSupportedImageName(name)) {
          const file = await (entry as FileSystemFileHandle).getFile();
          yield {
            relativePath: relPath,
            name,
            byteSize: file.size,
            lastModified: file.lastModified,
          };
        }
      }
    }

    yield* walk(root, "");
  }

  async readFile(directoryId: string, relativePath: string): Promise<File> {
    const root = await this.requireRoot(directoryId);
    const { segments, fileName } = splitPath(relativePath);
    let current = root;
    try {
      for (const seg of segments) {
        current = await current.getDirectoryHandle(seg, { create: false });
      }
      const fileHandle = await current.getFileHandle(fileName, { create: false });
      return await fileHandle.getFile();
    } catch (err) {
      if (isNotFoundError(err)) throw new FileMissingError(relativePath);
      throw err;
    }
  }

  async moveToTrash(
    directoryId: string,
    relativePath: string,
    itemId: string,
  ): Promise<{ trashedFilename: string }> {
    const perm = await this.ensureWritePermission(directoryId);
    if (perm !== "granted") throw new PermissionDeniedError(directoryId);

    const root = await this.requireRoot(directoryId);
    const { segments, fileName } = splitPath(relativePath);
    let parentDir = root;
    let sourceFile: File;

    try {
      for (const seg of segments) {
        parentDir = await parentDir.getDirectoryHandle(seg, { create: false });
      }
      const sourceHandle = await parentDir.getFileHandle(fileName, { create: false });
      sourceFile = await sourceHandle.getFile();
    } catch (err) {
      if (isNotFoundError(err)) throw new FileMissingError(relativePath);
      throw err;
    }

    const trashDir = await root.getDirectoryHandle(TRASH_DIR_NAME, { create: true });
    const trashedFilename = `${itemId.slice(0, 8)}__${sanitizeFilename(fileName)}`;
    const destHandle = await trashDir.getFileHandle(trashedFilename, { create: true });

    const writable = await destHandle.createWritable();
    await writable.write(sourceFile);
    await writable.close();

    const verified = await destHandle.getFile();
    if (verified.size !== sourceFile.size) {
      await trashDir.removeEntry(trashedFilename).catch(() => undefined);
      throw new ByteMismatchError(sourceFile.size, verified.size);
    }

    await parentDir.removeEntry(fileName);
    return { trashedFilename };
  }

  async restoreFromTrash(
    directoryId: string,
    trashedFilename: string,
    targetRelativePath: string,
    itemId: string,
  ): Promise<{ restoredPath: string }> {
    const perm = await this.ensureWritePermission(directoryId);
    if (perm !== "granted") throw new PermissionDeniedError(directoryId);

    const root = await this.requireRoot(directoryId);
    let trashDir: FileSystemDirectoryHandle;
    let trashFile: File;
    try {
      trashDir = await root.getDirectoryHandle(TRASH_DIR_NAME, { create: false });
      const trashHandle = await trashDir.getFileHandle(trashedFilename, { create: false });
      trashFile = await trashHandle.getFile();
    } catch (err) {
      if (isNotFoundError(err)) throw new FileMissingError(`${TRASH_DIR_NAME}/${trashedFilename}`);
      throw err;
    }

    const { segments, fileName } = splitPath(targetRelativePath);
    let targetDir = root;
    for (const seg of segments) {
      targetDir = await targetDir.getDirectoryHandle(seg, { create: true });
    }

    let finalName = fileName;
    try {
      await targetDir.getFileHandle(finalName, { create: false });
      finalName = withCollisionSuffix(fileName, itemId.slice(0, 6));
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
    }

    const destHandle = await targetDir.getFileHandle(finalName, { create: true });
    const writable = await destHandle.createWritable();
    await writable.write(trashFile);
    await writable.close();

    const verified = await destHandle.getFile();
    if (verified.size !== trashFile.size) {
      await targetDir.removeEntry(finalName).catch(() => undefined);
      throw new ByteMismatchError(trashFile.size, verified.size);
    }

    await trashDir.removeEntry(trashedFilename);
    const restoredPath = segments.length > 0 ? `${segments.join("/")}/${finalName}` : finalName;
    return { restoredPath };
  }

  async deleteFromTrash(directoryId: string, trashedFilename: string): Promise<void> {
    const perm = await this.ensureWritePermission(directoryId);
    if (perm !== "granted") throw new PermissionDeniedError(directoryId);

    const root = await this.requireRoot(directoryId);
    try {
      const trashDir = await root.getDirectoryHandle(TRASH_DIR_NAME, { create: false });
      await trashDir.removeEntry(trashedFilename);
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
    }
  }
}
