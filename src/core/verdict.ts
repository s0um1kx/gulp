import { extractSignals, formatIsoDateForReason } from "./extractors.ts";
import { checkGuardrails } from "./guardrails.ts";
import { normalizeOcrText } from "./normalize.ts";
import {
  TWENTY_FOUR_HOURS_MS,
  type CoreEvalInput,
  type CoreEvalResult,
} from "./types.ts";

const PROMO_KEYWORDS =
  /\b(valid\s+till|valid\s+until|expires|expired|offer\s+ends|coupon|promo|voucher|discount|deal)\b/i;

const EVENT_TICKET_KEYWORDS =
  /\b(boarding|admit\s+one|check-in|ticket|event|concert|flight|train|gate|seat|showtime|pass)\b/i;

function formatUtcTimestamp(ms: number): string {
  const iso = new Date(ms).toISOString().slice(0, 10);
  return formatIsoDateForReason(iso);
}

/**
 * Pure deterministic verdict engine. Always receives explicit nowMs so eval and tests
 * match production rules identically.
 */
export function evaluateScreenshot(input: CoreEvalInput, nowMs: number): CoreEvalResult {
  const normalizedText = normalizeOcrText(input.ocrText);
  const signals = extractSignals(normalizedText, nowMs);

  // 1. Duplicate copy (survivor already excluded by assignDuplicates)
  if (input.duplicateOf) {
    const { survivorFilename, matchKind } = input.duplicateOf;
    return {
      signals,
      verdictTier: "safe",
      verdictCategory: "duplicate",
      reasonLine:
        matchKind === "exact"
          ? `Duplicate: exact match of ${survivorFilename} kept in your folder`
          : `Duplicate: near-identical copy of ${survivorFilename} kept in your folder`,
      ruleEvidence: [`duplicate_${matchKind}:${survivorFilename}`],
    };
  }

  // 2. Hard guardrails veto before any expiry/safe rule
  const guardrail = checkGuardrails({ ocrText: normalizedText, signals });
  if (guardrail) {
    return {
      signals,
      verdictTier: "keep",
      verdictCategory: guardrail.category,
      reasonLine: guardrail.reasonLine,
      ruleEvidence: guardrail.evidence,
    };
  }

  // 3. OCR reliability gate
  const minMeanConf = input.minMeanConf ?? 55;
  if (input.ocrMeanConf < minMeanConf) {
    return {
      signals,
      verdictTier: "keep",
      verdictCategory: "low_confidence_keep",
      reasonLine: "Not sure (low text confidence), keeping this to be safe",
      ruleEvidence: [`ocr_mean_conf:${Math.round(input.ocrMeanConf)}`],
    };
  }

  // 4. Expired OTP (captured > 24h ago with high code confidence)
  const otpCodes = signals.codes.filter((c) => c.kind === "otp");
  if (
    otpCodes.length > 0 &&
    input.ocrMinCodeConf >= 75 &&
    input.capturedAt < nowMs - TWENTY_FOUR_HOURS_MS
  ) {
    const capturedLabel = formatUtcTimestamp(input.capturedAt);
    return {
      signals,
      verdictTier: "safe",
      verdictCategory: "expired_otp",
      reasonLine: `Expired: OTP code (${otpCodes[0]!.raw}) captured on ${capturedLabel}`,
      ruleEvidence: [
        `otp:${otpCodes[0]!.raw}`,
        `ocr_min_code_conf:${Math.round(input.ocrMinCodeConf)}`,
        `captured:${capturedLabel}`,
      ],
    };
  }

  // 5. Expired event, ticket, or promo/coupon (past date beyond 48h buffer + context keyword)
  const pastDates = signals.dates.filter((d) => d.isPast);
  if (pastDates.length > 0) {
    const isPromo = PROMO_KEYWORDS.test(normalizedText);
    const isEventOrTicket = EVENT_TICKET_KEYWORDS.test(normalizedText);
    if (isPromo || isEventOrTicket) {
      const targetDate = pastDates[0]!;
      const dateLabel = formatIsoDateForReason(targetDate.iso);
      const category = isPromo ? "expired_promo" : "expired_event_or_ticket";
      const kindLabel = isPromo ? "promo/coupon" : "event/ticket";
      return {
        signals,
        verdictTier: "safe",
        verdictCategory: category,
        reasonLine: `Expired: ${kindLabel} date was ${dateLabel}`,
        ruleEvidence: [
          `past_date:${targetDate.iso}`,
          `date_rule:${targetDate.rule}`,
          `context:${category}`,
        ],
      };
    }
  }

  // 6. URL present -> Review
  if (signals.urls.length > 0) {
    const firstUrl = signals.urls[0]!;
    return {
      signals,
      verdictTier: "review",
      verdictCategory: "url_review",
      reasonLine: `Link detected (${firstUrl.domain}): verify it still loads before deleting`,
      ruleEvidence: [`url:${firstUrl.domain}`],
    };
  }

  // 7. Default safe fallback
  return {
    signals,
    verdictTier: "keep",
    verdictCategory: "low_confidence_keep",
    reasonLine: "Not sure why this can be deleted, keeping to be safe",
    ruleEvidence: ["no_safe_expiry_rule_matched"],
  };
}
