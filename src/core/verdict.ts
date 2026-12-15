import { classifyContentTags } from "./classifier.ts";
import { extractSignals, formatIsoDateForReason } from "./extractors.ts";
import { checkGuardrails } from "./guardrails.ts";
import { buildOcrGist, normalizeOcrText } from "./normalize.ts";
import {
  TWENTY_FOUR_HOURS_MS,
  type CoreEvalInput,
  type CoreEvalResult,
} from "./types.ts";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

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
  const ocrGist = buildOcrGist(normalizedText);
  const signals = extractSignals(normalizedText, nowMs);
  const guardrail = checkGuardrails({ ocrText: normalizedText, signals });
  const isPromo = PROMO_KEYWORDS.test(normalizedText);
  const isEventOrTicket = EVENT_TICKET_KEYWORDS.test(normalizedText);

  const { contentTag, tags } = classifyContentTags({
    normalizedText,
    signals,
    guardrailCategory: guardrail?.category ?? null,
    isPromoOrEvent: isPromo || isEventOrTicket,
  });

  // 1. Duplicate copy (survivor already excluded by assignDuplicates)
  if (input.duplicateOf) {
    const { survivorFilename, matchKind } = input.duplicateOf;
    return {
      ocrGist,
      signals,
      contentTag,
      tags,
      verdictTier: "safe",
      verdictCategory: "duplicate",
      reasonLine:
        matchKind === "exact"
          ? `Duplicate: exact match of ${survivorFilename} kept in your folder`
          : `Duplicate: near-identical copy of ${survivorFilename} kept in your folder`,
      ruleEvidence: [`duplicate_${matchKind}:${survivorFilename}`],
    };
  }

  // 2. Hard guardrails (Finance/Docs and Chat) always stay in Keep
  if (guardrail && guardrail.category !== "guardrail_visual_or_face") {
    return {
      ocrGist,
      signals,
      contentTag,
      tags,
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
        contentTag,
        tags,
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
        contentTag,
        tags,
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
  if (!guardrail && pastDates.length > 0 && (isPromo || isEventOrTicket)) {
    const targetDate = pastDates[0]!;
    const dateLabel = formatIsoDateForReason(targetDate.iso);
    const category = isPromo ? "expired_promo" : "expired_event_or_ticket";
    const kindLabel = isPromo ? "promo/coupon" : "event/ticket";
    if (hasHighMeanConf) {
      return {
        ocrGist,
        signals,
        contentTag,
        tags,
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
        contentTag,
        tags,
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

  // 5. Burst capture -> Review
  if (input.burstOf) {
    return {
      ocrGist,
      signals,
      contentTag,
      tags,
      verdictTier: "review",
      verdictCategory: "burst_capture_review",
      reasonLine: `Taken ${input.burstOf.deltaSeconds}s after ${input.burstOf.earlierFilename} — keep only the best shot?`,
      ruleEvidence: [`burst_delta_s:${input.burstOf.deltaSeconds}`],
    };
  }

  // 6. Active OTP (< 24h) or Future Promo/Event -> Keep
  if (
    (otpCodes.length > 0 && input.capturedAt >= nowMs - TWENTY_FOUR_HOURS_MS) ||
    ((isPromo || isEventOrTicket) && signals.dates.some((d) => !d.isPast))
  ) {
    return {
      ocrGist,
      signals,
      contentTag,
      tags,
      verdictTier: "keep",
      verdictCategory: "reference_keep",
      reasonLine: `Keep: active ${contentTag} screenshot`,
      ruleEvidence: [`active:${contentTag}`],
    };
  }

  // 7. Random / ephemeral UI clutter -> Safe to delete (flipped default)
  if (contentTag === "Random" && hasMediumMeanConf) {
    return {
      ocrGist,
      signals,
      contentTag,
      tags,
      verdictTier: "safe",
      verdictCategory: "random_clutter",
      reasonLine: "Random: temporary UI or screen grab with no personal, doc, or study info",
      ruleEvidence: ["tag:Random", `ocr_mean_conf:${Math.round(input.ocrMeanConf)}`],
    };
  }

  // 8. URL present -> Review
  if (signals.urls.length > 0) {
    const firstUrl = signals.urls[0]!;
    return {
      ocrGist,
      signals,
      contentTag,
      tags,
      verdictTier: "review",
      verdictCategory: "url_review",
      reasonLine: `Link detected (${firstUrl.domain}): verify it still loads before deleting`,
      ruleEvidence: [`url:${firstUrl.domain}`],
    };
  }

  // 9. Photo / low-text meme -> Review (so user decides instead of hiding in Keep)
  if (guardrail && guardrail.category === "guardrail_visual_or_face") {
    return {
      ocrGist,
      signals,
      contentTag,
      tags,
      verdictTier: "review",
      verdictCategory: "guardrail_visual_or_face",
      reasonLine: "Photo or visual capture with little text — keep or delete?",
      ruleEvidence: guardrail.evidence,
    };
  }

  // 10. Non-promo past date -> Review
  if (pastDates.length > 0 && hasHighMeanConf) {
    const targetDate = pastDates[0]!;
    return {
      ocrGist,
      signals,
      contentTag,
      tags,
      verdictTier: "review",
      verdictCategory: "past_date_review",
      reasonLine: `Past date found (${formatIsoDateForReason(targetDate.iso)}): check if still needed`,
      ruleEvidence: [`past_date:${targetDate.iso}`],
    };
  }

  // 11. Low OCR reliability gate -> Review
  if (!hasHighMeanConf) {
    return {
      ocrGist,
      signals,
      contentTag,
      tags,
      verdictTier: "review",
      verdictCategory: "low_confidence_keep",
      reasonLine: "Low text confidence — review before keeping or deleting",
      ruleEvidence: [`ocr_mean_conf:${Math.round(input.ocrMeanConf)}`],
    };
  }

  // 12. Education, Code / Dev, Receipt / Order, Social / Q&A -> Review if > 30d old, Keep if recent
  const ageMs = input.capturedAt > 0 ? Math.max(0, nowMs - input.capturedAt) : 0;
  if (ageMs > THIRTY_DAYS_MS || contentTag === "Social / Q&A" || contentTag === "Web / Link") {
    const daysAgo = Math.round(ageMs / (24 * 60 * 60 * 1000));
    return {
      ocrGist,
      signals,
      contentTag,
      tags,
      verdictTier: "review",
      verdictCategory: "stale_reference_review",
      reasonLine:
        daysAgo > 0
          ? `${contentTag} (${daysAgo}d old): check if you still need this`
          : `${contentTag}: check if you want to keep this`,
      ruleEvidence: [`tag:${contentTag}`, `age_days:${daysAgo}`],
    };
  }

  return {
    ocrGist,
    signals,
    contentTag,
    tags,
    verdictTier: "keep",
    verdictCategory: "reference_keep",
    reasonLine: `Keep: recent ${contentTag} screenshot`,
    ruleEvidence: [`tag:${contentTag}`],
  };
}
