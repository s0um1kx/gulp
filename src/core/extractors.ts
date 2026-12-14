import { fixDigitConfusions, normalizeOcrText } from "./normalize.ts";
import {
  FORTY_EIGHT_HOURS_MS,
  type ExtractedAmountSignal,
  type ExtractedCodeSignal,
  type ExtractedDateSignal,
  type ExtractedSignals,
  type ExtractedUrlSignal,
} from "./types.ts";

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const SHORT_MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const COUPON_STOPWORDS = new Set([
  "VALID",
  "UNTIL",
  "EXPIRES",
  "EXPIRED",
  "ONLY",
  "TODAY",
  "OFFER",
  "APPLY",
  "CHECKOUT",
  "QUALITY",
  "EXAMPLES",
  "EDITOR",
  "AGAINST",
  "REVIEW",
  "BLOCK",
  "SNIPPET",
  "BASE-AWARE",
]);

function makeEndOfDayUtc(year: number, month0: number, day: number): number | null {
  if (year < 1990 || year > 2100 || month0 < 0 || month0 > 11 || day < 1 || day > 31) {
    return null;
  }
  const probe = new Date(Date.UTC(year, month0, day, 23, 59, 59, 999));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month0 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return probe.getTime();
}

function toIsoDate(year: number, month0: number, day: number): string {
  const m = String(month0 + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

export function formatIsoDateForReason(iso: string): string {
  const parts = iso.split("-");
  const year = Number(parts[0]);
  const month0 = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const monthLabel = SHORT_MONTH_NAMES[month0];
  if (!monthLabel || Number.isNaN(year) || Number.isNaN(day)) return iso;
  return `${monthLabel} ${day}, ${year}`;
}

function extractDates(text: string, nowMs: number): ExtractedDateSignal[] {
  const results: ExtractedDateSignal[] = [];
  const seen = new Set<string>();
  const cutoffMs = nowMs - FORTY_EIGHT_HOURS_MS;

  const pushDate = (raw: string, year: number, month0: number, day: number, rule: string) => {
    const endMs = makeEndOfDayUtc(year, month0, day);
    if (endMs === null) return;
    const iso = toIsoDate(year, month0, day);
    const key = `${iso}|${raw}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ raw, iso, isPast: endMs < cutoffMs, rule });
  };

  // YYYY-MM-DD
  for (const m of text.matchAll(/\b(20\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b/g)) {
    pushDate(m[0], Number(m[1]), Number(m[2]) - 1, Number(m[3]), "date_iso_ymd");
  }

  // DD/MM/YYYY or MM/DD/YYYY (supports / or -)
  for (const m of text.matchAll(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/g)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const year = Number(m[3]);
    if (a > 12 && b <= 12) {
      pushDate(m[0], year, b - 1, a, "date_dmy_slash");
    } else if (b > 12 && a <= 12) {
      pushDate(m[0], year, a - 1, b, "date_mdy_slash");
    } else if (a <= 12 && b <= 12) {
      pushDate(m[0], year, b - 1, a, "date_dmy_slash");
    }
  }

  // DD/MM/YY (2-digit year 20..29)
  for (const m of text.matchAll(/\b(\d{1,2})[/-](\d{1,2})[/-](2\d)\b/g)) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const year = 2000 + Number(m[3]);
    if (a > 12 && b <= 12) {
      pushDate(m[0], year, b - 1, a, "date_dmy_short_year");
    } else if (b > 12 && a <= 12) {
      pushDate(m[0], year, a - 1, b, "date_mdy_short_year");
    } else if (a <= 12 && b <= 12) {
      pushDate(m[0], year, b - 1, a, "date_dmy_short_year");
    }
  }

  // DD MMM YYYY or DD-MMM-YYYY (e.g. 14 Oct 2025 or 14-Oct-2025)
  for (const m of text.matchAll(/\b(\d{1,2})[\s-]+([A-Za-z]{3,9}),?[\s-]+(20\d{2})\b/g)) {
    const month0 = MONTHS[m[2]?.toLowerCase() ?? ""];
    if (month0 !== undefined) {
      pushDate(m[0], Number(m[3]), month0, Number(m[1]), "date_d_mon_y");
    }
  }

  // MMM DD, YYYY (e.g. Oct 14, 2025 or March 5 2025)
  for (const m of text.matchAll(/\b([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/g)) {
    const month0 = MONTHS[m[1]?.toLowerCase() ?? ""];
    if (month0 !== undefined) {
      pushDate(m[0], Number(m[3]), month0, Number(m[2]), "date_mon_d_y");
    }
  }

  // MMM YYYY (end of month)
  for (const m of text.matchAll(/\b([A-Za-z]{3,9})\s+(20\d{2})\b/g)) {
    const month0 = MONTHS[m[1]?.toLowerCase() ?? ""];
    if (month0 !== undefined) {
      const year = Number(m[2]);
      const lastDay = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
      pushDate(m[0], year, month0, lastDay, "date_mon_y");
    }
  }

  // Handle common OCR ".Al" (capital A + lowercase L) confusion for ".ai" domains removed from extractDates
  return results;
}

function extractCodes(text: string): ExtractedCodeSignal[] {
  const results: ExtractedCodeSignal[] = [];
  const seen = new Set<string>();

  const pushCode = (raw: string, kind: ExtractedCodeSignal["kind"], rule: string) => {
    const key = `${kind}|${raw}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ raw, kind, rule });
  };

  // Forward OTP: "OTP is 482910", "Verification code: 123456", "OTP for acct ending 4321 is 592811"
  for (const m of text.matchAll(
    /\b(?:otp|verification\s+code|one[- ]time(?:\s+password|\s+passcode|\s+code)?|security\s+code|passcode)\b(?:[^\n]{0,50}?\b(?:is|are|:|=)\s*|\s*[:#=-]?\s*)([0-9OIlSB]{4,8})\b/gi,
  )) {
    const normalized = fixDigitConfusions(m[1] ?? "");
    if (/^\d{4,8}$/.test(normalized)) {
      pushCode(normalized, "otp", "code_otp_keyword_prefix");
    }
  }

  // Reverse OTP: "482910 is your OTP / verification code"
  for (const m of text.matchAll(
    /\b([0-9OIlSB]{4,8})\s+is\s+your\s+(?:otp|verification\s+code|one[- ]time(?:\s+password|\s+passcode|\s+code)?|security\s+code)\b/gi,
  )) {
    const normalized = fixDigitConfusions(m[1] ?? "");
    if (/^\d{4,8}$/.test(normalized)) {
      pushCode(normalized, "otp", "code_otp_keyword_suffix");
    }
  }

  // Coupon / promo codes: require explicit promo/coupon/voucher/use-code or "code:" separator,
  // and require digits or native uppercase in the raw text so prose like "code quality" never triggers.
  const isLikelyCouponToken = (rawToken: string): boolean => {
    const upper = rawToken.toUpperCase();
    if (COUPON_STOPWORDS.has(upper) || upper.length < 4) return false;
    const hasDigit = /\d/.test(rawToken);
    const isNativeUpper = rawToken === upper && /[A-Z]{4,}/.test(rawToken);
    return hasDigit || isNativeUpper;
  };

  for (const m of text.matchAll(
    /\b(?:promo\s*code|coupon\s*code|voucher\s*code|discount\s*code|use\s+code)\s*[:#-]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,17})\b/gi,
  )) {
    const rawCandidate = m[1] ?? "";
    if (isLikelyCouponToken(rawCandidate)) {
      pushCode(rawCandidate.toUpperCase(), "coupon", "code_coupon_keyword");
    }
  }

  for (const m of text.matchAll(/\bcode\s*[:#]\s*([A-Za-z0-9][A-Za-z0-9-]{3,17})\b/gi)) {
    const rawCandidate = m[1] ?? "";
    if (isLikelyCouponToken(rawCandidate)) {
      pushCode(rawCandidate.toUpperCase(), "coupon", "code_coupon_separator");
    }
  }

  // Tracking / order references
  for (const m of text.matchAll(
    /\b(?:tracking|awb|shipment)\s*(?:id|no|number|#)?\s*[:#-]?\s*([A-Z0-9-]{8,22})\b/gi,
  )) {
    const candidate = (m[1] ?? "").toUpperCase();
    if (/\d/.test(candidate)) {
      pushCode(candidate, "tracking", "code_tracking_keyword");
    }
  }

  return results;
}

function extractUrls(text: string): ExtractedUrlSignal[] {
  const results: ExtractedUrlSignal[] = [];
  const seen = new Set<string>();
  const codeLikePrefixes = new Set(["this", "self", "process", "window", "console", "math", "json", "object"]);

  for (const m of text.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})(?:\/[^\s<>)"']*)?/gi)) {
    const raw = m[0];
    const domain = (m[1] ?? "").toLowerCase().replace(/^www\./, "");
    if (domain && !seen.has(domain)) {
      seen.add(domain);
      results.push({ raw, domain, rule: "url_http_scheme" });
    }
  }

  // Bare domain matches (ignore email addresses, file names, and code member calls like foo.to() )
  for (const m of text.matchAll(
    /(?<![@\w.])\b((?:[a-z0-9-]+\.)+(?:com|in|org|net|io|dev|co|ai|edu|gov|app|me|xyz|uk|ca|au|de|fr|tv|gg|to|so|sh))(\/[^\s<>)"']*)?\b(?!\s*\()/gi,
  )) {
    const raw = m[0];
    const domain = (m[1] ?? "").toLowerCase().replace(/^www\./, "");
    const firstLabel = domain.split(".")[0] ?? "";
    if (codeLikePrefixes.has(firstLabel)) continue;
    if (domain && !seen.has(domain)) {
      seen.add(domain);
      results.push({ raw, domain, rule: "url_bare_domain" });
    }
  }

  // Handle common OCR ".Al" (capital A + lowercase L) confusion for ".ai" domains
  for (const m of text.matchAll(/(?<![@\w.])\b([A-Za-z0-9-]{3,})\.Al\b(?!\s*\()/g)) {
    const domain = `${(m[1] ?? "").toLowerCase()}.ai`;
    if (!seen.has(domain)) {
      seen.add(domain);
      results.push({ raw: m[0], domain, rule: "url_ai_ocr_domain" });
    }
  }

  return results;
}

function extractAmounts(text: string): ExtractedAmountSignal[] {
  const results: ExtractedAmountSignal[] = [];
  const seen = new Set<string>();
  const currencyMap: Record<string, string> = {
    $: "USD",
    "₹": "INR",
    "€": "EUR",
    "£": "GBP",
    USD: "USD",
    INR: "INR",
    EUR: "EUR",
    GBP: "GBP",
  };

  for (const m of text.matchAll(/([$₹€£]|USD|INR|EUR|GBP)\s?(\d[\d,]*(?:\.\d{1,2})?)/g)) {
    const raw = m[0];
    if (seen.has(raw)) continue;
    seen.add(raw);
    results.push({
      raw,
      currency: currencyMap[m[1] ?? ""],
      rule: "amount_currency",
    });
  }

  return results;
}

export function extractSignals(rawText: string, nowMs: number): ExtractedSignals {
  const text = normalizeOcrText(rawText);
  return {
    dates: extractDates(text, nowMs),
    codes: extractCodes(text),
    urls: extractUrls(text),
    amounts: extractAmounts(text),
  };
}
