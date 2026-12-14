import { describe, expect, it } from "vitest";
import { MemoryFolderAdapter } from "./fs-memory.ts";
import { ByteMismatchError, FileMissingError } from "./ports.ts";

describe("MemoryFolderAdapter (.gulp-trash protocol)", () => {
  it("skips dot-folders during scan and moves/restores nested files cleanly", async () => {
    const fs = new MemoryFolderAdapter();
    fs.seedFile("dir-1", "sub/shot.png", new Uint8Array([1, 2, 3, 4]));
    fs.seedFile("dir-1", ".gulp-trash/old.png", new Uint8Array([9, 9]));
    fs.seedFile("dir-1", "notes.txt", new Uint8Array([5]));

    const scanned: string[] = [];
    for await (const file of fs.scanImages("dir-1")) {
      scanned.push(file.relativePath);
    }
    expect(scanned).toEqual(["sub/shot.png"]);

    const { trashedFilename } = await fs.moveToTrash("dir-1", "sub/shot.png", "item123456");
    expect(fs.hasFile("dir-1", "sub/shot.png")).toBe(false);
    expect(fs.hasTrashedFile("dir-1", trashedFilename)).toBe(true);

    // Seed a newer file at the original path to test collision-safe restore
    fs.seedFile("dir-1", "sub/shot.png", new Uint8Array([7, 7]));
    const { restoredPath } = await fs.restoreFromTrash(
      "dir-1",
      trashedFilename,
      "sub/shot.png",
      "item123456",
    );
    expect(restoredPath).toBe("sub/shot (restored item12).png");
    expect(fs.hasFile("dir-1", restoredPath)).toBe(true);
    expect(fs.hasFile("dir-1", "sub/shot.png")).toBe(true);
  });

  it("aborts move without deleting original when byte verification fails", async () => {
    const fs = new MemoryFolderAdapter();
    fs.seedFile("dir-1", "keep.png", new Uint8Array([10, 20, 30]));
    fs.simulateWriteCorruption = true;

    await expect(fs.moveToTrash("dir-1", "keep.png", "abcd1234")).rejects.toThrow(
      ByteMismatchError,
    );
    expect(fs.hasFile("dir-1", "keep.png")).toBe(true);
  });

  it("throws FileMissingError when file was removed outside Gulp", async () => {
    const fs = new MemoryFolderAdapter();
    fs.setPermission("dir-1", "granted");
    await expect(fs.moveToTrash("dir-1", "gone.png", "id1")).rejects.toThrow(FileMissingError);
  });
});
