import type { ScreenshotItem } from "./types.ts";

export function exportMarkdownReport(items: ScreenshotItem[], nowMs: number): string {
  const dateStr = new Date(nowMs).toISOString().slice(0, 10);
  const trashed = items.filter((i) => i.state === "trashed");
  const safe = items.filter((i) => i.state === "triaged" && i.verdictTier === "safe");
  const wrongSafe = items.filter((i) => i.userFeedback === "wrongly_marked_safe");

  const lines: string[] = [
    `# Gulp Triage Report (${dateStr})`,
    "",
    `- Total indexed: ${items.length}`,
    `- Safe to delete (pending): ${safe.length}`,
    `- In 30-day trash: ${trashed.length}`,
    `- Marked wrongly safe by user: ${wrongSafe.length}`,
    "",
  ];

  if (wrongSafe.length > 0) {
    lines.push("## Wrongly marked safe log");
    for (const item of wrongSafe) {
      lines.push(
        `- ${item.originalFilename ?? item.id} | ${item.verdictCategory} | ${item.reasonLine}`,
      );
    }
    lines.push("");
  }

  if (trashed.length > 0) {
    lines.push("## Trashed items");
    for (const item of trashed) {
      lines.push(
        `- ${item.originalFilename ?? item.id} (${item.byteSize} bytes) — ${item.reasonLine}`,
      );
    }
  }

  return lines.join("\n");
}

export function exportJsonReport(items: ScreenshotItem[], nowMs: number): string {
  const sanitized = items.map((item) => ({
    id: item.id,
    filename: item.originalFilename,
    sourceMode: item.sourceMode,
    state: item.state,
    byteSize: item.byteSize,
    capturedAt: item.capturedAt,
    verdictTier: item.verdictTier,
    verdictCategory: item.verdictCategory,
    reasonLine: item.reasonLine,
    ruleEvidence: item.ruleEvidence,
    ocrMeanConf: item.ocrMeanConf,
    ocrMinCodeConf: item.ocrMinCodeConf,
    userFeedback: item.userFeedback,
    trashedAt: item.trashedAt,
    purgeAfterAt: item.purgeAfterAt,
  }));

  return JSON.stringify(
    {
      exportedAt: new Date(nowMs).toISOString(),
      total: sanitized.length,
      wronglyMarkedSafeCount: sanitized.filter((i) => i.userFeedback === "wrongly_marked_safe")
        .length,
      items: sanitized,
    },
    null,
    2,
  );
}

/**
 * Generates a plain-text checklist for Browser Copy Mode users to manually delete
 * matching screenshots from Apple/Google Photos.
 */
export function exportCopyModeGalleryChecklist(items: ScreenshotItem[]): string {
  const candidates = items.filter(
    (i) => i.sourceMode === "file_import" && (i.state === "trashed" || i.verdictTier === "safe"),
  );
  if (candidates.length === 0) {
    return "No Browser Copy Mode items ready to delete from your gallery.";
  }
  return candidates
    .map((item) => {
      const date = new Date(item.capturedAt).toISOString().slice(0, 10);
      return `${item.originalFilename ?? item.id} (${date}) — ${item.reasonLine}`;
    })
    .join("\n");
}
