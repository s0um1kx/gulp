import { extractSignals, formatIsoDateForReason } from "./extractors.ts";
import { checkGuardrails } from "./guardrails.ts";
import { buildOcrGist, normalizeOcrText } from "./normalize.ts";
import {
  TWENTY_FOUR_HOURS_MS,
  type CoreEvalInput,
  type CoreEvalResult,
} from "./types.ts";

const SIXTY_DAYS_MS = 60 * 24 * 60 * 60 * 1000;

const PROMO_KEYWORDS =
  /\b(valid\s+till|valid\s+until|expires|expired|offer\s+ends|coupon|promo|voucher|discount|deal)\b/i;

const EVENT_TICKET_KEYWORDS =
  /\b(boarding|admit\s+one|check-in|ticket|event|concert|flight|train|gate|seat|showtime|pass)\b/i;

function formatUtcTimestamp(ms: number): string {
  const iso = new Date(ms).toISOString().slice(0, 10);
  return formatIsoDateForReason(iso);
}

function classifyReferenceKeep(normalizedText: string): string {
  if (
    /(?:\b(?:pointer|struct|array|function|algorithm|complexity|rubric|interview|question|python|typescript|javascript|editor|variable|recursion|binary)\b|\b\d+\.\s+[A-Z])/i.test(
      normalizedText,
    )
  ) {
    return "Keep: notes, code, or interview prep";
  }
  if (
    /\b(?:course|assignment|lecture|syllabus|tutorial|module|certification|coursera|udemy|deeplearning)\b/i.test(
      normalizedText,
    )
  ) {
    return "Keep: course or study material";
  }
  if (
    /\b(?:what would|what is the|if you could|upvote|retweet|followers|linkedin|reddit|storytelling)\b/i.test(
      normalizedText,
    )
  ) {
    return "Keep: social post or Q&A";
  }
  return "Keep: reference screenshot (no expiry detected)";
}

/**
 * Pure deterministic verdict engine. Always receives explicit nowMs so eval and tests
 * match production rules identically.
 */
