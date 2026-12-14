import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

interface DraggableStickerProps {
  label: string;
}

function DraggableBookmarkSticker({ label }: DraggableStickerProps) {
  const [offset, setOffset] = useState({ x: 0, y: 0, rotate: -4 });
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    startRef.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
    setDragging(true);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging || !startRef.current) return;
    const dx = Math.max(-72, Math.min(72, e.clientX - startRef.current.x));
    const dy = Math.max(-56, Math.min(56, e.clientY - startRef.current.y));
    setOffset({ x: dx, y: dy, rotate: dx * 0.14 - 4 });
  };

  const handlePointerUp = () => {
    setDragging(false);
    startRef.current = null;
    setOffset({ x: 0, y: 0, rotate: -4 });
  };

  return (
    <div
      role="presentation"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      title="Drag me"
      style={{
        transform: `translate3d(${offset.x}px, ${offset.y}px, 0) rotate(${offset.rotate}deg)`,
        transition: dragging
          ? "none"
          : "transform 480ms cubic-bezier(0.34, 1.4, 0.64, 1)",
      }}
      className="floating-chip absolute right-5 bottom-5 z-20 cursor-grab select-none touch-none active:cursor-grabbing"
    >
      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#4096F7] text-[11px] font-semibold text-white">
        G
      </span>
      <span>{label}</span>
    </div>
  );
}

interface LandingPageProps {
  supportsDirectoryPicker: boolean;
  dragActive: boolean;
  indexedCount: number;
  onOpenApp: () => void;
  onPickFolder: () => void;
  onImportFiles: () => void;
}

