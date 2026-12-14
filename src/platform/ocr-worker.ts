import { createWorker, PSM, type Block, type Worker as TesseractWorker } from "tesseract.js";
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
    const worker = await createWorker("eng");
    await worker.setParameters({
      user_defined_dpi: "300",
      tessedit_pageseg_mode: PSM.AUTO,
    });
    tesseractWorker = worker;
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

function invertImageData(src: ImageData): ImageData {
  const copy = new Uint8ClampedArray(src.data);
  for (let i = 0; i + 3 < copy.length; i += 4) {
    copy[i] = 255 - (copy[i] ?? 0);
    copy[i + 1] = 255 - (copy[i + 1] ?? 0);
    copy[i + 2] = 255 - (copy[i + 2] ?? 0);
  }
  return new ImageData(copy, src.width, src.height);
}

interface TileMetrics {
  text: string;
  meanConf: number;
  minCodeConf: number;
  readableChars: number;
  score: number;
}

function measureTileResult(data: {
  text?: string;
  confidence?: number;
  blocks?: Block[] | null;
}): TileMetrics {
  const text = data.text ?? "";
  const fallbackConf = data.confidence ?? 0;
  let weightedConfSum = 0;
  let totalWeight = 0;
  let minCode = Number.POSITIVE_INFINITY;

  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs ?? []) {
      for (const line of para.lines ?? []) {
        for (const word of line.words ?? []) {
          const raw = (word.text ?? "").trim();
          const conf = typeof word.confidence === "number" ? word.confidence : fallbackConf;
          if (/\d{4,8}/.test(raw)) {
            minCode = Math.min(minCode, conf);
          }
          // Ignore single-character wallpaper/border noise symbols when computing meanConf
          if (/[A-Za-z0-9]{2,}/.test(raw)) {
            const weight = Math.min(12, raw.length);
            weightedConfSum += conf * weight;
            totalWeight += weight;
          }
        }
      }
    }
  }

  const meanConf = totalWeight > 0 ? weightedConfSum / totalWeight : fallbackConf;
  const minCodeConf = Number.isFinite(minCode) ? minCode : meanConf;
  const readableChars = (text.match(/[A-Za-z0-9]/g) ?? []).length;
  const score =
    readableChars >= 20 ? meanConf + Math.min(25, readableChars / 10) : readableChars * 0.5;

  return { text, meanConf, minCodeConf, readableChars, score };
}

async function recognizeTileWithFallback(
  worker: TesseractWorker,
  tile: ImageData,
): Promise<TileMetrics> {
  const primaryBlob = await imageDataToPngBlob(tile);
  const primaryRes = await worker.recognize(primaryBlob, {}, { blocks: true, text: true });
  const primary = measureTileResult(primaryRes.data);

  if (primary.readableChars >= 20 && primary.meanConf >= 55) {
    return primary;
  }

  // Fallback for dark-window-on-bright-wallpaper or scattered UI panels
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  try {
    const invertedBlob = await imageDataToPngBlob(invertImageData(tile));
    const retryRes = await worker.recognize(invertedBlob, {}, { blocks: true, text: true });
    const retry = measureTileResult(retryRes.data);
    return retry.score > primary.score ? retry : primary;
  } finally {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
  }
}

self.onmessage = async (event: MessageEvent<OcrWorkerRequest>) => {
  const { jobId, tiles } = event.data;
  const startedAt = performance.now();
  try {
    const worker = await ensureWorker();
    const tileMetrics: TileMetrics[] = [];

    for (const tile of tiles) {
      tileMetrics.push(await recognizeTileWithFallback(worker, tile));
    }

    const text = dedupeTileOverlap(tileMetrics.map((t) => t.text));
    const meanConf =
      tileMetrics.length > 0
        ? tileMetrics.reduce((sum, t) => sum + t.meanConf, 0) / tileMetrics.length
        : 0;
    const minCodeConf =
      tileMetrics.length > 0 ? Math.min(...tileMetrics.map((t) => t.minCodeConf)) : meanConf;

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
