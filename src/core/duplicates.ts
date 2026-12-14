import type { BurstReference, DuplicateReference } from "./types.ts";

export interface DuplicateCandidate {
  id: string;
  sha256: string;
  dhash: string | null;
  width: number;
  height: number;
  capturedAt: number;
  relativePath: string | null;
  originalFilename: string | null;
}

const HEX_POPCOUNT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4] as const;

export function hammingDistanceHex(a: string, b: string): number {
  if (a.length !== b.length || a.length === 0) return Number.POSITIVE_INFINITY;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    const na = Number.parseInt(a[i]!, 16);
    const nb = Number.parseInt(b[i]!, 16);
    if (Number.isNaN(na) || Number.isNaN(nb)) return Number.POSITIVE_INFINITY;
    dist += HEX_POPCOUNT[na ^ nb] ?? 0;
  }
  return dist;
}

function compareSurvivorOrder(a: DuplicateCandidate, b: DuplicateCandidate): number {
  if (a.capturedAt !== b.capturedAt) {
    return a.capturedAt - b.capturedAt;
  }
  const lenA = a.relativePath?.length ?? Number.MAX_SAFE_INTEGER;
  const lenB = b.relativePath?.length ?? Number.MAX_SAFE_INTEGER;
  if (lenA !== lenB) {
    return lenA - lenB;
  }
  const nameA = a.relativePath ?? a.originalFilename ?? a.id;
  const nameB = b.relativePath ?? b.originalFilename ?? b.id;
  if (nameA < nameB) return -1;
  if (nameA > nameB) return 1;
  return a.id.localeCompare(b.id);
}

function displayLabel(item: DuplicateCandidate): string {
  return item.originalFilename ?? item.relativePath ?? item.id;
}

function aspectsMatchWithin5Percent(a: DuplicateCandidate, b: DuplicateCandidate): boolean {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false;
  const ratioA = a.width / a.height;
  const ratioB = b.width / b.height;
  return Math.abs(ratioA - ratioB) / Math.max(ratioA, ratioB) <= 0.05;
}

/**
 * Groups exact (SHA-256) and near (dHash <= 6, aspect <= 5%) duplicates and picks one
 * deterministic survivor per cluster so both copies are never marked Safe.
 */
export function assignDuplicates(items: DuplicateCandidate[]): Map<string, DuplicateReference> {
  const assignments = new Map<string, DuplicateReference>();
  const bySha = new Map<string, DuplicateCandidate[]>();

  for (const item of items) {
    const bucket = bySha.get(item.sha256);
    if (bucket) {
      bucket.push(item);
    } else {
      bySha.set(item.sha256, [item]);
    }
  }

  const remainingForNearCheck: DuplicateCandidate[] = [];
  for (const cluster of bySha.values()) {
    cluster.sort(compareSurvivorOrder);
    const survivor = cluster[0]!;
    remainingForNearCheck.push(survivor);
    for (let i = 1; i < cluster.length; i++) {
      const copy = cluster[i]!;
      assignments.set(copy.id, {
        survivorId: survivor.id,
        survivorFilename: displayLabel(survivor),
        matchKind: "exact",
      });
    }
  }

  const remainingSorted = [...remainingForNearCheck]
    .filter((item) => item.dhash !== null && !isDegenerateDhash(item.dhash))
    .sort(compareSurvivorOrder);

  const claimedNear = new Set<string>();
  for (let i = 0; i < remainingSorted.length; i++) {
    const survivor = remainingSorted[i]!;
    if (claimedNear.has(survivor.id)) continue;

    for (let j = i + 1; j < remainingSorted.length; j++) {
      const candidate = remainingSorted[j]!;
      if (claimedNear.has(candidate.id)) continue;
      if (!aspectsMatchWithin5Percent(survivor, candidate)) continue;
      if (hammingDistanceHex(survivor.dhash!, candidate.dhash!) <= 6) {
        claimedNear.add(candidate.id);
        assignments.set(candidate.id, {
          survivorId: survivor.id,
          survivorFilename: displayLabel(survivor),
          matchKind: "near",
        });
      }
    }
  }

  return assignments;
}

function isDegenerateDhash(dhash: string): boolean {
  return dhash === "0000000000000000" || dhash === "ffffffffffffffff";
}

/**
 * Finds non-duplicate screenshots captured within windowMs (default 90s) of an earlier
 * screenshot with matching aspect ratio so burst shots surface in Review.
 */
export function findBurstCaptures(
  items: DuplicateCandidate[],
  excludedIds: Set<string>,
  windowMs = 90_000,
): Map<string, BurstReference> {
  const bursts = new Map<string, BurstReference>();
  const active = items
    .filter((i) => !excludedIds.has(i.id) && i.capturedAt > 0)
    .sort(compareSurvivorOrder);

  let anchor: DuplicateCandidate | null = null;
  for (const item of active) {
    if (
      anchor &&
      item.capturedAt > anchor.capturedAt &&
      item.capturedAt - anchor.capturedAt <= windowMs &&
      aspectsMatchWithin5Percent(anchor, item)
    ) {
      bursts.set(item.id, {
        earlierId: anchor.id,
        earlierFilename: displayLabel(anchor),
        deltaSeconds: Math.max(1, Math.round((item.capturedAt - anchor.capturedAt) / 1000)),
      });
    } else {
      anchor = item;
    }
  }
  return bursts;
}
