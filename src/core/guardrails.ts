import { normalizeOcrText } from "./normalize.ts";
import type { ExtractedSignals } from "./types.ts";

export interface GuardrailMatch {
  category: "guardrail_sensitive_doc" | "guardrail_chat" | "guardrail_visual_or_face";
  reasonLine: string;
  evidence: string[];
}

const HARD_SENSITIVE_NON_OTP_PATTERN =
  /\b(w-?2|tax\s+return|passport|ssn|social\s+security|aadhaar|pan\s+card|iban|routing\s+number|diagnosis|prescription|lab\s+report|medical\s+record|insurance\s+policy|policy\s+no|court\s+order|legal\s+agreement|contract\s+agreement|bank\s+statement|invoice)\b/i;

const SOFT_SENSITIVE_PATTERN =
  /\b(tax|account\s+no\.?|account\s+number|routing\s+number|bank\s+statement|account\s+statement|billing\s+statement|financial\s+statement|credit\s+card\s+statement|legal\s+agreement|contract\s+agreement|court\s+order|medical\s+bill)\b/i;

const SHORT_LIVED_OTP_HINT =
  /\b(valid\s+for\s+\d+\s*(?:min|mins|minute|minutes|sec|secs|seconds)|do\s+not\s+share|expires\s+in\s+\d+\s*min)\b/i;

const CHAT_PLATFORM_PATTERN =
  /\b(whatsapp|imessage|telegram|signal|slack|discord|type\s+a\s+message|typing\.\.\.|last\s+seen\s+today|read\s+receipt)\b/i;

export function checkGuardrails(input: {
  ocrText: string;
  signals: ExtractedSignals;
}): GuardrailMatch | null {
  const text = normalizeOcrText(input.ocrText);
  const hasOtp = input.signals.codes.some((c) => c.kind === "otp");
  const isStrictShortLivedOtp = hasOtp && SHORT_LIVED_OTP_HINT.test(text);

  // 1. Sensitive documents (financial, medical, legal, government IDs)
  const hardSensitive = text.match(HARD_SENSITIVE_NON_OTP_PATTERN);
  if (hardSensitive) {
    return {
      category: "guardrail_sensitive_doc",
      reasonLine: "Keep: possible financial, medical, or legal document",
      evidence: [`sensitive_keyword:${hardSensitive[0].toLowerCase()}`],
    };
  }

  const softSensitive = text.match(SOFT_SENSITIVE_PATTERN);
  if (softSensitive && !isStrictShortLivedOtp) {
    return {
      category: "guardrail_sensitive_doc",
      reasonLine: "Keep: possible financial, medical, or legal document",
      evidence: [`sensitive_keyword:${softSensitive[0].toLowerCase()}`],
    };
  }

  // 2. Chat conversations
  const chatKeyword = text.match(CHAT_PLATFORM_PATTERN);
  if (chatKeyword) {
    return {
      category: "guardrail_chat",
      reasonLine: "Keep: looks like a chat conversation",
      evidence: [`chat_keyword:${chatKeyword[0].toLowerCase()}`],
    };
  }

  const timestampLines = text
    .split("\n")
    .filter((line) => /\b\d{1,2}:\d{2}\s*(?:AM|PM)\b/i.test(line));
  if (timestampLines.length >= 3) {
    return {
      category: "guardrail_chat",
      reasonLine: "Keep: looks like a chat conversation",
      evidence: [`chat_timestamps:${timestampLines.length}`],
    };
  }

  // 3. Low-text photos / faces / visual references (< 12 alphanumeric tokens)
  const tokens = text.match(/[A-Za-z0-9]+/g) ?? [];
  if (tokens.length < 12) {
    return {
      category: "guardrail_visual_or_face",
      reasonLine: "Keep: photo or visual capture with very little text",
      evidence: [`low_token_count:${tokens.length}`],
    };
  }

  return null;
}
