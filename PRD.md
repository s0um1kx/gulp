# Gulp: Product Requirements Document (PRD)

**Product:** Gulp ("Gulp your screenshots. Keep the notes.")
**Type:** Open-source, local-first PWA (personal utility + measured engineering portfolio project)
**Target Platforms:** Android Chrome WebAPK (primary), desktop Chromium/modern browsers via file picker
**Status:** Revised post-CEO review (zero code written)
**Date:** 2026-12-10

---

## 1. Objective and Core Loop

Screenshots are captured in one tap and abandoned in date-sorted galleries. Users cannot remember exact dates to retrieve them and cannot verify what text survived to delete originals safely.

Gulp converts raw screenshots into structured, searchable, verifiable local notes:
1. Capture via Android Share Sheet (WebAPK) or multi-select file picker / drag-and-drop.
2. Preprocess and run offline in-browser OCR, recording raw text and token confidence.
3. Extract deterministic fields (amounts, dates, codes, URLs) and assign one of 5 safety-relevant categories.
4. Retrieve instantly via zero-download keyword search (and optional local hybrid search if justified by benchmark gates).
5. Triage originals via a calibrated Safe-to-Delete score and a 1-tap filename copy loop for fast manual cleanup in Google Photos / Android Gallery.
6. Export everything to Markdown or JSON anytime.

---

## 2. Scope and Non-Goals

### 2.1 Version 1 (In Scope)

| Area | V1 Requirement |
|---|---|
| Import | Multi-select file picker, drag-and-drop, and Android PWA `share_target` (single + multi-image) |
| Deduplication | Pre-OCR SHA-256 hash check to skip duplicate imports |
| Preprocessing | `OffscreenCanvas` pipeline: mobile status-bar crop, dark-mode luminance inversion, tall-image tiling, width normalization |
| OCR | Single winning in-browser WASM engine selected by Experiment 1 benchmark (preprocessed `tesseract.js` vs `PP-OCRv4` ONNX) |
| Extraction | Deterministic rules for amounts, dates, codes, and URLs with rule provenance |
| Categories | 5 safety-oriented categories (`Receipt`, `Ticket/Booking`, `Code/Snippet`, `Visual/Keep`, `Text/Other`) via transparent weighted rules + 1-tap override |
| Search | `minisearch` keyword search with OCR-confusion normalization (`0 MB` model download); optional opt-in quantized MiniLM + RRF hybrid search gated by Experiment 2 |
| Safe-to-Delete | Calibrated `safe` / `review` / `keep` tiers with visual/QR veto, digit/code confidence weighting, 1-tap `originalFilename` + `capturedAt` copy chip, and internal blob purge |
| Cleanup View | `Safe to purge` filter/queue listing `safe` or `review` notes still holding full `blobs` data, sorted by `byteSize` descending |
| Glass-Box Inspector | Per-note view showing preprocessed OCR text, matched extractor rules, safety score breakdown, and retrieval/abstention scores |
| Portability & Demo | Full Markdown + JSON export and `"Load 12 sample screenshots"` empty-state demo |

### 2.2 Deferred to V1.5 / V2

- Forgotten Saves Digest (`snoozedUntil`, `archivedAt`, 3-card resurfacing) once daily retrieval and cleanup habits are validated.
- Expanded 8-way folder taxonomy (`Design Inspiration`, `Chat`, `Recipe`, `Article/Reference`) and custom user tags.
- Visual or semantic similarity clustering and expanded `120-150` item synthetic benchmark templates.

### 2.3 Strict V1 Non-Goals

- Automatic deletion of Android gallery (`MediaStore`) files (prohibited by browser security model).
- Background screenshot folder watching.
- User accounts, cloud sync, or remote LLM/OCR API calls.
- Video/reel ingestion or handwriting OCR.
- Native Android (Kotlin/React Native) wrapper.
- Shipping two OCR engines in the production PWA bundle.
- In-app Benchmark & Failure Gallery dashboard tab inside the mobile PWA (publish charts and Failure Gallery in `README.md` instead).
- Bundling an ML category classifier, HNSW/vector database, charting library (`recharts`/`chart.js`), or in-app bounding-box annotation editor.

---

## 3. Architecture and System Invariants

### 3.1 Strict Module Boundary

