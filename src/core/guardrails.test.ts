import { describe, expect, it } from "vitest";
import { extractSignals } from "./extractors.ts";
import { checkGuardrails } from "./guardrails.ts";

const NOW_MS = Date.UTC(2026, 11, 14, 12, 0, 0);

describe("checkGuardrails", () => {
  it("vetoes sensitive financial/tax/medical documents even when past dates exist", () => {
    const text =
      "ACME Bank Statement for Account No 8899112233. Closing date 10/10/2025. Valid balance $4,200.00.";
    const signals = extractSignals(text, NOW_MS);
    const match = checkGuardrails({ ocrText: text, signals });
    expect(match?.category).toBe("guardrail_sensitive_doc");
  });

  it("allows short-lived OTP messages even if bank/account wording appears", () => {
    const text =
      "Your OTP for account number ending 4321 is 592811. Valid for 5 minutes. Do not share with anyone.";
    const signals = extractSignals(text, NOW_MS);
    const match = checkGuardrails({ ocrText: text, signals });
    expect(match).toBeNull();
  });

  it("vetoes chat screenshots by app keywords or repeated timestamps", () => {
    const text = [
      "Alex",
      "Hey can you send the receipt? 10:41 AM",
      "Sure, give me two minutes 10:42 AM",
      "Got it thanks! 10:43 AM",
      "See you at dinner tonight around seven",
    ].join("\n");
    const signals = extractSignals(text, NOW_MS);
    const match = checkGuardrails({ ocrText: text, signals });
    expect(match?.category).toBe("guardrail_chat");
  });

  it("does not falsely flag coding notes containing the word statement", () => {
    const text =
      "1. Process-Locked Practice Editor: Write a dry-run step and complexity statement before coding.";
    const signals = extractSignals(text, NOW_MS);
    const match = checkGuardrails({ ocrText: text, signals });
    expect(match).toBeNull();
  });

  it("vetoes photos and low-text captures (< 12 tokens)", () => {
    const text = "Sunset beach trip 2025";
    const signals = extractSignals(text, NOW_MS);
    const match = checkGuardrails({ ocrText: text, signals });
    expect(match?.category).toBe("guardrail_visual_or_face");
  });
});
