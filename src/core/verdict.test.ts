import { describe, expect, it } from "vitest";
import { evaluateScreenshot } from "./verdict.ts";

const NOW_MS = Date.UTC(2026, 11, 14, 12, 0, 0); // 2026-12-14T12:00:00Z

describe("evaluateScreenshot", () => {
  it("marks duplicates safe with survivor filename", () => {
    const res = evaluateScreenshot(
      {
        id: "2",
        ocrText: "",
        ocrMeanConf: 0,
        ocrMinCodeConf: 0,
        width: 1080,
        height: 2400,
        capturedAt: NOW_MS,
        duplicateOf: { survivorId: "1", survivorFilename: "IMG_100.png", matchKind: "exact" },
      },
      NOW_MS,
    );
    expect(res.verdictTier).toBe("safe");
    expect(res.verdictCategory).toBe("duplicate");
    expect(res.reasonLine).toContain("IMG_100.png");
  });

  it("keeps very low-confidence text in keep and routes medium-low OTPs to review", () => {
    const lowConf = evaluateScreenshot(
      {
        id: "low",
        ocrText: "Your verification code is 482910. Valid for 5 minutes. Do not share with anyone.",
        ocrMeanConf: 25,
        ocrMinCodeConf: 90,
        width: 1080,
        height: 2400,
        capturedAt: NOW_MS - 48 * 3600 * 1000,
      },
      NOW_MS,
    );
    expect(lowConf.verdictTier).toBe("keep");
    expect(lowConf.verdictCategory).toBe("low_confidence_keep");

    const mediumLowOtp = evaluateScreenshot(
      {
        id: "med-low",
        ocrText: "Your verification code is 482910. Valid for 5 minutes. Do not share with anyone.",
        ocrMeanConf: 42,
        ocrMinCodeConf: 90,
        width: 1080,
        height: 2400,
        capturedAt: NOW_MS - 48 * 3600 * 1000,
      },
      NOW_MS,
    );
    expect(mediumLowOtp.verdictTier).toBe("review");
    expect(mediumLowOtp.verdictCategory).toBe("expired_otp");
  });

  it("marks old high-confidence OTPs safe", () => {
    const res = evaluateScreenshot(
      {
        id: "otp",
        ocrText:
          "Your OTP is 482910 to sign in to your account. Valid for 5 minutes. Do not share this code.",
        ocrMeanConf: 88,
        ocrMinCodeConf: 85,
        width: 1080,
        height: 2400,
        capturedAt: NOW_MS - 36 * 3600 * 1000,
      },
      NOW_MS,
    );
    expect(res.verdictTier).toBe("safe");
    expect(res.verdictCategory).toBe("expired_otp");
    expect(res.reasonLine).toContain("482910");
  });

  it("marks expired promos safe and demotes URL-only captures to review", () => {
    const promo = evaluateScreenshot(
      {
        id: "promo",
        ocrText:
          "Flash Sale! Use promo code SAVE25 at checkout. Offer valid until 14 Oct 2025 on all orders.",
        ocrMeanConf: 90,
        ocrMinCodeConf: 90,
        width: 1080,
        height: 2400,
        capturedAt: NOW_MS,
      },
      NOW_MS,
    );
    expect(promo.verdictTier).toBe("safe");
    expect(promo.verdictCategory).toBe("expired_promo");
    expect(promo.reasonLine).toContain("Oct 14, 2025");

    const urlOnly = evaluateScreenshot(
      {
        id: "url",
        ocrText:
          "Read the complete architecture guide and benchmark notes at https://example.com/guide today.",
        ocrMeanConf: 90,
        ocrMinCodeConf: 90,
        width: 1080,
        height: 2400,
        capturedAt: NOW_MS,
      },
      NOW_MS,
    );
    expect(urlOnly.verdictTier).toBe("review");
    expect(urlOnly.verdictCategory).toBe("url_review");
    expect(urlOnly.reasonLine).toContain("example.com");
  });

  it("routes low-conf screenshots with a detected link or past promo to review with ocrGist", () => {
    const res = evaluateScreenshot(
      {
        id: "desktop-link",
        ocrText: "Tembo - Run any coding agent\nhttps://tembo.io/dashboard",
        ocrMeanConf: 44,
        ocrMinCodeConf: 44,
        width: 1280,
        height: 720,
        capturedAt: NOW_MS,
      },
      NOW_MS,
    );
    expect(res.verdictTier).toBe("review");
    expect(res.verdictCategory).toBe("url_review");
    expect(res.ocrGist).toContain("Tembo");
  });

  it("routes burst captures and >60 day screenshots to review and labels coding notes in keep", () => {
    const burst = evaluateScreenshot(
      {
        id: "b1",
        ocrText: "1. Process-Locked Practice Editor for coding interviews and static verification.",
        ocrMeanConf: 88,
        ocrMinCodeConf: 88,
        width: 1280,
        height: 720,
        capturedAt: NOW_MS - 1000,
        burstOf: { earlierId: "b0", earlierFilename: "shot1.png", deltaSeconds: 9 },
      },
      NOW_MS,
    );
    expect(burst.verdictTier).toBe("review");
    expect(burst.verdictCategory).toBe("burst_capture_review");

    const stale = evaluateScreenshot(
      {
        id: "old1",
        ocrText: "Interesting product launch page without any explicit link or expiry date shown.",
        ocrMeanConf: 85,
        ocrMinCodeConf: 85,
        width: 1280,
        height: 720,
        capturedAt: NOW_MS - 90 * 24 * 3600 * 1000,
      },
      NOW_MS,
    );
    expect(stale.verdictTier).toBe("review");
    expect(stale.verdictCategory).toBe("stale_capture_review");

    const freshNote = evaluateScreenshot(
      {
        id: "note1",
        ocrText:
          "UNIT POINTERS: Concepts, initialization of pointer variables, pointers as function arguments, passing by reference and arrays.",
        ocrMeanConf: 90,
        ocrMinCodeConf: 90,
        width: 1280,
        height: 720,
        capturedAt: NOW_MS - 5 * 24 * 3600 * 1000,
      },
      NOW_MS,
    );
    expect(freshNote.verdictTier).toBe("keep");
    expect(freshNote.verdictCategory).toBe("reference_keep");
    expect(freshNote.reasonLine).toContain("notes, code");
  });
});