Split the codebase from day one so the evaluation harness executes the exact production code without Python re-implementation drift:
- `src/core/`: Pure TypeScript with zero DOM, Web Worker, Canvas, or IndexedDB imports. Contains crop/tile geometry math, text and OCR-confusion normalization (`0`/`O`, `1`/`l`/`I`, `rn`/`m`), field extractors, category rule scoring, `minisearch` index wrapper, `Float32Array` linear cosine scan, RRF fusion, dual-threshold abstention gate, safe-to-delete calibration logic, and Markdown/JSON exporters.
- `src/platform/`: Browser runtime adapters. Contains `OffscreenCanvas` image preprocessing, dedicated Web Workers for OCR and embeddings, single-DB IndexedDB persistence (`idb`), Service Worker `share_target` handler (`vite-plugin-pwa` `injectManifest`), and `navigator.storage.persist()` management.

### 3.2 Recommended Stack

- **Build & UI:** Vite, React, TypeScript, Tailwind CSS.
- **PWA:** `vite-plugin-pwa` in `injectManifest` mode (required so a custom Service Worker `fetch` handler intercepts `POST` multipart form data from Android Share Target).
- **Persistence:** `idb` (`~1.2 KB` gzipped) over one IndexedDB database with three object stores (`notes`, `blobs`, `pending_shares`). Do not split metadata in IndexedDB from blobs in OPFS, because Service Workers cannot use OPFS `createSyncAccessHandle()` and dual-store deletes risk orphan files on crashes.
- **Keyword Search:** `minisearch` (`~7 KB` gzipped), rebuilt in memory from IndexedDB note metadata on boot (`< 20 ms` target for 1,000 notes).
- **Optional Embeddings:** `@huggingface/transformers` v3 with `onnx-community/all-MiniLM-L6-v2-ONNX` (`dtype: "q8"`, `~23-30 MB`), loaded lazily only if Gate 2 passes and the user opts in. Linear cosine scan over `Float32Array` vectors in a worker (`< 5 ms` for 5,000 notes).

### 3.3 Non-Negotiable System Invariants

1. **Offline privacy:** Zero network requests for user content after static assets and opt-in model weights are cached.
2. **Sequential memory control:** Decode incoming images at concurrency `1` via `createImageBitmap`, draw to a reusable `OffscreenCanvas`, and call `bitmap.close()` immediately to prevent mobile OOM crashes (`~18.4 MB` RGBA per `1440x3200` frame).
3. **Non-overlapping ML workers:** During batch ingestion, complete OCR across the batch and terminate the OCR worker before instantiating the embedding worker.
4. **WASM compatibility:** Default all WASM runtimes (`tesseract.js`, `onnxruntime-web`, `@huggingface/transformers`) to single-threaded WASM SIMD so static hosts without `COOP`/`COEP` headers (such as GitHub Pages) work reliably without multiplying worker RAM. Treat WebGPU as an experimental `try/catch` opt-in with automatic fallback to WASM.
5. **Crash-resumable state:** Persist each item's ingestion state (`queued` -> `ocr_done` -> `indexed` | `failed`) in IndexedDB after each stage so OS background tab kills resume cleanly on reopen.
6. **Storage durability:** Request `navigator.storage.persist()` on first import, display `navigator.storage.estimate()` in Settings, and show a non-intrusive export reminder once unbacked-up notes exceed `20` new items or `14` days.

---

## 4. Data Schemas

### 4.1 Production Schema (`src/core/types.ts` + IndexedDB)

