import { describe, expect, it } from "vitest";
import { extractSignals } from "./extractors.ts";
import { buildOcrGist, dedupeTileOverlap, fixDigitConfusions } from "./normalize.ts";

const NOW_MS = Date.UTC(2026, 11, 14, 12, 0, 0); // 2026-12-14T12:00:00Z

describe("extractSignals", () => {
  it("extracts multiple date formats and respects 48-hour timezone safety buffer", () => {
    const text = [
      "Coupon valid until 14/10/2025",
      "Event on Oct 14, 2025 at 7 PM",
      "Offer ends 2026-12-13", // Within 48h buffer -> NOT past yet
      "Renewal 2027-01-15",
    ].join("\n");

    const signals = extractSignals(text, NOW_MS);
    const byIso = new Map(signals.dates.map((d) => [d.iso, d]));

    expect(byIso.get("2025-10-14")?.isPast).toBe(true);
    expect(byIso.get("2026-12-13")?.isPast).toBe(false);
    expect(byIso.get("2027-01-15")?.isPast).toBe(false);
  });

  it("extracts OTP codes with OCR confusion correction and coupon codes", () => {
    const text = [
      "Your verification code is 4829lO. Valid for 5 min.",
      "Use promo code SAVE20 at checkout on amazon.in",
      "Total: ₹499.00",
    ].join("\n");

    const signals = extractSignals(text, NOW_MS);
    expect(signals.codes).toContainEqual(
      expect.objectContaining({ raw: "482910", kind: "otp" }),
    );
    expect(signals.codes).toContainEqual(
      expect.objectContaining({ raw: "SAVE20", kind: "coupon" }),
    );
    expect(signals.urls).toContainEqual(
      expect.objectContaining({ domain: "amazon.in" }),
    );
    expect(signals.amounts).toContainEqual(
      expect.objectContaining({ raw: "₹499.00", currency: "INR" }),
    );
  });

  it("ignores lowercase prose after code and catches Deeplearning.Al domain", () => {
    const signals = extractSignals(
      "739201 is your OTP to login.\ncode quality and code examples and Code Editor\n© Deeplearning.Al Courses\nVisit tembo.io/docs",
      NOW_MS,
    );
    expect(signals.codes).toEqual([
      expect.objectContaining({ raw: "739201", kind: "otp" }),
    ]);
    expect(signals.urls.map((u) => u.domain)).toEqual(["tembo.io", "deeplearning.ai"]);
  });
});

describe("normalize helpers", () => {
  it("builds a clean readable OCR gist skipping symbol-only lines", () => {
    expect(buildOcrGist("| _ ~ =\nTembo - Run any coding agent\nWorkspace ready")).toBe(
      "Tembo - Run any coding agent · Workspace ready",
    );
  });
  it("fixes OCR digit confusions only on mostly-numeric tokens", () => {
    expect(fixDigitConfusions("4829lO")).toBe("482910");
    expect(fixDigitConfusions("HELLO")).toBe("HELLO");
  });

  it("deduplicates overlapping lines across tall vertical tiles", () => {
    const merged = dedupeTileOverlap([
      "Line 1\nLine 2\nShared A\nShared B",
      "Shared A\nShared B\nLine 3",
    ]);
    expect(merged).toBe("Line 1\nLine 2\nShared A\nShared B\nLine 3");
  });
});
