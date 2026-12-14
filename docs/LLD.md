# Gulp: Low-Level Design (LLD)

**Status:** Ready for Milestone 0 + PR 1
**Date:** 2026-12-14
**Companion docs:** [PRD.md](./PRD.md), [HLD.md](./HLD.md)

---

## 1. Repository and module layout

```text
gulp/
  README.md
  docs/
    PRD.md
    HLD.md
    LLD.md
  package.json
  src/
    core/                     # Pure TypeScript (zero DOM, Canvas, Worker, IDB)
      types.ts                # Canonical domain types & schemas
      normalize.ts            # OCR text & token confusion normalization
      extractors.ts           # Deterministic date, OTP, coupon, URL, amount extractors
      guardrails.ts           # Chat, low-text photo, sensitive-doc veto rules
      duplicates.ts           # SHA-256 & dHash grouping + deterministic survivor rule
      verdict.ts              # Main evaluateItem() & reasonLine templates
      exporter.ts             # Markdown + JSON summary and feedback log export
    platform/                 # Browser-only adapters
      ports.ts                # FolderPort, OcrPort, StoragePort interfaces
      fs-desktop.ts           # FileSystemDirectoryHandle implementation + .gulp-trash
      fs-memory.ts            # In-memory FolderPort for Node/Vitest tests
      image-prep.ts           # OffscreenCanvas crop, invert, tile, thumb, 64-bit dHash
      ocr-worker.ts           # Dedicated Web Worker + 15s timeout watchdog
      db.ts                   # idb wrapper (items, blobs, handles)
    app/
      pipeline.ts             # Two-pass ingestion & resumable queue
      trash-service.ts        # Trash, restore, 30-day purge, and collision handling
      onboarding.ts           # Calibration batch state & agreement score
    ui/
      ...                     # React components (PileTabs, VerdictCard, Inspector, TrashView)
  eval/
    types.ts
    run-eval.ts               # Executes src/core/ directly over cached OCR outputs
    private/                  # Gitignored real screenshots + committed manifest.meta.json
    public/                   # Synthetic test pack + runner
```

---

## 2. Core domain types and interfaces (`src/core/types.ts`)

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
  dhash: string | null;
  originalFilename: string | null;
  relativePath: string | null;
  directoryId: string | null;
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
  reasonLine: string;
  ruleEvidence: string[];

  trashedAt: number | null;
  trashedFilename: string | null;
  purgeAfterAt: number | null;
  userFeedback: "confirmed_safe" | "wrongly_marked_safe" | "kept" | null;
  thumbnailWebp: Blob | null;
}
```

### Pure core function contracts

```ts
export interface CoreEvalInput {
  id: string;
  ocrText: string;
  ocrMeanConf: number;
  ocrMinCodeConf: number;
  width: number;
  height: number;
  capturedAt: number;
  duplicateOf?: { survivorId: string; survivorFilename: string; matchKind: "exact" | "near" };
}

export interface CoreEvalResult {
  signals: ExtractedSignals;
  verdictTier: VerdictTier;
  verdictCategory: VerdictRuleCategory;
  reasonLine: string;
  ruleEvidence: string[];
}

// Always pass nowMs explicitly; src/core/ must never call Date.now().
export function evaluateScreenshot(input: CoreEvalInput, nowMs: number): CoreEvalResult;
```

---

## 3. State machine

```mermaid
stateDiagram-v2
  [*] --> queued: Pass 1 scan complete
  queued --> ocr_done: OCR worker returns text
  queued --> failed: Corrupt image or 15s timeout
  ocr_done --> triaged: evaluateScreenshot() assigned verdict
  triaged --> trashed: User confirms Safe or Review move
  triaged --> missing_on_disk: File missing during Desktop move
  trashed --> restored: User clicks Undo (< 30 days)
  trashed --> purged: User confirms permanent delete or Empty Trash
  trashed --> missing_on_disk: File deleted externally from .gulp-trash
  restored --> triaged: Re-indexed as kept
