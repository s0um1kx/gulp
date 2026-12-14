interface ImportViewProps {
  supportsDirectoryPicker: boolean;
  dragActive: boolean;
  indexedCount: number;
  onOpenApp: () => void;
  onPickFolder: () => void;
  onImportFiles: () => void;
}

export function ImportView({
  supportsDirectoryPicker,
  dragActive,
  indexedCount,
  onOpenApp,
  onPickFolder,
  onImportFiles,
}: ImportViewProps) {
  return (
    <div className="mx-auto mt-6 flex w-full max-w-[560px] flex-col gap-7 sm:mt-16">
      <div>
        <h1 className="font-display m-0 text-[40px] leading-[0.98] font-extrabold tracking-[-0.04em] text-[var(--ink)] sm:text-[56px]">
          Pick your screenshot pile.
        </h1>
        <p className="mt-3.5 max-w-[44ch] text-[15px] leading-[1.45] text-[var(--soft)] sm:text-[17px]">
          Gulp sorts it into Safe to delete, Review and Keep, with a reason on every card.
        </p>
      </div>

      <div className="gulp-stack">
        <div className="gulp-bk" style={{ transform: "rotate(-3deg)" }} />
        <div className="gulp-bk" style={{ transform: "rotate(2deg)" }} />
        <div
          className={`gulp-fr items-center gap-3.5 border-2 border-dashed p-5 text-center transition-colors sm:px-7 sm:py-8 ${
            dragActive
              ? "border-[var(--ink)] bg-[var(--mist)]"
              : "border-[rgba(16,41,28,0.25)]"
          }`}
        >
          {supportsDirectoryPicker ? (
            <button
              type="button"
              onClick={onPickFolder}
              className="gulp-btn gulp-btn-primary min-h-[56px] w-full px-7 text-[16px] sm:w-auto"
            >
              Pick a screenshots folder
            </button>
          ) : (
            <button
              type="button"
              onClick={onImportFiles}
              className="gulp-btn gulp-btn-primary min-h-[56px] w-full px-7 text-[16px]"
            >
              Choose screenshots
            </button>
          )}

          <p className="m-0 text-[15px] text-[var(--soft)] sm:text-[16px]">
            {supportsDirectoryPicker ? "or drop screenshots here" : "From your gallery or files"}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {supportsDirectoryPicker && (
              <button type="button" onClick={onImportFiles} className="gulp-btn gulp-btn-sm">
                Choose files instead
              </button>
            )}
            {indexedCount > 0 && (
              <button
                type="button"
                onClick={onOpenApp}
                className="gulp-btn gulp-btn-lily gulp-btn-sm"
              >
                Open workspace ({indexedCount})
              </button>
            )}
          </div>

          {supportsDirectoryPicker && (
            <p className="m-0 max-w-[40ch] text-[14px] text-[var(--soft)]">
              Folder cleanup works in Chrome, Edge and other Chromium browsers. Other browsers can
              pick files instead.
            </p>
          )}
        </div>
      </div>

      {!supportsDirectoryPicker && (
        <div className="gulp-fr gap-1.5 border border-[var(--line)] p-4 shadow-none">
          <b className="text-[15px] font-semibold">On phones, Gulp works on copies</b>
          <p className="m-0 text-[14px] text-[var(--soft)]">
            Browsers can&apos;t delete from your gallery. Gulp keeps its own copies and tells you
            what&apos;s ready to clear in Google or Apple Photos.
          </p>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <p className="m-0 text-[14px] text-[var(--soft)]">
          No uploads needed. Everything stays on your device.
        </p>
        <div className="flex flex-wrap gap-2">
          <span className="gulp-chip gulp-chip-neutral">Runs on your device</span>
          <span className="gulp-chip gulp-chip-neutral">No accounts</span>
          <span className="gulp-chip gulp-chip-neutral">You confirm every delete</span>
        </div>
      </div>
    </div>
  );
}
