import type { CSSProperties } from "react";
import { GulpLogo } from "./GulpLogo.tsx";

interface LandingPageProps {
  supportsDirectoryPicker: boolean;
  dragActive: boolean;
  indexedCount: number;
  userEmail: string | null;
  onOpenApp: () => void;
  onOpenAuth: () => void;
  onPickFolder: () => void;
  onImportFiles: () => void;
}

type TiltStyle = CSSProperties & { "--r": string };

export function LandingPage({
  supportsDirectoryPicker,
  dragActive,
  indexedCount,
  userEmail,
  onOpenApp,
  onOpenAuth,
  onPickFolder,
  onImportFiles,
}: LandingPageProps) {
  const primaryAction = supportsDirectoryPicker ? onPickFolder : onImportFiles;
  const primaryLabel = supportsDirectoryPicker
    ? "Pick a screenshots folder"
    : "Choose screenshots";

  return (
    <div
      className={`gulp-lp min-h-screen transition-colors ${
        dragActive ? "ring-4 ring-inset ring-[var(--lily)]" : ""
      }`}
    >
      {/* Nav */}
      <div className="mx-auto max-w-[1160px] px-6 sm:px-8">
        <nav className="flex h-[72px] items-center justify-between gap-4">
          <a href="#top" className="no-underline">
            <GulpLogo />
          </a>

          <div className="hidden items-center gap-7 text-[16px] md:flex">
            <a href="#piles" className="text-[var(--soft)] no-underline hover:text-[var(--ink)]">
              How it works
            </a>
            <a href="#receipts" className="text-[var(--soft)] no-underline hover:text-[var(--ink)]">
              Receipts
            </a>
            <a href="#trust" className="text-[var(--soft)] no-underline hover:text-[var(--ink)]">
              Trust
            </a>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenAuth}
              className="gulp-btn min-h-[44px] bg-white px-4 text-[14px] sm:min-h-[48px] sm:text-[15px]"
            >
              {userEmail ? userEmail : "Sign in"}
            </button>
            <button
              type="button"
              onClick={indexedCount > 0 ? onOpenApp : primaryAction}
              className="gulp-btn gulp-btn-primary min-h-[44px] px-5 text-[15px] sm:min-h-[48px] sm:px-6 sm:text-[16px]"
            >
              {indexedCount > 0 ? `Open workspace (${indexedCount})` : "Try Gulp now"}
            </button>
          </div>
        </nav>
      </div>

      {/* Hero */}
      <header
        id="top"
        className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-12 px-6 pt-12 sm:px-8 sm:pt-16"
      >
        <div className="max-w-[640px] flex-[1_1_520px]">
          <span className="gulp-chip gulp-chip-neutral text-[14px]">
            Local-first. Open source.
          </span>
          <h1 className="font-display mt-[22px] text-[clamp(48px,8vw,104px)] leading-[0.96] font-extrabold tracking-[-0.045em] text-[var(--ink)]">
            delete without the dread.
          </h1>
          <p className="mt-6 max-w-[34ch] text-[20px] leading-[1.4] text-[var(--soft)] sm:text-[21px]">
            Gulp is the local-first AI that tells you which screenshots are safe to delete, shows
            its receipts, and lets you undo for 30 days.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={primaryAction}
              className="gulp-btn gulp-btn-primary min-h-[52px] px-6 text-[16px]"
            >
              {primaryLabel}
            </button>
            {supportsDirectoryPicker && (
              <button
                type="button"
                onClick={onImportFiles}
                className="gulp-btn min-h-[52px] bg-white px-5 text-[16px]"
              >
                Choose files
              </button>
            )}
            <button
              type="button"
              onClick={onOpenApp}
              className="gulp-btn min-h-[52px] bg-white px-5 text-[16px]"
            >
              {indexedCount > 0 ? `Open workspace (${indexedCount})` : "Open canvas"}
            </button>
          </div>

          <p className="mt-3.5 text-[15px] text-[var(--soft)]">
            Runs on your device. Nothing is uploaded. Or drop PNG, JPG, or WebP files anywhere.
          </p>
        </div>

        {/* Hero rising card deck */}
        <div className="relative h-[480px] w-full max-w-[420px] flex-[0_1_420px]">
          <div
            className="gulp-lp-card gulp-rise absolute left-0 top-[200px] w-[290px] sm:w-[320px]"
            style={{ "--r": "-6deg", animationDelay: "0.1s" } as TiltStyle}
          >
            <div className="flex h-[88px] flex-col justify-center gap-[9px] rounded-[16px] bg-[var(--tint-keep)] p-4">
              <i className="block h-[7px] w-[76%] rounded-[4px] bg-[rgba(16,41,28,0.18)]" />
              <i className="block h-[7px] w-[48%] rounded-[4px] bg-[rgba(16,41,28,0.18)]" />
            </div>
            <span className="gulp-chip gulp-chip-keep mt-[14px] mb-1.5 text-[14px]">Keep</span>
            <p className="m-0 text-[15px] leading-[1.4] text-[var(--ink)]">
              Keep: looks like a chat conversation
            </p>
          </div>

          <div
            className="gulp-lp-card gulp-rise absolute left-8 top-[100px] w-[290px] sm:left-[70px] sm:w-[320px]"
            style={{ "--r": "4deg", animationDelay: "0.3s" } as TiltStyle}
          >
            <div className="flex h-[88px] flex-col justify-center gap-[9px] rounded-[16px] bg-[var(--tint-review)] p-4">
              <i className="block h-[7px] w-[76%] rounded-[4px] bg-[rgba(16,41,28,0.18)]" />
              <i className="block h-[7px] w-[48%] rounded-[4px] bg-[rgba(16,41,28,0.18)]" />
            </div>
            <span className="gulp-chip gulp-chip-review mt-[14px] mb-1.5 text-[14px]">Review</span>
            <p className="m-0 text-[15px] leading-[1.4] text-[var(--ink)]">
              Link detected (amazon.in): verify the page still loads before deleting
            </p>
          </div>

          <div
            className="gulp-lp-card gulp-rise absolute left-3 top-0 w-[290px] sm:left-[30px] sm:w-[320px]"
            style={{ "--r": "-2deg", animationDelay: "0.5s" } as TiltStyle}
          >
            <div className="flex h-[88px] flex-col justify-center gap-[9px] rounded-[16px] bg-[var(--tint-safe)] p-4">
              <i className="block h-[7px] w-[76%] rounded-[4px] bg-[rgba(16,41,28,0.18)]" />
              <i className="block h-[7px] w-[48%] rounded-[4px] bg-[rgba(16,41,28,0.18)]" />
            </div>
            <span className="gulp-chip gulp-chip-safe mt-[14px] mb-1.5 text-[14px]">
              Safe to delete
            </span>
            <p className="m-0 text-[15px] leading-[1.4] text-[var(--ink)]">
              Expired: OTP code from 14 Oct 2025
            </p>
          </div>

          <div
            className="gulp-rise absolute right-0 bottom-0 rounded-full bg-[var(--ink)] px-[18px] py-2.5 text-[15px] font-semibold text-[#F7F8F6]"
            style={{ "--r": "0deg", animationDelay: "0.9s" } as TiltStyle}
          >
            23 days left to recover
          </div>
        </div>
      </header>

      {/* Three piles */}
      <section id="piles" className="mx-auto max-w-[1160px] px-6 pt-28 sm:px-8">
        <h2 className="font-display max-w-[14ch] text-[clamp(34px,5vw,64px)] leading-[0.96] font-extrabold tracking-[-0.045em]">
          three piles. no guessing.
        </h2>

        <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-3">
          <div className="gulp-lp-card shadow-none">
            <span className="gulp-chip gulp-chip-safe">Safe to delete</span>
            <h3 className="font-display mt-4 mb-2 text-[24px] leading-[1.1] font-bold tracking-[-0.03em]">
              Proof first
            </h3>
            <p className="m-0 text-[var(--soft)]">
              High confidence, with the reason named on the card. You confirm before anything moves
              to the trash.
            </p>
          </div>

          <div className="gulp-lp-card shadow-none">
            <span className="gulp-chip gulp-chip-review">Review</span>
            <h3 className="font-display mt-4 mb-2 text-[24px] leading-[1.1] font-bold tracking-[-0.03em]">
              One tap to decide
            </h3>
            <p className="m-0 text-[var(--soft)]">
              Links and uncertain cases wait for you, with a one-tap Keep or Move to trash.
            </p>
          </div>

          <div className="gulp-lp-card shadow-none">
            <span className="gulp-chip gulp-chip-keep">Keep</span>
            <h3 className="font-display mt-4 mb-2 text-[24px] leading-[1.1] font-bold tracking-[-0.03em]">
              When unsure, keep
            </h3>
            <p className="m-0 text-[var(--soft)]">
              Chats, photos of people, and medical, legal or financial documents are never marked
              Safe.
            </p>
          </div>
        </div>
      </section>

      {/* Receipts */}
      <section
        id="receipts"
        className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-14 px-6 pt-28 sm:px-8"
      >
        <div className="max-w-[520px] flex-[1_1_420px]">
          <h2 className="font-display text-[clamp(34px,5vw,64px)] leading-[0.96] font-extrabold tracking-[-0.045em]">
            every delete comes with receipts.
          </h2>
          <p className="mt-[22px] max-w-[40ch] text-[var(--soft)]">
            Gulp never says Safe without naming the evidence. Open any card to see the exact rule
            and the text it matched.
          </p>
        </div>

        <div className="gulp-lp-card w-full max-w-[460px] flex-[0_1_460px] rounded-[22px] p-7">
          <div className="gulp-rc">
            <span>verdict</span>
            <span>Safe to delete</span>
            <span>reason</span>
            <span>Expired: OTP code from 14 Oct 2025</span>
            <span>rule</span>
            <span>expired_otp</span>
            <span>matched</span>
            <span>14 Oct 2025, in the past</span>
            <span>undo</span>
            <span>23 days left to recover</span>
          </div>
        </div>
      </section>

      {/* Trust */}
      <section id="trust" className="mx-auto max-w-[1160px] px-6 pt-28 sm:px-8">
        <h2 className="font-display max-w-[16ch] text-[clamp(34px,5vw,64px)] leading-[0.96] font-extrabold tracking-[-0.045em]">
          built so a mistake is cheap.
        </h2>

        <div className="gulp-big">
          <div>
            <strong>30 days</strong>
            <span className="text-[var(--soft)]">
              to undo any delete, from a folder on your own disk
            </span>
          </div>
          <div>
            <strong>0</strong>
            <span className="text-[var(--soft)]">
              screenshots uploaded. OCR runs in your browser
            </span>
          </div>
          <div>
            <strong>2% or less</strong>
            <span className="text-[var(--soft)]">
              false-safe rate we are aiming for on held-out tests
            </span>
          </div>
        </div>

        <p className="mt-7 text-[15px] text-[var(--soft)]">
          The last number is a target we are measuring, not a result.
        </p>
      </section>

      {/* Bottom dark CTA banner */}
      <section id="join" className="mx-auto max-w-[1160px] px-6 pt-28 sm:px-8">
        <div className="rounded-[36px] bg-[var(--ink)] px-7 py-12 text-[#F7F8F6] sm:px-12 sm:py-16">
          <h2 className="font-display max-w-[14ch] text-[clamp(34px,5vw,64px)] leading-[0.96] font-extrabold tracking-[-0.045em]">
            try it on your pile.
          </h2>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={primaryAction}
              className="gulp-btn gulp-btn-lily min-h-[52px] px-6 text-[16px]"
            >
              {primaryLabel}
            </button>
            <button
              type="button"
              onClick={onOpenApp}
              className="gulp-btn min-h-[52px] border-[rgba(247,248,246,0.3)] px-6 text-[16px] text-[#F7F8F6] hover:bg-white/10"
            >
              {indexedCount > 0 ? `Open workspace (${indexedCount})` : "Open workspace"}
            </button>
          </div>
          <p className="mt-3.5 text-[15px] text-[#B8CFC0]">
            Runs locally in your browser and is open source.
          </p>
        </div>
      </section>

      {/* Footer */}
      <footer className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-4 px-6 pt-14 pb-12 sm:px-8">
        <GulpLogo decorative />
        <p className="m-0 text-[15px] text-[var(--soft)]">
          Local-first screenshot triage. Delete without the dread.
        </p>
      </footer>
    </div>
  );
}
