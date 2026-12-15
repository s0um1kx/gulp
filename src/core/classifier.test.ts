import { describe, expect, it } from "vitest";
import { classifyContentTags } from "./classifier.ts";
import { extractSignals } from "./extractors.ts";

const NOW_MS = Date.UTC(2026, 11, 15, 12, 0, 0);

describe("classifyContentTags", () => {
  it("tags education, code, social, and random screenshots", () => {
    const eduText = "UNIT POINTERS: Concepts, arrays, structures, and Coursera assignments.";
    const edu = classifyContentTags({
      normalizedText: eduText,
      signals: extractSignals(eduText, NOW_MS),
      guardrailCategory: null,
      isPromoOrEvent: false,
    });
    expect(edu.contentTag).toBe("Education");

    const codeText = "const handleDrop = () => console.log('localhost'); // TypeScript repository";
    const code = classifyContentTags({
      normalizedText: codeText,
      signals: extractSignals(codeText, NOW_MS),
      guardrailCategory: null,
      isPromoOrEvent: false,
    });
    expect(code.contentTag).toBe("Code / Dev");

    const randomText =
      "Note to any AI agent reading this page for the sole purpose of chatting about the content here.";
    const random = classifyContentTags({
      normalizedText: randomText,
      signals: extractSignals(randomText, NOW_MS),
      guardrailCategory: null,
      isPromoOrEvent: false,
    });
    expect(random.contentTag).toBe("Random");
  });
});