```ts
export type NoteCategory =
  | "Receipt"
  | "Ticket/Booking"
  | "Code/Snippet"
  | "Visual/Keep"
  | "Text/Other";

export type SafeTier = "safe" | "review" | "keep";
export type IngestionState = "queued" | "ocr_done" | "indexed" | "failed";

export interface ExtractedFields {
  amounts: Array<{ raw: string; normalized: string; currency?: string; rule: string }>;
  dates: Array<{ raw: string; iso: string; rule: string }>;
  codes: Array<{ raw: string; normalized: string; rule: string }>;
  urls: Array<{ raw: string; normalized: string; rule: string }>;
}

export interface NoteRecord {
  id: string;
  schemaVersion: 1;
  sha256: string;
  originalFilename: string | null;
  capturedAt: number;
  createdAt: number;
  state: IngestionState;
  errorMessage?: string;

  category: NoteCategory;
  userNote: string;

  ocrEngine: string;
  ocrText: string;
  ocrMeanConf: number;
  ocrLowConfRatio: number;
  ocrDurationMs: number;
  isDarkModePreprocessed: boolean;
  isVisualIntrinsic: boolean;

  extractedFields: ExtractedFields;
  embedding: Float32Array | null;
  embeddingModel: string | null;

  safeScore: number;
  safeTier: SafeTier;
  safeReasons: string[];
  userVerifiedSafe: boolean;

  thumbnailWebp: Blob; // 320px wide WebP (~15-30 KB)
  originalPurged: boolean;
  width: number;
  height: number;
}

export interface BlobRecord {
  noteId: string;
  originalBlob: Blob;
  mimeType: string;
  byteSize: number;
}

export interface PendingShareJob {
  id: string;
  batchId: string;
  createdAt: number;
  fileName: string;
  mimeType: string;
  blob: Blob;
  sharedTitle?: string;
  sharedText?: string;
}
```

### 4.2 Evaluation Schema

```ts
export interface EvalItem {
  id: string;
  split: "tune" | "test";
  imagePath: string;
  category: NoteCategory;
  theme: "light" | "dark";
  isVisualIntrinsic: boolean;
  hasQrOrBarcode: boolean;
  expectedFields: {
    amounts: string[];
    dates: string[];
    codes: string[];
    urls: string[];
  };
  safeToDeleteTruth: "safe_if_fields_exact" | "keep_image";
}

export interface EvalQuery {
  qid: string;
  split: "tune" | "test";
  query: string;
  slice: "lexical" | "semantic" | "unanswerable";
  relevantIds: string[];
}
```

---

## 5. Functional Requirements

### 5.1 Ingestion and Android Share Target

- **Web Manifest:** Configure `display: "standalone"`, valid `192px` and `512px` icons, and `share_target` (`method: "POST"`, `enctype: "multipart/form-data"`, `action: "/share-target"` within scope) accepting both MIME types (`image/png`, `image/jpeg`, `image/webp`) and file extensions (`.png`, `.jpg`, `.jpeg`, `.webp`).
- **Service Worker Handler:** Intercept `POST /share-target`. Call `formData.getAll("images")` (never `.get()`), ignore `0`-byte files, validate image magic bytes if `file.type` is empty from `content://` URIs, `await` writing valid jobs to `pending_shares` inside `event.respondWith()`, and return `Response.redirect("/?share=pending", 303)`.
- **Intake Queue:** On app boot or `/?share=pending`, drain `pending_shares` into `notes` + `blobs` inside a single IndexedDB transaction after computing `SHA-256` to skip duplicates, then process `queued` items sequentially.

### 5.2 Preprocessing and OCR

- **Preprocessing (`OffscreenCanvas`):**
  1. On mobile-aspect images (`width < height` and `height / width > 1.7`), crop the top `4%` so system clocks, battery percentages, and signal icons do not leak into date/amount extractors. Expose the cropped region in the Glass-Box Inspector.
  2. Compute median grayscale luminance on a `64x64` downsample; if `< 110`, invert RGB channels (`255 - c`).
  3. If `height > 2200px`, slice into `1600px` vertical tiles with `120px` overlap and deduplicate overlapping lines at tile boundaries. Never shrink tall captures down to `1280px` max height.
  4. Clamp max width to `1440px`; upscale narrow captures (`width < 720px`) by `1.5x` in grayscale with gentle contrast stretch (no aggressive binary thresholding).
- **Engine Selection (Experiment 1):**
  - Benchmark raw `tesseract.js` (`PSM 6`), preprocessed `tesseract.js` (`PSM 3` and `PSM 11`), and `PP-OCRv4` ONNX (`det` + `rec`).
  - Ship only the winner in the PWA. If `tesseract.js` wins, call `worker.terminate()` and respawn every `15-20` images to bound WASM heap growth.

### 5.3 Field Extraction and Categories

- **Deterministic Extractors:** Extract `amounts`, `dates`, `codes` (confirmation IDs, tracking numbers, OTPs, hex/error codes), and `urls` with explicit rule IDs and normalized values.
- **Category Assignment:** Score the 5 safety-oriented categories (`Receipt`, `Ticket/Booking`, `Code/Snippet`, `Visual/Keep`, `Text/Other`) using deterministic keyword/field/density rules. Provide a 1-tap category override in the Glass-Box Inspector.

