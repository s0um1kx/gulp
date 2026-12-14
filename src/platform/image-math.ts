export function computeMobileStatusCropTop(width: number, height: number): number {
  if (width <= 0 || height <= 0) return 0;
  if (width < height && height / width > 1.7) {
    return Math.round(height * 0.04);
  }
  return 0;
}

export function computeTargetOcrSize(
  width: number,
  croppedHeight: number,
): { targetWidth: number; targetHeight: number } {
  if (width <= 0 || croppedHeight <= 0) {
    return { targetWidth: 1, targetHeight: 1 };
  }
  if (width > 1440) {
    const scale = 1440 / width;
    return {
      targetWidth: 1440,
      targetHeight: Math.max(1, Math.round(croppedHeight * scale)),
    };
  }
  if (width < 720) {
    const scale = Math.min(1.5, 1440 / width);
    return {
      targetWidth: Math.round(width * scale),
      targetHeight: Math.max(1, Math.round(croppedHeight * scale)),
    };
  }
  return { targetWidth: width, targetHeight: croppedHeight };
}

export function computeVerticalTiles(
  totalHeight: number,
  tileHeight = 1600,
  overlap = 120,
): Array<{ y: number; height: number }> {
  if (totalHeight <= 2200 || totalHeight <= tileHeight) {
    return [{ y: 0, height: Math.max(1, totalHeight) }];
  }
  const step = Math.max(1, tileHeight - overlap);
  const tiles: Array<{ y: number; height: number }> = [];
  let y = 0;
  while (y < totalHeight) {
    const remaining = totalHeight - y;
    const h = Math.min(tileHeight, remaining);
    tiles.push({ y, height: h });
    if (y + h >= totalHeight) break;
    y += step;
  }
  return tiles;
}

export function computeMedianLuminance(rgba: Uint8ClampedArray): number {
  const hist = new Uint32Array(256);
  let pixelCount = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;
    const luma = Math.min(255, Math.max(0, Math.round(0.299 * r + 0.587 * g + 0.114 * b)));
    hist[luma] = (hist[luma] ?? 0) + 1;
    pixelCount++;
  }
  if (pixelCount === 0) return 255;
  const target = Math.floor(pixelCount / 2);
  let running = 0;
  for (let l = 0; l < 256; l++) {
    running += hist[l] ?? 0;
    if (running > target) return l;
  }
  return 255;
}

export function computeDhashHexFromGrayscale9x8(lumas: Uint8Array): string {
  if (lumas.length < 72) {
    throw new Error(`Expected 72 luminance values for 9x8 dHash, got ${lumas.length}`);
  }
  let hex = "";
  for (let y = 0; y < 8; y++) {
    let byteVal = 0;
    for (let x = 0; x < 8; x++) {
      const idx = y * 9 + x;
      const bit = (lumas[idx] ?? 0) > (lumas[idx + 1] ?? 0) ? 1 : 0;
      byteVal = (byteVal << 1) | bit;
    }
    hex += byteVal.toString(16).padStart(2, "0");
  }
  return hex;
}
