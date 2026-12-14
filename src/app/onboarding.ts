import type { ItemProjection } from "../platform/ports.ts";

export interface OnboardingState {
  completed: boolean;
  decisions: Record<string, "agree" | "disagree">;
  targetBatchSize: number;
}

const STORAGE_KEY = "gulp.onboarding.v1";

export function loadOnboardingState(): OnboardingState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { completed: false, decisions: {}, targetBatchSize: 5 };
    }
    const parsed = JSON.parse(raw) as Partial<OnboardingState>;
    return {
      completed: Boolean(parsed.completed),
      decisions: parsed.decisions ?? {},
      targetBatchSize: typeof parsed.targetBatchSize === "number" ? parsed.targetBatchSize : 5,
    };
  } catch {
    return { completed: false, decisions: {}, targetBatchSize: 5 };
  }
}

export function saveOnboardingState(state: OnboardingState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues in restricted browsing modes
  }
}

export function pickCalibrationBatch(projections: ItemProjection[], limit = 5): ItemProjection[] {
  const triaged = projections.filter((p) => p.state === "triaged");
  const safe = triaged.filter((p) => p.verdictTier === "safe");
  const review = triaged.filter((p) => p.verdictTier === "review");
  const keep = triaged.filter((p) => p.verdictTier === "keep");
  return [...safe, ...review, ...keep].slice(0, limit);
}

export function computeCalibrationStats(
  state: OnboardingState,
  batch: ItemProjection[],
): { total: number; answered: number; agreed: number; readyToUnlock: boolean } {
  const total = batch.length;
  let answered = 0;
  let agreed = 0;
  for (const item of batch) {
    const d = state.decisions[item.id];
    if (d) {
      answered++;
      if (d === "agree") agreed++;
    }
  }
  return {
    total,
    answered,
    agreed,
    readyToUnlock: state.completed || (total > 0 && answered >= total),
  };
}