export function LandingPage({
  supportsDirectoryPicker,
  dragActive,
  indexedCount,
  onOpenApp,
  onPickFolder,
  onImportFiles,
}: LandingPageProps) {
  return (
    <div className="space-y-16 pt-4">
      <section className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="space-y-6 lg:col-span-5">
          <h1 className="heading-editorial animate-fade-up text-[42px] sm:text-[54px] lg:text-[62px]">
            Clear what expired.
          </h1>
          <p
            className="animate-fade-up max-w-[40ch] text-[16px] leading-[1.6] text-[#5B616E] sm:text-[18px]"
            style={{ animationDelay: "120ms" }}
          >
            Local-first screenshot triage in your browser. Every delete suggestion comes with
            plain-English proof and a 30-day undo folder.
          </p>

          <div
            className="animate-fade-up flex flex-wrap items-center gap-3 pt-1"
            style={{ animationDelay: "200ms" }}
          >
            {indexedCount > 0 ? (
              <>
                <button
                  type="button"
                  onClick={onOpenApp}
                  className="btn-pill-primary px-6 py-3 text-[15px]"
                >
                  Open workspace ({indexedCount})
                </button>
                <button
                  type="button"
                  onClick={supportsDirectoryPicker ? onPickFolder : onImportFiles}
                  className="btn-pill-secondary px-5 py-3 text-[15px]"
                >
                  {supportsDirectoryPicker ? "Pick new folder" : "Import more"}
                </button>
              </>
            ) : supportsDirectoryPicker ? (
              <>
                <button
                  type="button"
                  onClick={onPickFolder}
                  className="btn-pill-primary px-6 py-3 text-[15px]"
                >
                  Pick screenshots folder
                </button>
                <button
                  type="button"
                  onClick={onImportFiles}
                  className="btn-pill-secondary px-5 py-3 text-[15px]"
                >
                  Import screenshots
                </button>
                <button
                  type="button"
                  onClick={onOpenApp}
                  className="btn-pill-secondary px-5 py-3 text-[15px]"
                >
                  Open workspace
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onImportFiles}
                  className="btn-pill-primary px-6 py-3 text-[15px]"
                >
                  Import screenshots
                </button>
                <button
                  type="button"
                  onClick={onOpenApp}
                  className="btn-pill-secondary px-5 py-3 text-[15px]"
                >
                  Open workspace
                </button>
              </>
            )}
          </div>
        </div>

        <div className="lg:col-span-7">
          <div
            className={`stage-plinth animate-device-rise relative flex min-h-[470px] flex-col items-center justify-end overflow-hidden px-6 pt-10 transition-colors sm:min-h-[540px] sm:px-10 ${
              dragActive ? "ring-2 ring-[#4096F7] ring-offset-2" : ""
            }`}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(255,255,255,0.85),transparent_70%)]"
            />

            <div
              className="floating-chip absolute top-7 left-6 z-10 hidden sm:inline-flex"
              style={{ transform: "rotate(-2.5deg)" }}
            >
              <span className="h-2 w-2 rounded-full bg-[#4096F7]" />
              <span>Expired OTP · 14 Oct</span>
            </div>
            <div
              className="floating-chip absolute top-14 right-7 z-10 hidden sm:inline-flex"
              style={{ transform: "rotate(2.2deg)" }}
            >
              <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
              <span>Link detected</span>
            </div>
            <div
              className="floating-chip absolute bottom-24 left-6 z-10 hidden sm:inline-flex"
              style={{ transform: "rotate(1.8deg)" }}
            >
              <span className="h-2 w-2 rounded-full bg-[#8A909E]" />
              <span>Protected · Chat</span>
            </div>

            <div className="ambient-float relative z-10 w-full max-w-[360px] translate-y-3 rounded-t-[44px] border border-[rgba(22,24,29,0.09)] bg-white p-4 pb-8 shadow-[var(--shadow-device)]">
              <div className="mx-auto mb-4 h-1.5 w-16 rounded-full bg-[#E5E7EB]" />

              <div className="mb-3 flex items-center justify-between px-1">
                <span className="heading-editorial text-[20px]">Gulp</span>
                <span className="rounded-full bg-[rgba(64,150,247,0.1)] px-2.5 py-1 text-[11px] font-medium text-[#1F74D8]">
                  30-day undo
                </span>
              </div>

              <div className="space-y-2.5">
                <div className="rounded-[18px] border border-[rgba(22,24,29,0.06)] bg-[#F8F9FB] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-[rgba(64,150,247,0.1)] px-2.5 py-0.5 text-[11px] font-medium text-[#1F74D8]">
                      Safe to delete
                    </span>
                    <span className="font-mono-tabular text-[11px] text-[#8A909E]">184 KB</span>
                  </div>
                  <p className="mt-2 text-[13px] font-medium text-[#16181D]">
                    Expired OTP code from 14 Oct 2025
                  </p>
                </div>

                <div className="rounded-[18px] border border-[rgba(22,24,29,0.06)] bg-[#F8F9FB] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-[rgba(245,158,11,0.12)] px-2.5 py-0.5 text-[11px] font-medium text-[#92400E]">
                      Review
                    </span>
                    <span className="font-mono-tabular text-[11px] text-[#8A909E]">412 KB</span>
                  </div>
                  <p className="mt-2 text-[13px] font-medium text-[#16181D]">
                    Link detected (amazon.in), check before deleting
                  </p>
                </div>

                <div className="rounded-[18px] border border-[rgba(22,24,29,0.06)] bg-[#F8F9FB] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-[#EFEFF2] px-2.5 py-0.5 text-[11px] font-medium text-[#3A3F4B]">
                      Keep
                    </span>
                    <span className="font-mono-tabular text-[11px] text-[#8A909E]">920 KB</span>
                  </div>
                  <p className="mt-2 text-[13px] font-medium text-[#16181D]">
                    Looks like a chat conversation, keeping it safe
                  </p>
                </div>
              </div>

              <div className="mt-4 text-center text-[12px] text-[#8A909E]">
                Or drop PNG, JPG, or WebP screenshots anywhere
              </div>
            </div>

            <DraggableBookmarkSticker label="30-day safety net" />
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <div className="rounded-[24px] border border-[rgba(22,24,29,0.06)] bg-[#F8F9FB] p-6">
          <span className="rounded-full bg-white px-3 py-1 text-[12px] font-medium text-[#5B616E] shadow-[var(--shadow-xs)]">
            Pass 1 & 2
          </span>
          <h2 className="heading-editorial mt-4 text-[24px]">Local OCR and hashes</h2>
          <p className="mt-2 text-[14px] leading-[1.6] text-[#5B616E]">
            Exact SHA-256 and perceptual dHash spot copies in seconds, then offline WASM OCR reads
            dates and codes inside your browser.
          </p>
        </div>

        <div className="rounded-[24px] border border-[rgba(22,24,29,0.06)] bg-[#F8F9FB] p-6">
          <span className="rounded-full bg-white px-3 py-1 text-[12px] font-medium text-[#5B616E] shadow-[var(--shadow-xs)]">
            Hard guardrails
          </span>
          <h2 className="heading-editorial mt-4 text-[24px]">Protected by default</h2>
          <p className="mt-2 text-[14px] leading-[1.6] text-[#5B616E]">
            Chats, low-text photos with faces, and financial or medical documents stay in Keep
            automatically.
          </p>
        </div>

        <div className="rounded-[24px] border border-[rgba(22,24,29,0.06)] bg-[#F8F9FB] p-6">
          <span className="rounded-full bg-white px-3 py-1 text-[12px] font-medium text-[#5B616E] shadow-[var(--shadow-xs)]">
            Reversible
          </span>
          <h2 className="heading-editorial mt-4 text-[24px]">30-day .gulp-trash</h2>
          <p className="mt-2 text-[14px] leading-[1.6] text-[#5B616E]">
            Desktop Chrome and Edge move confirmed shots into a local .gulp-trash folder with 1-tap
            Undo. Other browsers build a copy-ready cleanup list.
          </p>
        </div>
      </section>
    </div>
  );
}
