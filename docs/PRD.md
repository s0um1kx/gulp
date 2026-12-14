# Gulp: Product Requirements Document (PRD)

**Product:** Gulp ("The AI that tells you what's safe to delete")
**Type:** Open-source, local-first PWA (trust-first screenshot triage utility + measured engineering project)
**Target users:** People with ADHD or screenshot-hoarding anxiety who avoid deleting screenshots out of fear of losing something important
**Target platforms:** Desktop Chromium (primary for real folder cleanup via File System Access API), modern desktop/mobile browsers via file/folder picker (triage + copy-assisted cleanup)
**Status:** Finalized post-CEO & post-Eng review (zero code written)
**Date:** 2026-12-14
**Companion docs:** [HLD.md](./HLD.md), [LLD.md](./LLD.md)

---

## 1. Objective and core loop

People hoard thousands of screenshots because deleting feels irreversible. Existing OCR-search apps solve retrieval, which is already commoditized. Gulp solves deletion anxiety by acting as a decision engine that earns permission to delete with plain-English proof and a 30-day undo safety net.

### The core loop

1. **Import:** Pick a local screenshots folder on Desktop (`showDirectoryPicker`), use `<input type="file" webkitdirectory multiple>` fallback on non-Chromium browsers, or drag-and-drop / multi-select files.
2. **Fast pre-OCR pass & local OCR:** Compute SHA-256 and perceptual `dHash` immediately to surface exact and near duplicates in seconds, then run offline in-browser OCR sequentially with guardrails and deterministic signal extraction.
3. **Calibrate trust (onboarding):** Run a short verification batch first (5 to 20 screenshots; size validated in Experiment 3) where the user confirms verdicts and sees their agreement score before unlocking bulk cleanup.
4. **Triage into three piles:**
   - **Safe to delete** (High confidence, explicit reason attached)
   - **Review** (Medium confidence, uncertain reason or URL-only match, 1-tap Keep/Safe)
   - **Keep** (Low confidence, duplicate survivor, or triggered hard guardrail: "Not sure, keeping this to be safe")
5. **Confirm and reclaim safely:**
   - **Desktop Folder Mode:** Confirmed items move to a local `.gulp-trash/` subfolder inside the granted directory with a visible 30-day recovery countdown and 1-tap Undo, freeing real disk space immediately on confirmation (or on permanent purge).
   - **Browser Copy Mode (non-Chromium / mobile file import):** Browser security forbids deleting files from system photo galleries. Gulp moves its own indexed copies to a 30-day in-app trash, states honestly how much space is **ready to delete from your device** (never claiming OS gallery storage was freed automatically), and provides a 1-tap filename/date copy list for fast manual cleanup.

---

## 2. Scope and non-goals

### 2.1 Version 1 (in scope)

| Area | V1 requirement |
|---|---|
| Ingestion | Desktop directory picker (`showDirectoryPicker` for real file move/restore), `webkitdirectory` fallback for Safari/Firefox, and drag-and-drop / multi-file picker |
| Deduplication | Exact SHA-256 hash check plus 64-bit `dHash` near-duplicate detection with deterministic survivor selection (keep earliest original, mark copies safe) |
| Preprocessing | `OffscreenCanvas` pipeline: mobile status-bar crop, dark-mode luminance inversion, tall-image tiling, width normalization |
| OCR | Single winning in-browser WASM OCR engine selected by OCR spike |
| Verdicts & rules | Deterministic rule engine assigning `safe`, `review`, or `keep` with a mandatory 1-line human-readable reason and rule provenance |
| Hard guardrails | Auto-veto to `keep` for chats with people, photos with faces and little text, medical/legal/financial documents, and low-OCR-confidence items |
| Verdict card UI | Thumbnail, 1-line text gist, plain category badge (`Safe to delete` / `Review` / `Keep`), 1-line evidence reason, and expandable field/rule inspector |
| 30-day trash & undo | Reversible `.gulp-trash/` folder (Desktop Folder Mode) or in-app trash (Browser Copy Mode) with 1-tap Undo and visible countdown (`"23 days left to recover"`) |
| Onboarding calibration | Initial verification batch + agreement score (`"You agreed with X of Y verdicts"`) before unlocking bulk Safe-pile confirmation |
| False-safe feedback & export | 1-tap `"Wrongly marked safe"` logging (stored locally) plus Markdown/JSON report and log export |
| Demo vault | `"Load 12 sample screenshots"` empty-state dataset so visitors can test verdicts, reasons, trash, and undo with zero uploads |

### 2.2 Deferred to V1.5 / V2