export function evaluateScreenshot(input: CoreEvalInput, nowMs: number): CoreEvalResult {
  const normalizedText = normalizeOcrText(input.ocrText);
  const ocrGist = buildOcrGist(normalizedText);
  const signals = extractSignals(normalizedText, nowMs);

  // 1. Duplicate copy (survivor already excluded by assignDuplicates)
  if (input.duplicateOf) {
    const { survivorFilename, matchKind } = input.duplicateOf;
    return {
      ocrGist,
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
  if (guardrail && guardrail.category !== "guardrail_visual_or_face") {
    return {
      ocrGist,
      signals,
      verdictTier: "keep",
      verdictCategory: guardrail.category,
      reasonLine: guardrail.reasonLine,
      ruleEvidence: guardrail.evidence,
    };
  }

  const minMeanConf = input.minMeanConf ?? 55;
  const hasHighMeanConf = input.ocrMeanConf >= minMeanConf;
  const hasMediumMeanConf = input.ocrMeanConf >= 35;

  // 3. Expired OTP (captured > 24h ago with high code confidence)
  const otpCodes = signals.codes.filter((c) => c.kind === "otp");
  if (
    !guardrail &&
    otpCodes.length > 0 &&
    input.ocrMinCodeConf >= 75 &&
    input.capturedAt < nowMs - TWENTY_FOUR_HOURS_MS
  ) {
    const capturedLabel = formatUtcTimestamp(input.capturedAt);
    if (hasHighMeanConf) {
      return {
        ocrGist,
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
    if (hasMediumMeanConf) {
      return {
        ocrGist,
        signals,
        verdictTier: "review",
        verdictCategory: "expired_otp",
        reasonLine: `Possible expired OTP (${otpCodes[0]!.raw}) from ${capturedLabel} — check before deleting`,
        ruleEvidence: [
          `otp:${otpCodes[0]!.raw}`,
          `low_mean_conf:${Math.round(input.ocrMeanConf)}`,
        ],
      };
    }
  }

  // 4. Expired event, ticket, or promo/coupon (past date beyond 48h buffer + context keyword)
  const pastDates = signals.dates.filter((d) => d.isPast);
  if (!guardrail && pastDates.length > 0) {
    const isPromo = PROMO_KEYWORDS.test(normalizedText);
    const isEventOrTicket = EVENT_TICKET_KEYWORDS.test(normalizedText);
    if (isPromo || isEventOrTicket) {
      const targetDate = pastDates[0]!;
      const dateLabel = formatIsoDateForReason(targetDate.iso);
      const category = isPromo ? "expired_promo" : "expired_event_or_ticket";
      const kindLabel = isPromo ? "promo/coupon" : "event/ticket";
      if (hasHighMeanConf) {
        return {
          ocrGist,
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
      if (hasMediumMeanConf) {
        return {
          ocrGist,
          signals,
          verdictTier: "review",
          verdictCategory: category,
          reasonLine: `Possible expired ${kindLabel} (${dateLabel}) — low text confidence, check before deleting`,
          ruleEvidence: [
            `past_date:${targetDate.iso}`,
            `low_mean_conf:${Math.round(input.ocrMeanConf)}`,
          ],
        };
      }
    }
  }

  // 5. URL present -> Review
  if (signals.urls.length > 0) {
    const firstUrl = signals.urls[0]!;
    return {
      ocrGist,
      signals,
      verdictTier: "review",
      verdictCategory: "url_review",
      reasonLine: `Link detected (${firstUrl.domain}): verify it still loads before deleting`,
      ruleEvidence: [`url:${firstUrl.domain}`],
    };
  }

  // 6. Burst capture -> Review
  if (input.burstOf) {
    return {
      ocrGist,
      signals,
      verdictTier: "review",
      verdictCategory: "burst_capture_review",
      reasonLine: `Taken ${input.burstOf.deltaSeconds}s after ${input.burstOf.earlierFilename} — keep only the best shot?`,
      ruleEvidence: [`burst_delta_s:${input.burstOf.deltaSeconds}`],
    };
  }

  // 7. Non-promo past date -> Review
  if (!guardrail && pastDates.length > 0 && hasHighMeanConf) {
    const targetDate = pastDates[0]!;
    return {
      ocrGist,
      signals,
      verdictTier: "review",
      verdictCategory: "past_date_review",
      reasonLine: `Past date found (${formatIsoDateForReason(targetDate.iso)}): check if still needed`,
      ruleEvidence: [`past_date:${targetDate.iso}`],
    };
  }

  // 8. Visual/low-text guardrail stays protected in Keep
  if (guardrail) {
    return {
      ocrGist,
      signals,
      verdictTier: "keep",
      verdictCategory: guardrail.category,
      reasonLine: guardrail.reasonLine,
      ruleEvidence: guardrail.evidence,
    };
  }

  // 9. Older non-guardrail capture (> 60 days) -> Review
  if (input.capturedAt > 0 && nowMs - input.capturedAt > SIXTY_DAYS_MS) {
    const daysAgo = Math.round((nowMs - input.capturedAt) / (24 * 60 * 60 * 1000));
    return {
      ocrGist,
      signals,
      verdictTier: "review",
      verdictCategory: "stale_capture_review",
      reasonLine: `Captured ${daysAgo} days ago — still need this screenshot?`,
      ruleEvidence: [`age_days:${daysAgo}`],
    };
  }

  // 10. Low OCR reliability gate
  if (!hasHighMeanConf) {
    return {
      ocrGist,
      signals,
      verdictTier: "keep",
      verdictCategory: "low_confidence_keep",
      reasonLine: "Not sure (low text confidence), keeping this to be safe",
      ruleEvidence: [`ocr_mean_conf:${Math.round(input.ocrMeanConf)}`],
    };
  }

  // 11. Content-aware reference Keep
  return {
    ocrGist,
    signals,
    verdictTier: "keep",
    verdictCategory: "reference_keep",
    reasonLine: classifyReferenceKeep(normalizedText),
    ruleEvidence: ["reference_keep"],
  };
}
