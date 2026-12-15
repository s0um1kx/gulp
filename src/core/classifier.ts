import type { ContentTag, ExtractedSignals } from "./types.ts";

const EDUCATION_PATTERN =
  /\b(course|courses|assignment|assignments|lecture|syllabus|tutorial|module|certification|coursera|udemy|deeplearning|university|semester|exam|quiz|chapter|unit\s+\d+|pointers?|struct|structures|arrays?|algorithm|complexity|interview\s+questions?|rubric|study|lesson|curriculum|book\s+list|checklist|recipe|ingredients|reading\s+notes?)\b/i;

const CODE_DEV_PATTERN =
  /\b(const\s+\w+|let\s+\w+|function\s+\w+|import\s+.+from|export\s+(?:default|function|const)|console\.|github|typescript|javascript|python|react|docker|endpoint|localhost|npm\s+|git\s+|stack\s+trace|compiler|repository|coding\s+agent|practice\s+editor|code\s+quality|code\s+editor)\b/i;

const RECEIPT_ORDER_PATTERN =
  /\b(order\s*#|order\s+id|receipt|paid|payment\s+confirmed|delivered|subtotal|total\s+due|invoice\s*#)\b/i;

const SOCIAL_QA_PATTERN =
  /\b(what would|what is the|if you could|upvote|retweet|followers|linkedin|reddit|storytelling|replied|commented)\b/i;

const WEB_UI_LINK_HINT =
  /\b(get\s+started|sign\s+in|log\s+in|pricing|documentation|all\s+courses|membership)\b/i;

export function classifyContentTags(input: {
  normalizedText: string;
  signals: ExtractedSignals;
  guardrailCategory: string | null;
  isPromoOrEvent: boolean;
}): { contentTag: ContentTag; tags: ContentTag[] } {
  const tags: ContentTag[] = [];
  const add = (tag: ContentTag) => {
    if (!tags.includes(tag)) tags.push(tag);
  };

  const text = input.normalizedText;
  const tokenCount = (text.match(/[A-Za-z0-9]+/g) ?? []).length;

  if (input.guardrailCategory === "guardrail_sensitive_doc") add("Finance / Docs");
  if (input.guardrailCategory === "guardrail_chat") add("Chat");
  if (input.signals.codes.some((c) => c.kind === "otp")) add("OTP / Auth");
  if (input.isPromoOrEvent || input.signals.codes.some((c) => c.kind === "coupon")) {
    add("Promo / Event");
  }
  if (
    input.signals.codes.some((c) => c.kind === "tracking") ||
    input.signals.amounts.length > 0 ||
    RECEIPT_ORDER_PATTERN.test(text)
  ) {
    add("Receipt / Order");
  }
  if (EDUCATION_PATTERN.test(text)) add("Education");
  if (CODE_DEV_PATTERN.test(text)) add("Code / Dev");
  if (SOCIAL_QA_PATTERN.test(text)) add("Social / Q&A");
  if (input.signals.urls.length > 0 || (WEB_UI_LINK_HINT.test(text) && tokenCount >= 12)) {
    add("Web / Link");
  }
  if (tags.length === 0 && tokenCount < 12) {
    add("Photo / Meme");
  }
  if (tags.length === 0) {
    add("Random");
  }

  return { contentTag: tags[0]!, tags };
}
