export function normalizeOcrText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u2012\u2013\u2014\u2015\u2212]/g, "-")
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Corrects common OCR character-to-digit confusions inside numeric code candidates
 * only when the majority of characters are already digits.
 */
export function fixDigitConfusions(token: string): string {
  const cleaned = token.trim();
  const digitCount = (cleaned.match(/\d/g) ?? []).length;
  if (digitCount * 2 < cleaned.length) {
    return cleaned;
  }
  return cleaned
    .replace(/[Oo]/g, "0")
    .replace(/[Il|]/g, "1")
    .replace(/S/g, "5")
    .replace(/B/g, "8");
}

/**
 * Deduplicates identical adjacent boundary lines produced by overlapping vertical OCR tiles.
 */
export function dedupeTileOverlap(tileTexts: string[]): string {
  const merged: string[] = [];
  for (const tile of tileTexts) {
    const lines = normalizeOcrText(tile)
      .split("\n")
      .filter((line) => line.length > 0);
    if (lines.length === 0) continue;

    if (merged.length === 0) {
      merged.push(...lines);
      continue;
    }

    const maxOverlap = Math.min(8, merged.length, lines.length);
    let overlap = 0;
    for (let k = maxOverlap; k >= 1; k--) {
      let matches = true;
      for (let i = 0; i < k; i++) {
        if (merged[merged.length - k + i] !== lines[i]) {
          matches = false;
          break;
        }
      }
      if (matches) {
        overlap = k;
        break;
      }
    }
    merged.push(...lines.slice(overlap));
  }
  return merged.join("\n");
}

/**
 * Extracts a clean, human-readable 1-line snippet from OCR output while skipping
 * UI symbol/border noise lines.
 */
export function buildOcrGist(normalizedText: string, maxLen = 140): string {
  const lines = normalizedText
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => {
      const alphaNum = (l.match(/[A-Za-z0-9]/g) ?? []).length;
      return alphaNum >= 4 && alphaNum * 2 >= l.length;
    });

  if (lines.length === 0) return "";
  const joined = lines.slice(0, 3).join(" · ");
  return joined.length <= maxLen ? joined : `${joined.slice(0, maxLen - 3).trimEnd()}...`;
}
