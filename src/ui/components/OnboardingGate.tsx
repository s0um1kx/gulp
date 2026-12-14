import type { OnboardingState } from "../../app/onboarding.ts";
import type { ItemProjection } from "../../platform/ports.ts";

interface OnboardingGateProps {
  batch: ItemProjection[];
  state: OnboardingState;
  stats: { total: number; answered: number; agreed: number; readyToUnlock: boolean };
  onDecide: (id: string, decision: "agree" | "disagree") => void;
  onComplete: () => void;
}

const TIER_LABEL: Record<ItemProjection["verdictTier"], string> = {
  safe: "Safe to delete",
  review: "Review",
  keep: "Keep",
};

const TIER_CHIP: Record<ItemProjection["verdictTier"], string> = {
  safe: "gulp-chip-safe",
  review: "gulp-chip-review",
  keep: "gulp-chip-keep",
};

export function OnboardingGate({
  batch,
  state,
  stats,
  onDecide,
  onComplete,
}: OnboardingGateProps) {
  if (state.completed || batch.length === 0) return null;

  return (
    <section className="gulp-fr p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display m-0 text-[22px] font-extrabold tracking-[-0.04em]">
              Quick gut check
            </h2>
            <span className="gulp-chip gulp-chip-neutral font-mono-tabular text-[13px]">
              {stats.answered}/{stats.total} reviewed
            </span>
          </div>
          <p className="mt-1.5 text-[14px] text-[var(--soft)]">
            Confirm {stats.total} sample verdicts before unlocking bulk cleanup. You agreed with{" "}
            <span className="font-mono-tabular font-semibold text-[var(--ink)]">
              {stats.agreed} of {stats.answered}
            </span>{" "}
            so far.
          </p>
        </div>

        {stats.readyToUnlock && (
          <button type="button" onClick={onComplete} className="gulp-btn gulp-btn-lily">
            Unlock bulk cleanup ({stats.agreed}/{stats.total} agreed)
          </button>
        )}
      </div>

      <div className="mt-2 flex flex-col">
        {batch.map((item, idx) => {
          const decision = state.decisions[item.id];
          return (
            <div
              key={item.id}
              className={`gulp-row flex-wrap ${idx === 0 ? "border-t-0" : ""}`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`gulp-chip text-[12.5px] ${TIER_CHIP[item.verdictTier]}`}>
                    {TIER_LABEL[item.verdictTier]}
                  </span>
                  <span className="truncate font-semibold text-[var(--ink)]">
                    {item.originalFilename ?? item.id}
                  </span>
                </div>
                <p className="mt-1 truncate text-[13px] text-[var(--soft)]">{item.reasonLine}</p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onDecide(item.id, "agree")}
                  className={`gulp-btn gulp-btn-sm ${
                    decision === "agree" ? "gulp-btn-primary" : ""
                  }`}
                >
                  Agree
                </button>
                <button
                  type="button"
                  onClick={() => onDecide(item.id, "disagree")}
                  className={`gulp-btn gulp-btn-sm ${
                    decision === "disagree"
                      ? "border-[var(--amber)] bg-[var(--amber)] text-[var(--ink)]"
                      : ""
                  }`}
                >
                  Disagree
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
