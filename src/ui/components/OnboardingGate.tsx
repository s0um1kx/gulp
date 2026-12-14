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

export function OnboardingGate({
  batch,
  state,
  stats,
  onDecide,
  onComplete,
}: OnboardingGateProps) {
  if (state.completed || batch.length === 0) return null;

  return (
    <section className="rounded-2xl border border-sky-500/30 bg-slate-900/90 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Quick trust check ({stats.answered}/{stats.total} reviewed)
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Confirm {stats.total} sample verdicts before unlocking bulk trash moves. You agreed with{" "}
            {stats.agreed} of {stats.answered} so far.
          </p>
        </div>

        {stats.readyToUnlock && (
          <button
            type="button"
            onClick={onComplete}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
          >
            Unlock bulk cleanup ({stats.agreed}/{stats.total} agreed)
          </button>
        )}
      </div>

      <div className="mt-4 grid gap-2.5">
        {batch.map((item) => {
          const decision = state.decisions[item.id];
          return (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-sm"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-200">
                    {TIER_LABEL[item.verdictTier]}
                  </span>
                  <span className="truncate font-medium text-slate-200">
                    {item.originalFilename ?? item.id}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-slate-400">{item.reasonLine}</p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onDecide(item.id, "agree")}
                  className={`rounded-lg px-3 py-1 text-xs font-medium ${
                    decision === "agree"
                      ? "bg-emerald-500 text-slate-950"
                      : "border border-slate-700 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  Agree
                </button>
                <button
                  type="button"
                  onClick={() => onDecide(item.id, "disagree")}
                  className={`rounded-lg px-3 py-1 text-xs font-medium ${
                    decision === "disagree"
                      ? "bg-rose-500 text-white"
                      : "border border-slate-700 text-slate-300 hover:bg-slate-800"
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