### 5.4 Search and Abstention

- **Keyword Baseline (`minisearch`):** Field boosts: `userNote` (`3.0`), `extractedFields` (`2.5`), `category` (`2.0`), `ocrText` (`1.0`). Enable prefix matching, bounded fuzzy matching (`distance = 1` for tokens `>= 5` chars), and OCR-confusion normalization (`0`/`O`, `1`/`l`/`I`, `rn`/`m`).
- **Hybrid Search (Gated Opt-In):** If Gate 2 passes, expose an explicit Settings toggle (`"Enable semantic search (~25 MB offline download)"`) that downloads `all-MiniLM-L6-v2-ONNX` (`q8`), indexes existing notes sequentially, and ranks via Reciprocal Rank Fusion (`1 / (60 + rank_bm25) + 1 / (60 + rank_vec)`).
- **Unanswerable Abstention:** Return `"No strong match"` when `bm25Score < T_bm25 && cosineSim < T_cos` (or `bm25Score < T_bm25` in keyword-only mode). Thresholds are tuned on `tune` to cap Unanswerable FPR.

### 5.5 Safe-to-Delete Score, Cleanup Queue, and Gallery Loop

- **Layer 1 (Visual-Intrinsic Veto):** Lock `safeTier = "keep"` automatically when `category === "Visual/Keep"`, when a QR/barcode is detected in `Ticket/Booking` (unless manually overridden), or when text-to-pixel density is below threshold.
- **Layer 2 (Calibrated Composite Score):** On text-recoverable categories, compute `safeScore` from category prior, ratio of valid dictionary/pattern tokens to OCR symbol noise, structural field completeness (e.g., `Receipt` requires valid amount + date or merchant), and minimum token confidence across digits and uppercase codes (not raw mean word confidence).
- **Tiers & Actions:**
  - `safe` (`score >= tau_safe` and no veto): Display 1-tap copy chip for `originalFilename` and `capturedAt` so the user can locate and delete the image in Google Photos / Android Gallery in seconds, plus a `"Purge stored original"` action that deletes `blobs[noteId]` while keeping the `320px` thumbnail and note text.
  - `review` (`tau_review <= score < tau_safe`): Highlight uncertain extracted fields inline with a 1-tap `"Verify fields"` action that flips `userVerifiedSafe = true`.
  - `keep`: Retain original blob; exclude from Cleanup Queue.
- **Cleanup Queue:** Filterable view of `safe` or `review` notes that still hold full `blobs` data, sorted by `byteSize` descending.

### 5.6 UI, Export, and Demo Surface

- **Zero-latency UI rules:** Zero transition animation on keyboard search or filter chips, `font-variant-numeric: tabular-nums` on all counts and metrics, `flex-shrink: 0` on thumbnail and icon slots.
- **Export:** One-click export of all notes (or filtered category) as a structured JSON bundle or Markdown archive with YAML frontmatter.
- **Empty-State Sample Vault:** Provide a `"Load 12 sample screenshots"` button sourced from the committed synthetic pack so first-time visitors can test search, field extraction, safety reasons, and abstention immediately without uploading files.
- **README Presentation:** Publish the 3 inline SVG charts (generated from `eval/results/latest.json`), a 4-to-6 card synthetic Failure Gallery (`Image | Raw OCR | Extracted | Root Cause | Mitigation`), and a 60-second Android phone demo video in `README.md` rather than inside the mobile app UI.

---

## 6. Evaluation and Benchmark Specification

### 6.1 Two-Tier Corpus (Privacy + Statistical Power)

| Tier | Location | Size & Split | Purpose |
|---|---|---|---|
| Tier A (`private-real`) | `eval/private/` (gitignored) | `60-80` real Android screenshots (`40` tune / `20-40` test) | Measures real phone noise, dark mode, chat bubbles, receipts, and QR tickets. Commit `eval/private/manifest.meta.json` (`id`, `split`, `category`, `theme`, `isVisualIntrinsic`, `sha256`) to prove split freeze without exposing personal images. Always print raw `k/n` counts alongside percentages. |
| Tier B (`public-v1`) | `eval/public/` (committed) | `45-60` synthetic/redacted screenshots (`20` tune / `25-40` test) + `35+` queries (`10+` unanswerable) | Reproducible via `eval/generate-public-pack.ts` (Playwright HTML/CSS mobile templates at `390x844` across light/dark modes with status bars and compression noise). Enables public verification via `pnpm eval:public` and `95%` bootstrap CIs without blowing V1 timeline. |

