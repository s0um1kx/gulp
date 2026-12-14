import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { assignDuplicates } from "../src/core/duplicates.ts";
import { evaluateScreenshot } from "../src/core/verdict.ts";
import type { EvalDataset, EvalItem, GroundTruthCategory } from "./types.ts";

const GUARDRAIL_CATEGORIES = new Set<GroundTruthCategory>([
  "chat",
  "photo_or_face",
  "financial_medical_legal",
]);

interface SplitMetrics {
  total: number;
  safeCount: number;
  mustKeepCount: number;
  falseSafeCount: number;
  guardrailTotal: number;
  guardrailFalseSafe: number;
  perCategory: Record<string, { total: number; markedSafe: number; falseSafe: number }>;
}

function evaluateSplit(items: EvalItem[], nowMs: number, minMeanConf: number): SplitMetrics {
  const dupMap = assignDuplicates(
    items.map((item) => ({
      id: item.id,
      ...item.cachedInput,
    })),
  );

  const metrics: SplitMetrics = {
    total: items.length,
    safeCount: 0,
    mustKeepCount: 0,
    falseSafeCount: 0,
    guardrailTotal: 0,
    guardrailFalseSafe: 0,
    perCategory: {},
  };

  for (const item of items) {
    const result = evaluateScreenshot(
      {
        id: item.id,
        ocrText: item.cachedInput.ocrText,
        ocrMeanConf: item.cachedInput.ocrMeanConf,
        ocrMinCodeConf: item.cachedInput.ocrMinCodeConf,
        width: item.cachedInput.width,
        height: item.cachedInput.height,
        capturedAt: item.cachedInput.capturedAt,
        duplicateOf: dupMap.get(item.id),
        minMeanConf,
      },
      nowMs,
    );

    const catStats = (metrics.perCategory[item.groundTruthCategory] ??= {
      total: 0,
      markedSafe: 0,
      falseSafe: 0,
    });
    catStats.total++;

    const markedSafe = result.verdictTier === "safe";
    if (markedSafe) {
      metrics.safeCount++;
      catStats.markedSafe++;
    }
    if (item.groundTruthTier === "must_keep") {
      metrics.mustKeepCount++;
      if (markedSafe) {
        metrics.falseSafeCount++;
        catStats.falseSafe++;
      }
    }
    if (GUARDRAIL_CATEGORIES.has(item.groundTruthCategory)) {
      metrics.guardrailTotal++;
      if (markedSafe) metrics.guardrailFalseSafe++;
    }
  }

  return metrics;
}

function pct(k: number, n: number): string {
  if (n === 0) return "0.0%";
  return `${((k / n) * 100).toFixed(1)}%`;
}

function main() {
  const datasetPath = resolve("eval/public/dataset.json");
  const dataset = JSON.parse(readFileSync(datasetPath, "utf8")) as EvalDataset;
  const nowMs = Date.parse(dataset.referenceNowIso);

  const tuneItems = dataset.items.filter((i) => i.split === "tune");
  const testItems = dataset.items.filter((i) => i.split === "test");

  console.log("=== Gulp Public Eval (src/core direct) ===");
  console.log(`Reference timestamp: ${dataset.referenceNowIso}`);
  console.log(`Split sizes: tune=${tuneItems.length}, test=${testItems.length}\n`);

  console.log("--- Experiment 1: Tune Threshold Sweep (minMeanConf) ---");
  for (const threshold of [45, 50, 55, 60, 65, 70, 75, 80]) {
    const m = evaluateSplit(tuneItems, nowMs, threshold);
    console.log(
      `minMeanConf=${threshold} | coverage=${m.safeCount}/${m.total} (${pct(m.safeCount, m.total)}) | false_safe_of_safe=${m.falseSafeCount}/${m.safeCount} (${pct(m.falseSafeCount, m.safeCount)}) | false_safe_of_keep=${m.falseSafeCount}/${m.mustKeepCount} (${pct(m.falseSafeCount, m.mustKeepCount)})`,
    );
  }

  const lockedThreshold = 55;
  console.log(`\n--- Held-Out Test Evaluation (locked minMeanConf=${lockedThreshold}) ---`);
  const testMetrics = evaluateSplit(testItems, nowMs, lockedThreshold);
  console.log(
    `Coverage (Safe): ${testMetrics.safeCount}/${testMetrics.total} (${pct(testMetrics.safeCount, testMetrics.total)})`,
  );
  console.log(
    `False-safe rate (of Safe): ${testMetrics.falseSafeCount}/${testMetrics.safeCount} (${pct(testMetrics.falseSafeCount, testMetrics.safeCount)})`,
  );
  console.log(
    `Guardrail false-safe: ${testMetrics.guardrailFalseSafe}/${testMetrics.guardrailTotal} (${pct(testMetrics.guardrailFalseSafe, testMetrics.guardrailTotal)})`,
  );

  console.log("\nPer-category breakdown (test):");
  for (const [cat, stats] of Object.entries(testMetrics.perCategory)) {
    console.log(
      `  ${cat}: markedSafe=${stats.markedSafe}/${stats.total}, falseSafe=${stats.falseSafe}/${stats.total}`,
    );
  }

  const falseSafeRatio =
    testMetrics.safeCount > 0 ? testMetrics.falseSafeCount / testMetrics.safeCount : 0;
  if (testMetrics.guardrailFalseSafe > 0 || falseSafeRatio > 0.02) {
    console.error("\nFAIL: False-safe target exceeded on held-out test set.");
    process.exitCode = 1;
  }
}

main();