```

### Retry and poison-item rule

- `failed` items store `errorMessage` and increment `retryCount`.
- Automatic boot resume skips items with `retryCount >= 2` so a broken PNG never traps the app in a crash loop; the user can manually click `"Retry failed"` if desired.

---

## 4. Algorithms and classification rules

### 4.1 Preprocessing & 64-bit `dHash` (`src/platform/image-prep.ts`)

Run sequentially (`concurrency = 1`) on a single reusable `OffscreenCanvas`:

1. **Pass 1 (`hashAndThumb`):**
   - Compute `sha256` from raw `ArrayBuffer` via `crypto.subtle.digest("SHA-256", buf)`.
   - Decode via `createImageBitmap(blob)`.
   - Generate `thumbnailWebp` (max width `320px`, WebP quality `0.75`).
   - Generate 64-bit `dHash`: draw to `9x8` grayscale canvas; for each row `y in 0..7`, `x in 0..7`, emit bit `1` if `luma(x, y) > luma(x + 1, y)`, else `0`; encode as 16-char lowercase hex string.
   - Immediately call `bitmap.close()` in `finally`.
2. **Pass 2 (`prepareForOcr`):**
   - If mobile aspect (`width < height && height / width > 1.7`), crop top `4%` height to strip OS clock/battery icons (which otherwise trigger false `dates` matches).
   - Downsample to `64x64` grayscale; if median luminance `< 110`, invert RGB channels (`255 - c`) to normalize dark-mode screenshots.
   - If `height > 2200`, slice into `1600px` vertical tiles with `120px` overlap; deduplicate identical adjacent boundary lines after OCR.
   - Normalize width (`<= 1440px`; upscale `< 720px` captures by `1.5x`).

### 4.2 Duplicate grouping and deterministic survivor selection (`src/core/duplicates.ts`)

1. **Exact duplicates:** Group items with identical `sha256`.
2. **Near duplicates:** Among items not yet in an exact group, match pairs where:
   - `hammingDistance(a.dhash, b.dhash) <= 6`
   - Aspect ratios match within `5%` (`Math.abs(ratioA - ratioB) / Math.max(ratioA, ratioB) <= 0.05`).
3. **Survivor rule (prevents double-deletion):**
   Sort members of each duplicate cluster by:
   1. Smallest `capturedAt` (oldest capture wins)
   2. Shortest `relativePath?.length` (top-level file beats nested copy)
   3. Lexicographically smallest `relativePath ?? originalFilename ?? id`
   - Index `0` is the **survivor** (excluded from duplicate deletion).
   - Indices `1..N-1` receive `duplicateOf = { survivorId, survivorFilename, matchKind }` and default to `verdictTier = "safe"`, `verdictCategory = "duplicate"`, `reasonLine = "Duplicate: matches <survivorFilename> kept in your folder"`.

### 4.3 Hard guardrails (`src/core/guardrails.ts`)

Guardrails execute **before** expiry/safe rules (except `duplicate` copies, which still preserve one survivor). Any guardrail hit forces `verdictTier = "keep"`:

1. **`guardrail_sensitive_doc`:** Keyword hits for financial/tax/legal/medical terms (`invoice`, `tax`, `w-2`, `pan`, `aadhaar`, `passport`, `ssn`, `account no`, `routing`, `iban`, `diagnosis`, `prescription`, `lab report`, `contract`, `policy no`, `court`, `agreement`) **unless** the screenshot is strictly a short-lived OTP message (`otp` keyword + 4-8 digit code + `"valid for X min"` / `"do not share"`).
2. **`guardrail_chat`:** Messaging patterns (`WhatsApp`, `iMessage`, `Telegram`, `Signal`, `Slack`, `Discord` headers, `Delivered`, `Read`, `typing...`, or >= 3 alternating short timestamp lines like `10:42 AM` / `10:43 PM`).
3. **`guardrail_visual_or_face`:** Sparse text relative to image area (fewer than `12` non-whitespace alphanumeric tokens across the whole image, or text-box coverage under `3%` when word count `< 8`), catching camera photos, memes, and design references.

### 4.4 Verdict decision order (`src/core/verdict.ts`)

Evaluate in strict priority order:

1. **Duplicate copy** (`input.duplicateOf` present) -> `safe` (`duplicate`).
2. **Hard guardrails** (`sensitive_doc` -> `chat` -> `visual_or_face`) -> `keep`.
3. **OCR reliability gate:** If `ocrMeanConf < 55` or no valid rule signals extracted -> `keep` (`low_confidence_keep`, `"Not sure (low text confidence), keeping this to be safe"`).
4. **Expired OTP:** Detected OTP pattern (`otp` / `verification code` / `one-time` + 4-8 digit code, `ocrMinCodeConf >= 75`) AND `capturedAt < nowMs - 24 * 3600 * 1000` -> `safe` (`expired_otp`, `"Expired: OTP code captured on <MMM DD, YYYY>"`).
5. **Expired event / ticket / coupon:** Extracted date `d` with `d.isPast === true` (using `nowMs` minus a 48-hour safety buffer so timezone edges do not misfire) paired with event/ticket/coupon keywords (`valid till`, `expires`, `offer ends`, `boarding`, `admit one`, `check-in`, `coupon`, `promo`) -> `safe` (`expired_promo` or `expired_event_or_ticket`, `"Expired: date was <MMM DD, YYYY>"`).
6. **URL present (`url_review`):** Valid URL/domain extracted, no expiry confirmed -> `review` (`url_review`, `"Link detected (<domain>): verify it still loads before deleting"`).
7. **Default fallback:** `keep` (`low_confidence_keep`, `"Not sure why this can be deleted, keeping to be safe"`).

---

## 5. Browser ports and `.gulp-trash/` protocol (`src/platform/`)

### 5.1 `FolderPort` interface (`src/platform/ports.ts`)

```ts
export interface ScannedFile {
  relativePath: string;
  name: string;
  byteSize: number;
  lastModified: number;
}