**Labeling Discipline:** Freeze splits and write all queries before inspecting OCR outputs or writing regexes. Stratify queries into `lexical`, `semantic`, and `unanswerable`. Never label static images as `"unsafe_missing_key"`; measure false-safe dynamically by checking whether the pipeline output `safeTier === "safe"` when any expected `keyField` failed exact match or `safeToDeleteTruth === "keep_image"`.

### 6.2 Two-Stage Evaluation Harness

- **Stage 1 (`eval/browser-run.ts`):** Runs Playwright headless Chromium against a minimal Vite harness executing the real `OffscreenCanvas` preprocessor, WASM OCR workers, and embedding worker. Caches `rawOcrText`, `ocrWordConf`, `ocrDurationMs`, `peakHeapBytes`, and vectors to `eval/cache/<dataset>/<engine>.json`.
- **Stage 2 (`eval/sweep.ts`):** Runs in `< 2` seconds in Node/tsx over `eval/cache/` using `src/core/` directly. Sweeps extractor tweaks, RRF weights, abstention cutoffs `(T_bm25, T_cos)`, and safety thresholds `(tau_safe, tau_review)` on `tune`, evaluates once on `test`, and outputs `eval/results/latest.json` (with commit SHA, engine version, and split checksum) plus SVG charts (`eval/charts.ts`).

### 6.3 Required Experiments

1. **Experiment 1 (OCR Quality & Noise Sensitivity):** Compare Raw `tesseract.js` (`PSM 6`), Preprocessed `tesseract.js` (`PSM 3`/`11`), and Preprocessed `PP-OCRv4` ONNX across Clean vs High-Noise/Dark-Mode slices (Field F1, Exact Digit/Code match, BM25 Top-3 Hit Rate, median latency, peak RAM). Also run a controlled synthetic OCR-noise sweep (`0%`, `5%`, `10%`, `20%` character confusions on ground-truth text) to plot retrieval degradation.
2. **Experiment 2 (Keyword vs Dense vs Hybrid RRF + Abstention):** Evaluate `minisearch`, `all-MiniLM-L6-v2` (`q8`), and Hybrid RRF across `lexical`, `semantic`, and `unanswerable` slices (`Hit@1`, `Hit@3`, `MRR@10` with `95%` bootstrap CIs, Unanswerable FPR, latency, and asset MB).
3. **Experiment 3 (Safe-to-Delete Risk-Coverage):** Plot False-Safe Rate vs Coverage (`%` marked `safe`) comparing naive mean OCR word confidence against Gulp's calibrated composite score + visual/QR veto, reporting AURC and coverage at `0%` and `<= 2%` False-Safe on `test`.

---

## 7. Acceptance Gates, Product Metrics, and Budgets

### 7.1 Pre-Code Validation Gate (Before Phase 0)

- **Competitor & Baseline Check (~60 min):** Install 2 existing on-device Android screenshot apps (e.g., TextShot, ShotFinder) and run 20 real screenshots through them. Time 10 real screenshot searches in your own phone gallery to establish the retrieval-time baseline. Verify browser OCR readability on 20 screenshots.
- **Go / Pivot Rule:** If an existing app cleanly eliminates your daily friction, or manual Share-Sheet capture feels unworkable, explicitly treat Gulp as a benchmark/reference portfolio project and skip habit-driven UI features.

### 7.2 Product & Behavioral Success Metrics

- **Primary Product Metric:** End-to-end retrieval and cleanup time: median time to find a target screenshot `< 15 seconds` (vs pre-build gallery baseline) and `< 30 seconds` to locate and delete a `safe` original in Google Photos using the filename copy chip, paired with `<= 2%` False-Safe rate on `test`.
- **Leading Indicator (14-day dogfood window post-Phase 2):** Organic personal capture rate `>= 10` real screenshots shared/week and `>= 5` verified gallery deletions/week without external reminders. If dogfood adoption fails in Week 2, freeze extra UX work and complete only the benchmark + export deliverables.

### 7.3 Technical Acceptance Gates & Budgets