- **Android PWA `share_target` + `pending_shares`:** Custom `injectManifest` Service Worker share ingestion (deferred until Milestone 0 confirms mobile users complete manual gallery cleanup after browser triage).
- **Forgotten gems / inspiration resurfacing:** Surfacing old recipes, design references, or places to visit once the core deletion loop is validated (explicitly omitted from v1 to avoid subjective ML taste guessing).
- **Native mobile wrapper (Android/iOS):** Direct `MediaStore` / PhotoKit trash integration so mobile users get 1-tap real gallery deletion without manual Google Photos cleanup.
- **Personalized regret calibration:** Adjusting per-user thresholds based on past Undo and `"Wrongly marked safe"` feedback.
- **Multi-surface expansion:** Downloads folder, duplicate photos, and document triage.

### 2.3 Strict V1 non-goals

- Keyword or semantic screenshot search (`minisearch`, embeddings, vector DB, RRF) and search retrieval benchmarks.
- Automatic deletion without explicit user confirmation.
- Automatic deletion of Android/iOS gallery files from a web browser.
- Cloud AI, remote OCR APIs, user accounts, or background folder watchers.
- Virtual folder management or custom tag taxonomies.
- Claiming `"You freed X GB"` on mobile/browser-copy imports where original gallery files still exist.

---

## 3. Verdict model and hard guardrails

### 3.1 Confidence tiers and default actions

| Confidence | Pile | Behavior |
|---|---|---|
| High | **Safe to delete** | Selected in the Safe pile; requires user confirmation to trash |
| Medium | **Review** | Shown with reason and 1-tap **Keep** or **Move to trash** |
| Low | **Keep** | Defaulted safe from deletion (`"Not sure, keeping this to be safe"`) |

### 3.2 Rule categories (V1)

| Signal | Default pile | Example reason |
|---|---|---|
| **Expired** | Safe to delete (High) | `"Expired: OTP code from 14 Oct 2025"`, `"Expired: event ended March 2025"`, `"Expired: coupon valid until Jan 2026"` |
| **Duplicate** | Safe to delete (High) | `"Duplicate: exact copy of IMG_4021.png already in this batch"` |
| **URL present (Recoverable?)** | Review (Medium) | `"Link detected (amazon.in): verify the page still loads before deleting"` (demoted from Safe so broken/expired links do not cause silent false-safes) |
| **Unique / Guardrail hit** | Keep (Low/Veto) | `"Keep: looks like a chat conversation"`, `"Keep: photo with low text"`, `"Keep: possible financial or legal document"` |

**Golden rule:** Never render `Safe to delete` without naming the specific evidence-backed reason.

### 3.3 Hard guardrails (never auto-safe)

1. **Chats with people:** Message bubble layouts, timestamps + reply chains, or messaging app UI markers veto to `Keep`.
2. **Photos with faces / low text:** Images with sparse OCR text relative to pixel area (or skin/face heuristics / visual-intrinsic layouts) veto to `Keep`.
3. **Medical, legal, and financial documents:** Tax forms, IDs, contracts, lab reports, insurance policies, and bank statements veto to `Keep`. (Only clear ephemeral OTPs or explicitly past-date promo codes can score `Safe`.)
4. **No silent auto-delete:** The user always taps confirm to move items into 30-day trash.

---

## 4. Architecture and system invariants

### 4.1 Module boundary (`src/core/` vs `src/platform/`)

Keep pure domain logic isolated from browser APIs so the evaluation harness runs the exact production rules without re-implementation drift:

- `src/core/`: Pure TypeScript with zero DOM, Web Worker, Canvas, or IndexedDB imports. Every time-sensitive entry point accepts an injected `nowMs: number` (never calls `Date.now()`). Owns crop/tile geometry math, OCR text normalization, date/OTP/coupon/URL extractors, duplicate survivor tie-breaking, guardrail vetoes, verdict + reason generator, confidence calibration, and Markdown/JSON exporters.
- `src/platform/`: Browser adapters. Owns `FolderPort` (Desktop File System Access adapter for `.gulp-trash/` safe copy-verify-delete moves, permission re-requests, and restore, plus an in-memory implementation for tests), `OffscreenCanvas` preprocessing + `dHash` calculation, single OCR Web Worker with per-image timeout, and IndexedDB persistence (`idb` stores: `items`, `blobs` for copy mode only, and `handles` for directory handles), plus `navigator.storage.persist()`.

### 4.2 Non-negotiable system invariants

