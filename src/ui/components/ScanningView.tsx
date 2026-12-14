import type { PipelineProgress } from "../../app/pipeline.ts";
import type { ItemProjection } from "../../platform/ports.ts";

interface ScanningViewProps {
  progress: PipelineProgress;
  projections: ItemProjection[];
}

export function ScanningView({ progress, projections }: ScanningViewProps) {
  const total = Math.max(progress.total, projections.length, 1);
  const done =
    progress.phase === "ocr"
      ? Math.min(total, progress.completed)
      : progress.phase === "hashing"
        ? progress.completed
        : projections.filter((p) => p.state === "triaged").length;
  const currentIndex =
    progress.phase === "ocr" ? Math.min(total, done + 1) : Math.min(total, done);
  const pct = Math.min(100, Math.max(6, Math.round((done / total) * 100)));

  const exactCopies = projections.filter((p) =>
    p.ruleEvidence.some((e) => e.startsWith("duplicate_exact:")),
  ).length;
  const nearDupes = projections.filter((p) =>
    p.ruleEvidence.some((e) => e.startsWith("duplicate_near:")),
  ).length;

  return (
    <div className="mx-auto flex w-full max-w-[420px] flex-col gap-[18px] pt-4 pb-10">
      <h2 className="font-display m-0 text-[34px] leading-none font-extrabold tracking-[-0.04em]">
        {progress.phase === "scanning"
          ? "Scanning folder..."
          : `Scanning ${total} screenshot${total === 1 ? "" : "s"}`}
      </h2>

      <div className="flex flex-col gap-2">
        <div className="h-[10px] overflow-hidden rounded-[5px] bg-[var(--pill-bg)]">
          <div
            className="h-[10px] rounded-[5px] bg-[var(--lily)] transition-[width] duration-200"
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="m-0 text-[14px] text-[var(--soft)]">
          {progress.phase === "hashing"
            ? `${done} of ${total} hashed`
            : `${done} of ${total} read`}
        </p>
      </div>

      <div className="gulp-stack">
        <div className="gulp-bk" style={{ transform: "rotate(-4deg)" }} />
        <div className="gulp-bk" style={{ transform: "rotate(3deg)" }} />
        <div className="gulp-fr gap-2.5">
          <div className="gulp-tp gulp-tp-mist relative h-[150px]">
            <span className="gulp-chip absolute top-2.5 left-2.5 bg-white text-[13px]">
              {progress.phase === "hashing" ? "Checking copies" : "Reading text"}
            </span>
            <i />
            <i />
            <div className="absolute right-0 left-0 top-[92px] h-[3px] bg-[var(--lily)]" />
          </div>
          <b className="truncate px-1 text-[16px] font-semibold">
            {progress.currentName
              ? progress.currentName
              : `Screenshot ${currentIndex} of ${total}`}
          </b>
        </div>
      </div>

      <div className="mt-1.5 flex flex-col">
        <div className="gulp-row">
          <span className="text-[var(--soft)]">Exact copies found</span>
          <b className="font-mono-tabular">{exactCopies}</b>
        </div>
        <div className="gulp-row">
          <span className="text-[var(--soft)]">Near duplicates found</span>
          <b className="font-mono-tabular">{nearDupes}</b>
        </div>
        <div className="gulp-row border-b border-[var(--line)]">
          <span className="text-[var(--soft)]">Text read</span>
          <b className="font-mono-tabular">
            {done} of {total}
          </b>
        </div>
      </div>

      <p className="m-0 text-[14px] text-[var(--soft)]">
        Progress is saved, so you can pick this up if the tab closes.
      </p>
    </div>
  );
}