export interface FolderPort {
  readonly mode: "directory_handle" | "memory_fake";
  ensureWritePermission(directoryId: string): Promise<"granted" | "denied">;
  scanImages(directoryId: string): AsyncIterable<ScannedFile>;
  readFile(directoryId: string, relativePath: string): Promise<File>;
  moveToTrash(directoryId: string, relativePath: string, itemId: string): Promise<{ trashedFilename: string }>;
  restoreFromTrash(directoryId: string, trashedFilename: string, targetRelativePath: string): Promise<{ restoredPath: string }>;
  deleteFromTrash(directoryId: string, trashedFilename: string): Promise<void>;
}
```

### 5.2 Collision-safe `.gulp-trash/` operations (`src/platform/fs-desktop.ts`)

- **Scan filter:** Skip any path segment starting with `.` (including `.gulp-trash/`), and include only `.png`, `.jpg`, `.jpeg`, `.webp` (case-insensitive).
- **Safe move (`moveToTrash`):**
  1. Resolve parent directory handle and filename from `relativePath`.
  2. Read source `File` (`sourceFile.size`). If `NotFoundError`, throw typed `FileMissingError`.
  3. Open/create `.gulp-trash` under directory root.
  4. Generate `trashedFilename = "${itemId.slice(0, 8)}__${sanitize(originalName)}"`.
  5. Write bytes via `destHandle.createWritable()`, close stream, then re-read `destHandle.getFile()` and assert `size === sourceFile.size`.
  6. Only after size verification succeeds, call `parentHandle.removeEntry(originalName)`.
- **Safe restore (`restoreFromTrash`):**
  1. Re-create missing intermediate subdirectories from `targetRelativePath` (`getDirectoryHandle(seg, { create: true })`).
  2. Check if `targetFilename` already exists; if so, append ` (restored ${itemId.slice(0, 6)})` before extension.
  3. Copy bytes from `.gulp-trash/<trashedFilename>`, verify `size`, then call `trashDirHandle.removeEntry(trashedFilename)`.

---

## 6. OCR worker protocol (`src/platform/ocr-worker.ts`)

- **Request:** `{ jobId: string; imageBitmapOrBuffer: ImageData; engine: "tesseract" | "ppocr" }`
- **Watchdog:** Main thread starts a `15_000 ms` timer per image. On timeout:
  1. Call `worker.terminate()`.
  2. Respawn fresh worker.
  3. Persist item with `state: "failed"`, `errorMessage: "ocr_timeout"`, `retryCount + 1` (and continue batch).
- **Heap rotation:** If using `tesseract.js`, recycle the worker every `18` images cleanly to cap WASM linear memory growth.

---

## 7. Testing and verification plan

### 7.1 Automated unit & integration tests (Vitest, runs in `< 2s`)

- `src/core/duplicates.test.ts`: Exact SHA-256 + `dHash` near-duplicate grouping; verifies survivor is never marked Safe and identical duplicates never both get deleted.
- `src/core/extractors.test.ts`: Date formats (`14/10/2025`, `Oct 14`, `2025-10-14`), OTP patterns, coupon expiry with 48-hour timezone safety margin against injected `nowMs`.
- `src/core/guardrails.test.ts`: Chats, low-text photos, tax/bank/medical documents vetoed even if a past date appears inside the text; OTP still passes when short-lived.
- `src/platform/fs-memory.test.ts`: Simulates nested directories, filename collisions on trash/restore, missing source files (`FileMissingError`), and byte-size mismatch aborting `removeEntry`.

### 7.2 Evaluation harness (`eval/run-eval.ts`)

- Reads cached OCR JSON (`eval/cache/`) and executes `evaluateScreenshot(input, evalReferenceNowMs)` directly from `src/core/`.
- Sweeps confidence thresholds on `tune`, locks operating threshold, evaluates once on held-out `test`, and outputs:
  - False-safe rate (`safe` assigned to `must_keep`) overall and per guardrail category
  - Coverage (`%` marked `safe`)
  - Raw `k / n` counts alongside percentages
