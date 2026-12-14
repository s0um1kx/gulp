# Gulp

Local-first screenshot triage PWA that tells you what is safe to delete, explains why in plain English, and keeps a 30-day recovery safety net.

## Features

- Zero-backend privacy: images, hashes, and OCR text stay in your browser.
- Two-pass triage: fast SHA-256 + 64-bit `dHash` duplicate grouping with deterministic survivor protection, followed by sequential Web Worker OCR (`tesseract.js`) with a 15-second per-image timeout watchdog.
- Hard guardrails: chats, low-text photos/faces, sensitive financial/medical/legal documents, and low-confidence text default to **Keep**.
- Two storage modes:
  - **Desktop Folder Mode** (Chromium `showDirectoryPicker`): moves confirmed deletions into `<folder>/.gulp-trash/` using copy-verify-remove and supports 1-tap Undo.
  - **Browser Copy Mode** (Safari/Firefox/mobile fallback): stores copies in IndexedDB trash and exports a filename/date checklist for manual cleanup in your device gallery.
- Built-in 12-item Demo Vault (`Load 12 sample screenshots`) and 5-item onboarding trust calibration.

## Commands

```bash
npm install
npm run dev          # Start local Vite dev server
npm test             # Run Vitest unit tests (core, platform, trash service)
npm run build        # Typecheck and build production bundle
npm run eval:public  # Run src/core evaluation harness on synthetic tune/test set
```
