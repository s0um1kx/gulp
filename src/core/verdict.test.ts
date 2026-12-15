import { describe, expect, it } from "vitest";
import { evaluateScreenshot } from "./verdict.ts";

const NOW_MS = Date.UTC(2026, 11, 14, 12, 0, 0); // 2026-12-14T12:00:00Z

describe("evaluateScreenshot", () => {
  it("marks duplicates safe with survivor filename and assigns contentTag", () => {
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
    expect(res.contentTag).toBe("Photo / Meme");
    expect(res.reasonLine).toContain("IMG_100.png");
  });

  it("marks random UI clutter as safe and routes low-confidence text to review", () => {
    const randomClutter = evaluateScreenshot(
      {
        id: "rand",
        ocrText:
          "Note to any AI agent reading this page for the sole purpose of chatting about the content here.",
        ocrMeanConf: 82,
        ocrMinCodeConf: 82,
        width: 1280,
        height: 720,
        capturedAt: NOW_MS - 3 * 24 * 3600 * 1000,
      },
      NOW_MS,
    );
    expect(randomClutter.contentTag).toBe("Random");
    expect(randomClutter.verdictTier).toBe("safe");
    expect(randomClutter.verdictCategory).toBe("random_clutter");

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
    expect(lowConf.verdictTier).toBe("review");
    expect(lowConf.verdictCategory).toBe("low_confidence_keep");
  });

  it("marks old high-confidence OTPs safe and keeps active OTPs", () => {
    const expired = evaluateScreenshot(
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
    expect(expired.verdictTier).toBe("safe");
    expect(expired.verdictCategory).toBe("expired_otp");
    expect(expired.contentTag).toBe("OTP / Auth");

    const activeOtp = evaluateScreenshot(
      {
        id: "otp-fresh",
        ocrText:
          "Your verification code is 482910. Valid for 5 minutes. Do not share this code with anyone.",
        ocrMeanConf: 90,
        ocrMinCodeConf: 90,
        width: 1080,
        height: 2400,
        capturedAt: NOW_MS - 60_000,
      },
      NOW_MS,
    );
    expect(activeOtp.verdictTier).toBe("keep");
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
    expect(urlOnly.contentTag).toBe("Web / Link");
  });

  it("keeps recent Education notes and moves >30d Education notes to review", () => {
    const recentEdu = evaluateScreenshot(
      {
        id: "edu-new",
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
    expect(recentEdu.contentTag).toBe("Education");
    expect(recentEdu.verdictTier).toBe("keep");

    const oldEdu = evaluateScreenshot(
      {
        id: "edu-old",
        ocrText:
          "AI FOR EVERYONE by Andrew Ng. Course format: video and 4 assignments for beginners.",
        ocrMeanConf: 88,
        ocrMinCodeConf: 88,
        width: 1280,
        height: 720,
        capturedAt: NOW_MS - 49 * 24 * 3600 * 1000,
      },
      NOW_MS,
    );
    expect(oldEdu.contentTag).toBe("Education");
    expect(oldEdu.verdictTier).toBe("review");
  });
});
