import { createWorker, type Worker as TesseractWorker } from "tesseract.js";
import { dedupeTileOverlap } from "../core/normalize.ts";

export interface OcrWorkerRequest {
  jobId: string;
  tiles: ImageData[];
}

export type OcrWorkerResponse =
  | {
      jobId: string;
      ok: true;
      text: string;
      meanConf: number;
      minCodeConf: number;
      durationMs: number;
      engine: string;
    }
  | {
      jobId: string;
      ok: false;
      error: string;
    };

let tesseractWorker: TesseractWorker | null = null;

async function ensureWorker(): Promise<TesseractWorker> {
  if (!tesseractWorker) {
    tesseractWorker = await createWorker("eng");
  }
  return tesseractWorker;
}

async function imageDataToPngBlob(imageData: ImageData): Promise<Blob> {
  const canvas = new OffscreenCanvas(imageData.width, imageData.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Worker OffscreenCanvas 2D context unavailable");
  ctx.putImageData(imageData, 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

interface WordLike {
  text?: string;
  confidence?: number;
}

function extractMinCodeConfidence(data: unknown, fallbackConf: number): number {
  if (!data || typeof data !== "object") return fallbackConf;
  const words = (data as { words?: WordLike[] }).words;
  if (!Array.isArray(words) || words.length === 0) return fallbackConf;

  let minCode = Number.POSITIVE_INFINITY;
  for (const w of words) {
    const raw = (w.text ?? "").trim();
    if (/\d{4,8}/.test(raw) && typeof w.confidence === "number") {
      minCode = Math.min(minCode, w.confidence);
    }
  }
  return Number.isFinite(minCode) ? minCode : fallbackConf;
}

self.onmessage = async (event: MessageEvent<OcrWorkerRequest>) => {
  const { jobId, tiles } = event.data;
  const startedAt = performance.now();
  try {
    const worker = await ensureWorker();
    const tileTexts: string[] = [];
    const confs: number[] = [];
    const codeConfs: number[] = [];

    for (const tile of tiles) {
      const pngBlob = await imageDataToPngBlob(tile);
      const result = await worker.recognize(pngBlob);
      tileTexts.push(result.data.text ?? "");
      const conf = result.data.confidence ?? 0;
      confs.push(conf);
      codeConfs.push(extractMinCodeConfidence(result.data, conf));
    }

    const text = dedupeTileOverlap(tileTexts);
    const meanConf =
      confs.length > 0 ? confs.reduce((sum, c) => sum + c, 0) / confs.length : 0;
    const minCodeConf =
      codeConfs.length > 0 ? Math.min(...codeConfs) : meanConf;

    const response: OcrWorkerResponse = {
      jobId,
      ok: true,
      text,
      meanConf,
      minCodeConf,
      durationMs: Math.round(performance.now() - startedAt),
      engine: "tesseract-js-v6",
    };
    self.postMessage(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const response: OcrWorkerResponse = {
      jobId,
      ok: false,
      error: message,
    };
    self.postMessage(response);
  }
};
