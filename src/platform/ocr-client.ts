import type { OcrWorkerResponse } from "./ocr-worker.ts";
import type { OcrPort, OcrResult } from "./ports.ts";

const DEFAULT_TIMEOUT_MS = 15_000;
const WORKER_ROTATION_INTERVAL = 18;

export class OcrTimeoutError extends Error {
  constructor() {
    super("ocr_timeout");
    this.name = "OcrTimeoutError";
  }
}

export class WorkerOcrClient implements OcrPort {
  private worker: Worker | null = null;
  private processedSinceSpawn = 0;
  private jobCounter = 0;
  private readonly timeoutMs: number;

  constructor(timeoutMs = DEFAULT_TIMEOUT_MS) {
    this.timeoutMs = timeoutMs;
  }

  private ensureWorker(): Worker {
    if (this.worker && this.processedSinceSpawn >= WORKER_ROTATION_INTERVAL) {
      this.dispose();
    }
    if (!this.worker) {
      this.worker = new Worker(new URL("./ocr-worker.ts", import.meta.url), {
        type: "module",
      });
      this.processedSinceSpawn = 0;
    }
    return this.worker;
  }

  recognize(tiles: ImageData[]): Promise<OcrResult> {
    const worker = this.ensureWorker();
    const jobId = `ocr-${++this.jobCounter}`;

    return new Promise<OcrResult>((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        clearTimeout(timer);
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
      };

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        // Terminate hung worker and let next call spawn a clean instance
        this.dispose();
        reject(new OcrTimeoutError());
      }, this.timeoutMs);

      const onMessage = (event: MessageEvent<OcrWorkerResponse>) => {
        const msg = event.data;
        if (msg.jobId !== jobId || settled) return;
        settled = true;
        cleanup();
        this.processedSinceSpawn++;
        if (msg.ok) {
          resolve({
            text: msg.text,
            meanConf: msg.meanConf,
            minCodeConf: msg.minCodeConf,
            durationMs: msg.durationMs,
            engine: msg.engine,
          });
        } else {
          this.dispose();
          reject(new Error(msg.error));
        }
      };

      const onError = (err: ErrorEvent) => {
        if (settled) return;
        settled = true;
        cleanup();
        this.dispose();
        reject(new Error(err.message || "ocr_worker_error"));
      };

      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      worker.postMessage({ jobId, tiles });
    });
  }

  dispose(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.processedSinceSpawn = 0;
  }
}
