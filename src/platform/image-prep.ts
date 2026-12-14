import {
  computeDhashHexFromGrayscale9x8,
  computeMedianLuminance,
  computeMobileStatusCropTop,
  computeTargetOcrSize,
  computeVerticalTiles,
} from "./image-math.ts";

export interface HashAndThumbResult {
  sha256: string;
  dhash: string;
  width: number;
  height: number;
  thumbnailWebp: Blob;
}

let decodeLock: Promise<void> = Promise.resolve();

/** Enforces sequential (concurrency = 1) image decoding to keep memory bounded. */
function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
  const next = decodeLock.then(fn, fn);
  decodeLock = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  const bytes = new Uint8Array(digest);
  let out = "";
  for (const b of bytes) {
    out += b.toString(16).padStart(2, "0");
  }
  return out;
}

function get2dContext(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("2D OffscreenCanvas context unavailable");
  }
  return ctx;
}

export function hashAndThumb(blob: Blob): Promise<HashAndThumbResult> {
  return runExclusive(async () => {
    const buffer = await blob.arrayBuffer();
    const sha256 = await sha256Hex(buffer);
    const bitmap = await createImageBitmap(blob);

    try {
      const width = bitmap.width;
      const height = bitmap.height;

      // 320px WebP thumbnail
      const thumbWidth = Math.min(320, width);
      const thumbHeight = Math.max(1, Math.round((height * thumbWidth) / Math.max(1, width)));
      const thumbCanvas = new OffscreenCanvas(thumbWidth, thumbHeight);
      get2dContext(thumbCanvas).drawImage(bitmap, 0, 0, thumbWidth, thumbHeight);
      const thumbnailWebp = await thumbCanvas.convertToBlob({
        type: "image/webp",
        quality: 0.75,
      });

      // 9x8 dHash
      const hashCanvas = new OffscreenCanvas(9, 8);
      const hashCtx = get2dContext(hashCanvas);
      hashCtx.drawImage(bitmap, 0, 0, 9, 8);
      const rgba = hashCtx.getImageData(0, 0, 9, 8).data;
      const lumas = new Uint8Array(72);
      for (let i = 0; i < 72; i++) {
        const off = i * 4;
        lumas[i] = Math.round(
          0.299 * (rgba[off] ?? 0) +
            0.587 * (rgba[off + 1] ?? 0) +
            0.114 * (rgba[off + 2] ?? 0),
        );
      }
      const dhash = computeDhashHexFromGrayscale9x8(lumas);

      return { sha256, dhash, width, height, thumbnailWebp };
    } finally {
      bitmap.close();
    }
  });
}

export function prepareForOcr(blob: Blob): Promise<ImageData[]> {
  return runExclusive(async () => {
    const bitmap = await createImageBitmap(blob);
    try {
      const cropTop = computeMobileStatusCropTop(bitmap.width, bitmap.height);
      const croppedHeight = Math.max(1, bitmap.height - cropTop);
      const { targetWidth, targetHeight } = computeTargetOcrSize(bitmap.width, croppedHeight);

      const canvas = new OffscreenCanvas(targetWidth, targetHeight);
      const ctx = get2dContext(canvas);
      ctx.drawImage(
        bitmap,
        0,
        cropTop,
        bitmap.width,
        croppedHeight,
        0,
        0,
        targetWidth,
        targetHeight,
      );

      // Dark-mode detection on 64x64 downsample
      const probeCanvas = new OffscreenCanvas(64, 64);
      const probeCtx = get2dContext(probeCanvas);
      probeCtx.drawImage(canvas, 0, 0, 64, 64);
      const medianLuma = computeMedianLuminance(probeCtx.getImageData(0, 0, 64, 64).data);

      if (medianLuma < 110) {
        const full = ctx.getImageData(0, 0, targetWidth, targetHeight);
        const px = full.data;
        for (let i = 0; i + 3 < px.length; i += 4) {
          px[i] = 255 - (px[i] ?? 0);
          px[i + 1] = 255 - (px[i + 1] ?? 0);
          px[i + 2] = 255 - (px[i + 2] ?? 0);
        }
        ctx.putImageData(full, 0, 0);
      }

      const tiles = computeVerticalTiles(targetHeight);
      return tiles.map((tile) => ctx.getImageData(0, tile.y, targetWidth, tile.height));
    } finally {
      bitmap.close();
    }
  });
}