1. **Offline privacy:** Zero network requests for user screenshots or extracted text.
2. **Sequential memory control:** Decode one image at a time (`createImageBitmap`), process on a reusable `OffscreenCanvas`, and call `bitmap.close()` immediately to prevent OOM crashes. Never store full `blobs` in IndexedDB when `sourceMode === "directory_handle"`.
3. **Crash-resumable state & OCR timeouts:** Persist item status (`queued` -> `ocr_done` -> `triaged` -> `trashed` | `restored` | `purged` | `missing_on_disk` | `failed`) in IndexedDB after each stage, and enforce a 15-second per-image OCR timeout (terminate and respawn worker on hang).
4. **Atomic-style desktop file moves:** In Desktop Folder Mode, move files to `.gulp-trash/` via write-verify-remove (`byteSize` check before `removeEntry`) with unique collision-safe filenames rather than assuming `FileSystemFileHandle.move()` exists; only permanently delete after the 30-day window on explicit user trigger or user-requested `"Empty trash now"`.
5. **Honest storage accounting:** Distinguish `bytesReclaimedOnDisk` (actual files trashed/removed via File System Access) from `bytesReadyToFreeInGallery` (indexed copy-mode files awaiting manual deletion).

---

## 5. Data schemas

### 5.1 Production record (`src/core/types.ts`)

```ts
export type VerdictTier = "safe" | "review" | "keep";

export type VerdictRuleCategory =
  | "expired_otp"
  | "expired_event_or_ticket"
  | "expired_promo"
  | "duplicate"
  | "url_review"
  | "guardrail_chat"
  | "guardrail_visual_or_face"
  | "guardrail_sensitive_doc"
  | "low_confidence_keep";

export type ItemState =
  | "queued"
  | "ocr_done"
  | "triaged"
  | "trashed"
  | "restored"
  | "purged"
  | "missing_on_disk"
  | "failed";

export interface ExtractedSignals {
  dates: Array<{ raw: string; iso: string; isPast: boolean; rule: string }>;
  codes: Array<{ raw: string; kind: "otp" | "coupon" | "tracking" | "other"; rule: string }>;
  urls: Array<{ raw: string; domain: string; rule: string }>;
  amounts: Array<{ raw: string; currency?: string; rule: string }>;
}

export interface ScreenshotItem {
  id: string;
  schemaVersion: 1;
  sha256: string;
  dhash: string | null; // 64-bit hex perceptual hash for near-duplicate checks
  originalFilename: string | null;
  relativePath: string | null; // Path relative to granted directory root
  directoryId: string | null; // References persisted FileSystemDirectoryHandle
  sourceMode: "directory_handle" | "file_import";
  byteSize: number;
  width: number;
  height: number;
  capturedAt: number;
  createdAt: number;
  state: ItemState;
  errorMessage?: string;
  retryCount: number;

  ocrEngine: string;
  ocrText: string;
  ocrMeanConf: number;
  ocrMinCodeConf: number;
  ocrDurationMs: number;

  signals: ExtractedSignals;
  verdictTier: VerdictTier;
  verdictCategory: VerdictRuleCategory;
  reasonLine: string; // Mandatory plain-English explanation shown on the card
  ruleEvidence: string[]; // Exact matched strings/dates/guardrails for Expand view

  trashedAt: number | null;
  trashedFilename: string | null; // Collision-safe filename inside .gulp-trash/
  purgeAfterAt: number | null; // trashedAt + 30 days
  userFeedback: "confirmed_safe" | "wrongly_marked_safe" | "kept" | null;
  thumbnailWebp: Blob | null; // Cleared when state === "purged"
}
```

### 5.2 Evaluation item (`eval/types.ts`)

```ts
export interface EvalItem {
  id: string;
  split: "tune" | "test";
  imagePath: string;
  theme: "light" | "dark";
  groundTruthTier: "safe_to_delete" | "must_keep";
  groundTruthCategory:
    | "otp"
    | "expired_coupon_or_event"
    | "duplicate"
    | "chat"
    | "photo_or_face"
    | "financial_medical_legal"
    | "reference_or_unique";
  expectedSignals: {
    dates: string[];
    codes: string[];
  };
}
```

---

## 6. Evaluation, experiments, and metrics

### 6.1 Pre-code validation gates (before Milestone 1)

1. **Rule-coverage reality check (50 real screenshots):** Hand-label 50 of your own screenshots (`safe_to_delete` vs `must_keep` + category) to measure what percentage actually triggers deterministic rules (`expired`, `duplicate`) safely. Adjust pitch/demo coverage expectations (likely 15% to 40% rather than 82%) before writing UI copy.
2. **48-hour Wizard-of-Oz user test (5 to 10 volunteers):** Recruit 5 to 10 target users (from r/ADHD, r/digitalminimalism, or r/MacOS). Have each share 20 to 50 real screenshots, generate verdict cards with plain-English reasons manually, and measure:
   - How many Safe-labeled items they actually delete from their device.
   - How often a Safe reason was wrong or felt too risky.
   - Whether 5 vs 20 onboarding items feels helpful or causes drop-off.

### 6.2 Two-tier corpus for automated eval

