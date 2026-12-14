# Gulp: Technical Architecture and High-Level Design (HLD)

**Status:** Ready for Milestone 0 + PR 1
**Date:** 2026-12-14
**Companion docs:** [PRD.md](./PRD.md), [LLD.md](./LLD.md)

---

## 1. Architectural goals and constraints

Gulp is a zero-backend, local-first web application (Vite + React + TypeScript) designed around two constraints:

1. **Zero trust-boundary leakage:** User screenshots, OCR text, and file metadata never leave the browser. No telemetry endpoint, auth server, or cloud inference API exists.
2. **Identical logic in production and evaluation:** All classification, date parsing, duplicate survivor selection, and threshold math live in `src/core/` with zero browser API imports, so Node/Vitest unit tests and the CLI evaluation harness execute the exact production TypeScript code.

### Platform capability split

Browser capabilities determine how deletion works at runtime:

| Mode | Trigger | Browser support | Storage of originals | How Trash / Undo works | Storage claim |
|---|---|---|---|---|---|
| **Desktop Folder Mode** | `showDirectoryPicker()` (`readwrite`) | Desktop Chrome, Edge, Chromium | Stays on local disk (never copied to IDB `blobs`) | Moves file into `<root>/.gulp-trash/` on disk; Undo moves it back | Real bytes reclaimed on disk |
| **Browser Copy Mode** | `<input type="file" webkitdirectory multiple>` or multi-file drop | Safari, Firefox, Mobile Chrome/Safari | Stored in IndexedDB `blobs` store | Moves item inside IDB trash; exports filename list for manual gallery cleanup | Bytes ready to free in OS gallery |

---

## 2. System context and component boundaries

```mermaid
flowchart TB
  User["User (Browser UI)"] --> UI["React Presentation Layer (src/ui)"]
  UI --> App["Ingestion & Triage Orchestrator (src/app)"]

  App --> Core["Pure Domain Core (src/core): Rules, Guardrails, Duplicate Survivor, Exporters"]
  App --> Store["Persistence Adapter (src/platform/idb): items, blobs, handles"]
  App --> FS["FolderPort Adapter (src/platform/fs): File System Access / MemoryFake"]
  App --> Img["Canvas Preprocessor + dHash (src/platform/image)"]
  App --> OCR["OCR Worker Pool (src/platform/ocr-worker): WASM Engine"]

  FS --> Disk["Local Disk (.gulp-trash/)"]
  Store --> IDB["Browser IndexedDB (gulp-db)"]
```

### Layer responsibilities

- **`src/core/` (Pure TypeScript):** Zero DOM, Web Worker, Canvas, or IndexedDB imports. Receives plain metadata, OCR text, image dimensions, and an explicit `nowMs: number` timestamp; returns `ExtractedSignals`, duplicate survivor assignments, and final `VerdictResult`.
- **`src/platform/` (Browser Adapters):** Wraps `FileSystemDirectoryHandle`, `OffscreenCanvas`, `createImageBitmap`, Web Worker lifecycle, and `idb`. Every external side effect sits behind a small interface (`FolderPort`, `OcrPort`, `StoragePort`) so error paths (permission denied, missing file, OCR hang) are unit-testable in Node.
- **`src/app/` (Orchestration):** Coordinates the two-pass ingestion pipeline, manages crash-resumable state transitions, runs onboarding calibration gating, and batches `.gulp-trash/` moves.
- **`src/ui/` (React + Tailwind):** Renders virtualized thumbnail cards, three pile tabs (`Safe to delete`, `Review`, `Keep`), the 30-day Trash countdown view, and the expandable rule inspector. Reads lightweight item projections into React state and fetches `thumbnailWebp` lazily per visible row.

---

## 3. End-to-end data flow

Ingestion runs in **two passes** so users with 500 to 3,000 screenshots see immediate progress and early duplicate wins without waiting 30+ minutes for sequential OCR to finish.

```mermaid
sequenceDiagram
  participant U as User
  participant A as Orchestrator
  participant F as FolderPort (Disk)
  participant I as Image / OffscreenCanvas
  participant C as src/core
  participant W as OCR Worker
  participant DB as IndexedDB

  U->>A: Select folder or files
  A->>F: Scan files (skip .gulp-trash)
  loop Pass 1: Fast scan (milliseconds per image)
    A->>F: Read file bytes
    A->>I: Compute SHA-256, 320px WebP thumb, 64-bit dHash
    A->>DB: Save item (state = queued)
  end
  A->>C: Run duplicate survivor grouping across batch
  C-->>U: Early "Duplicate" Safe verdicts appear immediately

  loop Pass 2: Sequential OCR (with 15s per-image timeout)
    A->>I: Crop status bar, invert dark mode, tile tall captures
    A->>W: Run WASM OCR on preprocessed canvas
    W-->>A: Raw OCR text + word/code confidences
    A->>DB: Save OCR text (state = ocr_done)
    A->>C: Extract signals + check guardrails + build VerdictResult
    A->>DB: Save verdict (state = triaged)
    C-->>U: Update Safe / Review / Keep counts live
  end
```

