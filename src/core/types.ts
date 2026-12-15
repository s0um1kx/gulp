export type VerdictTier = "safe" | "review" | "keep";

export type ContentTag =
  | "OTP / Auth"
  | "Promo / Event"
  | "Finance / Docs"
  | "Chat"
  | "Education"
  | "Code / Dev"
  | "Receipt / Order"
  | "Web / Link"
  | "Social / Q&A"
  | "Photo / Meme"
  | "Random";

export type VerdictRuleCategory =
  | "expired_otp"
  | "expired_event_or_ticket"
  | "expired_promo"
  | "duplicate"
  | "random_clutter"
  | "url_review"
  | "burst_capture_review"
  | "past_date_review"
  | "stale_capture_review"
  | "stale_reference_review"
  | "guardrail_chat"
  | "guardrail_visual_or_face"
  | "guardrail_sensitive_doc"
  | "reference_keep"
  | "low_confidence_keep";

export type ItemState =
  | "queued"
  | "ocr_done"
  | "triaged"
  | "trashed"
  | "restored"
  | "purged"
  | "missing_on_disk"
  | "failed";

export interface ExtractedDateSignal {
  raw: string;
  iso: string;
  isPast: boolean;
  rule: string;
}

export interface ExtractedCodeSignal {
  raw: string;
  kind: "otp" | "coupon" | "tracking" | "other";
  rule: string;
}

export interface ExtractedUrlSignal {
  raw: string;
  domain: string;
  rule: string;
}

export interface ExtractedAmountSignal {
  raw: string;
  currency?: string;
  rule: string;
}

export interface ExtractedSignals {
  dates: ExtractedDateSignal[];
  codes: ExtractedCodeSignal[];
  urls: ExtractedUrlSignal[];
  amounts: ExtractedAmountSignal[];
}

export interface DuplicateReference {
  survivorId: string;
  survivorFilename: string;
  matchKind: "exact" | "near";
}

export interface BurstReference {
  earlierId: string;
  earlierFilename: string;
  deltaSeconds: number;
}

export interface ScreenshotItem {
  id: string;
  schemaVersion: 1;
  sha256: string;
  dhash: string | null;
  originalFilename: string | null;
  relativePath: string | null;
  directoryId: string | null;
  sourceMode: "directory_handle" | "file_import";
  byteSize: number;
  width: number;
  height: number;
  capturedAt: number;
  createdAt: number;
  updatedAt?: number;
  state: ItemState;
  errorMessage?: string;
  retryCount: number;

  ocrEngine: string;
  ocrText: string;
  ocrGist: string;
  ocrMeanConf: number;
  ocrMinCodeConf: number;
  ocrDurationMs: number;

  signals: ExtractedSignals;
  contentTag: ContentTag;
  tags: ContentTag[];
  verdictTier: VerdictTier;
  verdictCategory: VerdictRuleCategory;
  reasonLine: string;
  ruleEvidence: string[];

  trashedAt: number | null;
  trashedFilename: string | null;
  purgeAfterAt: number | null;
  userFeedback: "confirmed_safe" | "wrongly_marked_safe" | "kept" | null;
  thumbnailWebp: Blob | null;
}

export interface CoreEvalInput {
  id: string;
  ocrText: string;
  ocrMeanConf: number;
  ocrMinCodeConf: number;
  width: number;
  height: number;
  capturedAt: number;
  duplicateOf?: DuplicateReference;
  burstOf?: BurstReference;
  /** Optional threshold override for evaluation curve sweeps (default 55). */
  minMeanConf?: number;
}

export interface CoreEvalResult {
  ocrGist: string;
  signals: ExtractedSignals;
  contentTag: ContentTag;
  tags: ContentTag[];
  verdictTier: VerdictTier;
  verdictCategory: VerdictRuleCategory;
  reasonLine: string;
  ruleEvidence: string[];
}

export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
export const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
