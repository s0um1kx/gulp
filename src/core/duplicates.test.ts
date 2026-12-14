import { describe, expect, it } from "vitest";
import {
  assignDuplicates,
  findBurstCaptures,
  hammingDistanceHex,
  type DuplicateCandidate,
} from "./duplicates.ts";

function makeCandidate(overrides: Partial<DuplicateCandidate> & { id: string }): DuplicateCandidate {
  return {
    sha256: `sha-${overrides.id}`,
    dhash: null,
    width: 1080,
    height: 2400,
    capturedAt: 1000,
    relativePath: `${overrides.id}.png`,
    originalFilename: `${overrides.id}.png`,
    ...overrides,
  };
}

describe("duplicates", () => {
  it("computes Hamming distance over 64-bit hex dHash strings", () => {
    expect(hammingDistanceHex("0000000000000000", "0000000000000000")).toBe(0);
    expect(hammingDistanceHex("0000000000000000", "000000000000000f")).toBe(4);
  });

  it("keeps the earliest exact duplicate as survivor and never marks both safe", () => {
    const a = makeCandidate({ id: "a", sha256: "same", capturedAt: 2000, relativePath: "sub/a.png", originalFilename: "a.png" });
    const b = makeCandidate({ id: "b", sha256: "same", capturedAt: 1000, relativePath: "b.png", originalFilename: "b.png" });

    const result = assignDuplicates([a, b]);
    expect(result.has("b")).toBe(false);
    expect(result.get("a")).toEqual({
      survivorId: "b",
      survivorFilename: "b.png",
      matchKind: "exact",
    });
  });

  it("breaks ties deterministically by path length then lexicographical order", () => {
    const nested = makeCandidate({ id: "1", sha256: "same", capturedAt: 1000, relativePath: "nested/z.png", originalFilename: "z.png" });
    const topZ = makeCandidate({ id: "2", sha256: "same", capturedAt: 1000, relativePath: "z.png", originalFilename: "z.png" });
    const topA = makeCandidate({ id: "3", sha256: "same", capturedAt: 1000, relativePath: "a.png", originalFilename: "a.png" });

    const result = assignDuplicates([nested, topZ, topA]);
    expect(result.has("3")).toBe(false);
    expect(result.get("1")?.survivorId).toBe("3");
    expect(result.get("2")?.survivorId).toBe("3");
  });

  it("groups near duplicates with dHash distance <= 6 and matching aspect ratio", () => {
    const first = makeCandidate({ id: "orig", dhash: "ffff0000ffff0000", capturedAt: 100 });
    const near = makeCandidate({ id: "near", dhash: "ffff0000ffff0003", capturedAt: 200 });
    const differentAspect = makeCandidate({ id: "wide", dhash: "ffff0000ffff0000", width: 1920, height: 1080, capturedAt: 300 });

    const result = assignDuplicates([first, near, differentAspect]);
    expect(result.has("orig")).toBe(false);
    expect(result.get("near")?.matchKind).toBe("near");
    expect(result.has("wide")).toBe(false);
  });

  it("detects burst captures taken within 90s of an earlier screenshot", () => {
    const a = makeCandidate({ id: "a", capturedAt: 100_000 });
    const b = makeCandidate({ id: "b", capturedAt: 109_000 });
    const c = makeCandidate({ id: "c", capturedAt: 500_000 });
    const bursts = findBurstCaptures([a, b, c], new Set());
    expect(bursts.get("b")).toEqual({
      earlierId: "a",
      earlierFilename: "a.png",
      deltaSeconds: 9,
    });
    expect(bursts.has("c")).toBe(false);
  });
});
