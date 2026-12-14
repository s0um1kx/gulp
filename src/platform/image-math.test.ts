import { describe, expect, it } from "vitest";
import {
  computeDhashHexFromGrayscale9x8,
  computeMedianLuminance,
  computeMobileStatusCropTop,
  computeTargetOcrSize,
  computeVerticalTiles,
  toContrastStretchedGrayscale,
} from "./image-math.ts";

describe("image-math", () => {
  it("crops top 4% only on tall mobile screenshots", () => {
    expect(computeMobileStatusCropTop(1080, 2400)).toBe(96);
    expect(computeMobileStatusCropTop(1920, 1080)).toBe(0);
  });

  it("upscales desktop/mobile UI captures under 1600px and caps at 2200px", () => {
    expect(computeTargetOcrSize(2880, 2000)).toEqual({ targetWidth: 2200, targetHeight: 1528 });
    expect(computeTargetOcrSize(400, 800)).toEqual({ targetWidth: 800, targetHeight: 1600 });
    expect(computeTargetOcrSize(1280, 720)).toEqual({ targetWidth: 2200, targetHeight: 1238 });
  });

  it("tiles tall images into 1600px slices with 120px overlap", () => {
    expect(computeVerticalTiles(2000)).toEqual([{ y: 0, height: 2000 }]);
    expect(computeVerticalTiles(3200)).toEqual([
      { y: 0, height: 1600 },
      { y: 1480, height: 1600 },
      { y: 2960, height: 240 },
    ]);
  });

  it("stretches low-contrast grayscale and inverts dark-mode captures cleanly", () => {
    const pixels = new Uint8ClampedArray([
      20, 20, 20, 255, 20, 20, 20, 255, 20, 20, 20, 255, 20, 20, 20, 255,
      140, 140, 140, 255, 140, 140, 140, 255, 140, 140, 140, 255, 140, 140, 140, 255,
    ]);
    toContrastStretchedGrayscale(pixels, true);
    // Dark background (20) becomes white (255); light gray text (140) becomes black (0)
    expect(pixels[0]).toBe(255);
    expect(pixels[16]).toBe(0);
  });

  it("computes median luminance and 64-bit dHash hex", () => {
    const dark = new Uint8ClampedArray([20, 20, 20, 255, 30, 30, 30, 255, 200, 200, 200, 255]);
    expect(computeMedianLuminance(dark)).toBe(30);

    const grid = new Uint8Array(72);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 9; x++) {
        grid[y * 9 + x] = 9 - x;
      }
    }
    expect(computeDhashHexFromGrayscale9x8(grid)).toBe("ffffffffffffffff");
  });
});