- **Tier A (`eval/private/`, gitignored):** 60+ real personal screenshots split into ~40 `tune` and ~20+ `test`. Commit `eval/private/manifest.meta.json` (hashes, splits, categories, no images) to preserve split integrity without leaking private screenshots.
- **Tier B (`eval/public/`, committed):** 40+ synthetic/redacted Playwright-generated mobile and desktop screenshots (`tune` / `test`) so anyone can reproduce `pnpm eval:public` and inspect the Failure Gallery.

### 6.3 Three required experiments

1. **Experiment 1 (Risk-coverage curve):** Sweep the Safe confidence threshold and compare naive mean OCR confidence against Gulp's rule + guardrail scorer. Plot **Coverage (% marked Safe)** vs **False-safe rate (% of Safe verdicts that were `must_keep`)**. Choose and justify the production operating point (target: `< 1%` to `<= 2%` false-safe rate on held-out `test`).
2. **Experiment 2 (Reason comprehension test):** Show verdict cards to 5 people and ask them to explain *why* each image is marked Safe after one glance. Any card answered with `"because the app said so"` fails and requires rewriting the `reasonLine` template.
3. **Experiment 3 (Onboarding calibration & drop-off):** Compare user agreement score, completion rate, and Safe-pile deletion confirmation rate across onboarding batch sizes (5 items vs 20 items vs no onboarding gate).

### 6.4 Success metrics and targets

- **Primary product metric:** **Real deletion confirmation rate** (% of `Safe to delete` items users confirm and trash without undoing within 7 days) paired with **False-safe rate**. Targets: `<= 2%` false-safe rate on held-out `test` (`0%` on guardrail categories) and `>= 70%` confirmation rate on Safe items in user trials.
- **Leading indicator:** **First-session activation rate** (% of users who import a batch, finish onboarding calibration, and execute at least one Safe-pile trash action in their first session).
- **Real-world regret metric:** **Undo / `"Wrongly marked safe"` rate** logged per 100 confirmed deletions (target: `< 2%`).

---

## 7. Build order ("numbers before features")

Estimated 4 to 5 weeks. Rule: do not start the next milestone until the current milestone's numbers or gate checks are recorded.

| Milestone | Deliverable | Done when |
|---|---|---|
| 0 | Pre-code validation (50-image audit + 5-user Wizard-of-Oz test + 20-image OCR engine spike) | Baseline rule coverage, deletion willingness, and winning WASM OCR engine documented |
| 1 | Vertical slice (PR 1): `src/core/` rules + duplicate survivor + Vitest, `FolderPort` (`.gulp-trash/` move/restore), `idb`, and 20-image OCR pipeline | Pick folder or files, run duplicate + OCR verdicts, move Safe items to `.gulp-trash/` and Undo cleanly |
| 2 | `OffscreenCanvas` preprocessing, single WASM OCR worker, deterministic rule/guardrail verdicts + `reasonLine` | Every imported image gets `Safe` / `Review` / `Keep` with a specific reason |
| 3 | Verdict card UI, 12-item Demo Vault, labeled `tune`/`test` set + **Experiment 1** | False-safe vs coverage curve recorded on held-out `test` |
| 4 | 30-day `.gulp-trash/` + in-app trash/Undo, onboarding calibration batch + **Experiments 2 & 3** | Undo restores files cleanly; reason comprehension and calibration numbers recorded |
| 5 | False-safe log export, honest `README.md` with charts + Failure Gallery, 60s demo video | Public repo, live link, and honest limitations published |

---

## 8. Key risks and mitigations

| Risk | Mitigation |
|---|---|
| Web PWA cannot delete phone gallery files | Make Desktop Folder Mode (`showDirectoryPicker` -> `.gulp-trash/`) primary for 1-click real space reclamation; on mobile PWA, state honestly `"ready to delete in Google/Apple Photos"` with 1-tap filename copy instead of faking freed GB |
| Deterministic rule coverage is too low (< 15%) | Measure on 50 real screenshots in Milestone 0 before building UI; prioritize high-frequency wins (exact/near duplicates, OTPs, past-date promos/tickets) |
| False-safe destroys user trust | Hard guardrails veto chats/faces/sensitive docs; low confidence defaults to `Keep`; URL-only matches go to `Review`; track false-safe rate as headline metric |
| 20-item onboarding causes ADHD drop-off | Test 5-item vs 20-item calibration in Experiment 3 and keep the shorter gate if completion drops |
| Small test set overfits (`n=20-40`) | Freeze `tune`/`test` split before rule tuning, report raw `k/n` counts alongside percentages, and pair private real data with committed synthetic `eval/public/` |
| Browser clears IndexedDB data | Call `navigator.storage.persist()` on first import and store Desktop Mode trashed files on real disk inside `.gulp-trash/` |