---

## 4. Storage and memory architecture

### 4.1 IndexedDB (`gulp-db` v1)

Keep only three object stores to avoid split-brain state between item records and trash/feedback state:

1. **`items`:** Stores `ScreenshotItem` records (keyed by `id`, indexed by `state`, `verdictTier`, `sha256`, `directoryId`, `purgeAfterAt`). In Desktop Folder Mode, `thumbnailWebp` is `~15-30 KB` per image (`~45-90 MB` at 3,000 images); `ocrText` and `thumbnailWebp` are fetched lazily when inspecting or rendering visible cards.
2. **`blobs`:** Stores `{ itemId, blob, mimeType }` **only** when `sourceMode === "file_import"`. Never written in `directory_handle` mode so Gulp does not double disk usage.
3. **`handles`:** Stores `{ id, name, handle: FileSystemDirectoryHandle, lastGrantedAt }` so Desktop Folder Mode can re-verify `readwrite` permission on reload without re-indexing from scratch.

### 4.2 Memory budgets at 10x scale (3,000 screenshots)

- **Image decode concurrency = 1:** Never hold more than one decoded full-resolution `ImageBitmap` (`~18 MB` RGBA for `1440x3200`) in RAM; call `bitmap.close()` immediately in a `finally` block.
- **Worker heap guard:** Terminate and respawn the OCR worker on any 15-second per-image timeout, on OOM error, or every `15-20` images if `tesseract.js` is selected.
- **Virtualized list projection:** Boot loads only compact row metadata (`id`, `verdictTier`, `verdictCategory`, `reasonLine`, `byteSize`, `state`, `trashedAt`, `purgeAfterAt`). Visible thumbnails acquire object URLs via `URL.createObjectURL` and revoke them on unmount.

---

## 5. Desktop `.gulp-trash/` safety model

Because browser `FileSystemFileHandle.move()` is not uniformly supported across directories or browsers, moving files uses a conservative **copy-verify-remove** sequence:

1. Verify `readwrite` permission via `handle.queryPermission` / `requestPermission`.
2. Ensure `.gulp-trash/` exists under the granted directory root (and always skip `.gulp-trash/` during folder scans).
3. Copy bytes to `.gulp-trash/<id>__<sanitizedFilename>`.
4. Read back metadata and assert `destFile.size === sourceFile.size`.
5. Persist `state = "trashed"`, `trashedAt`, `purgeAfterAt = trashedAt + 30 days`, and `trashedFilename` in IndexedDB.
6. Call `parentDirHandle.removeEntry(originalName)`.

If the browser crashes before step 6, the original file remains intact on disk and the orphan temp file in `.gulp-trash/` is detected on next scan or ignored. Restoring checks for filename collisions on the destination path and creates `<stem> (restored <shortId>).<ext>` instead of overwriting a newer file.

---

## 6. Browser capability and failure modes

| Condition | Behavior |
|---|---|
| Safari / Firefox / mobile browser (no `showDirectoryPicker`) | Hide Desktop Folder Mode prompt; route to file/folder import (`Browser Copy Mode`) with clear copy-mode storage labels |
| User revokes folder `readwrite` permission after reload | Pause Trash/Undo actions and show 1-click `"Reconnect folder permission"` button calling `requestPermission({ mode: 'readwrite' })` |
| File deleted or moved outside Gulp before Trash/Undo | Catch `NotFoundError`, transition item to `state = "missing_on_disk"`, remove from active Safe pile, and continue batch without aborting |
| Corrupt image or OCR worker > 15s hang | Terminate worker, mark item `state = "failed"` (or `low_confidence_keep` if text unreadable), increment `retryCount`, and advance queue |
| Browser evicts IndexedDB storage | Request `navigator.storage.persist()` on first import; Desktop Folder Mode keeps originals and `.gulp-trash/` safely on real disk regardless of IDB state |

---

## 7. Security, privacy, and evaluation boundary

- **No network exfiltration:** Bundle static assets and WASM/language data locally (or cache once via standard browser cache with strict CSP `connect-src 'self'`).
- **Evaluation isolation:**
  - `eval/private/` holds real personal screenshots (gitignored); only `eval/private/manifest.meta.json` (splits, ground-truth labels, hashes) is committed.
  - `eval/public/` holds synthetic Playwright-generated templates so anyone can verify `pnpm eval:public` without accessing private images.
- **Suggested first PR slice (after Milestone 0):** `src/core/` rules + duplicate survivor + injected `nowMs` + Vitest suite, `FolderPort` (memory fake + Chromium `.gulp-trash/` adapter), and single WASM OCR worker spike over 20 local images.