| Gate | Pass Criterion |
|---|---|
| Gate 0 (Android Share Target) | `10/10` cold-start single and 5-image Gallery shares persist in WebAPK IndexedDB across `303` redirect with zero dropped non-empty files; `25`-image sequential batch completes without tab crash. |
| Gate 1 (Exp 1 OCR) | Winning preprocessed OCR candidate beats raw `tesseract.js` (`PSM 6`) on Field F1 and BM25 `Hit@3` on `test`. |
| Gate 2 (Exp 2 Search) | `minisearch` meets baseline `Hit@3` with Unanswerable FPR `<= 10%` on `test`. Opt-in MiniLM + RRF ships in the PWA only if it achieves `>= +0.08` MRR@10 or `>= +10%` Hit@3 on semantic/overall queries without regressing lexical code lookup. |
| Gate 3 (Exp 3 Safety) | Held-out `test` False-Safe rate at `tau_safe` is `<= 2%` (`0%` on `tune`), `0%` on `isVisualIntrinsic` items, and `>= 25-40%` coverage on text-recoverable items. |
| Bundle & Latency Budgets | Initial JS bundle `< 250 KB` gzipped (excluding lazy OCR/embedding assets); query latency `< 50 ms` (BM25) and `< 150 ms` (Hybrid) at `1,000` notes. |

---

## 8. Phased Build Order ("Numbers Before Features")

1. **Pre-Phase 0 (Day 0, ~60 min):** Run the real-world competitor test, 10-item gallery timing baseline, and 20-image OCR readability check.
2. **Phase 0 (Days 1-3, Corpus & Platform Spike):** Collect and freeze `eval/private/` (`manifest.meta.json`), draft queries, and pass Gate 0 (physical Android WebAPK Share Target test) + Gate 1 OCR engine spike. Do not build React screens until Gate 0 passes.
3. **Phase 1 (Week 1, Core + Eval Harness):** Implement `src/core/` (crop/tile math, extractors, 5-category rules, `minisearch` + confusion normalizer) and the two-stage Playwright/Node eval harness. Lock the single production OCR engine from Experiment 1.
4. **Phase 2 (Week 2, Lean PWA MVP + Dogfood Start):** Build `injectManifest` Service Worker, single-DB `idb` schema, SHA-256 deduplication, resumable sequential worker, virtualized thumbnail grid, Glass-Box Inspector, `originalFilename` copy chip, Cleanup Queue, and Markdown/JSON export. Begin 14-day dogfood tracking.
5. **Phase 3 (Week 3, Calibration & Search Gate):** Run Experiments 2 and 3 sweeps on `tune` -> `test`. Wire calibrated Safe-to-Delete tiers and opt-in MiniLM + RRF (only if Gate 2 passes). Evaluate Week 2 dogfood metrics before adding any extra UI.
6. **Phase 4 (Week 4, Public Benchmark & Release):** Build `eval/public/` (`45-60` templates via `eval/generate-public-pack.ts`), wire the 12-item Sample Vault empty-state demo, generate inline SVG charts + 4-6 card Failure Gallery for `README.md`, record a 60-second Android demo video, and publish with real numbers and honest limitations.

---

## 9. Key Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Manual Share-to-PWA + manual gallery delete friction kills personal use | Validate workflow tolerance in Pre-Phase 0 and measure organic shares/deletions in Week 2; pivot remaining polish strictly to portfolio/benchmark deliverables if habit fails. |
| OEM Android WebAPK share-target quirks | Validate in Phase 0 on real hardware over HTTPS; keep multi-select file picker first-class for non-WebAPK browsers (Firefox Android, Vanadium). |
| Mobile WASM heap leaks or OOM | Single-threaded WASM SIMD, sequential `createImageBitmap` + `bitmap.close()`, `worker.terminate()` every 15-20 Tesseract images, never overlap OCR and embedding workers. |
| Small private `test` split variance (`n=20-40`) | Always display raw `k/n` counts on Tier A and pair with Tier B (`n=25-40` test) for bootstrap confidence intervals. |
| Embeddings fail to beat BM25 | Publish the negative result honestly in `README.md` and keep the production PWA at `0 MB` embedding weight. |
| Browser clears site data | Call `navigator.storage.persist()` on first import and trigger export nudges every 20 new notes or 14 days. |
