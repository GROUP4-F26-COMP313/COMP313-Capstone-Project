// End-of-call feedback. Rating is the 0.5 grid from 0 through 5.
// Tags are optional. A repeated or unknown tag is rejected.
// A rating under 3 requires a reason. There is no separate note field.

export const FEEDBACK_TAGS = [
  "good-partner",
  "mvp",
  "conversation-starter",
  "no-show",
  "inappropriate-behavior",
] as const;

export type FeedbackTag = (typeof FEEDBACK_TAGS)[number];

export const RATING_STEPS = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as const;

export const TAG_LABELS: Record<FeedbackTag, string> = {
  "good-partner": "Good partner",
  mvp: "MVP",
  "conversation-starter": "Conversation starter",
  "no-show": "No-show",
  "inappropriate-behavior": "Inappropriate behavior",
};

export interface FeedbackDraft {
  rating: number | null;
  tags: FeedbackTag[];
  reason: string;
}

const REASON_LABELS: Partial<Record<FeedbackTag, string>> = {
  "no-show": "No-show",
  "inappropriate-behavior": "Inappropriate behavior",
};

export const EMPTY_FEEDBACK: FeedbackDraft = { rating: null, tags: [], reason: "" };

export function reasonRequired(rating: number | null) {
  return rating !== null && rating < 3;
}

export function normalizeReason(reason: string) {
  return reason.trim();
}

export function validateReason(rating: number | null, reason: string) {
  if (!reasonRequired(rating)) return "";
  if (normalizeReason(reason).length === 0) return "A reason is required for a rating under 3.";
  return "";
}

export function reasonTag(reason: string): FeedbackTag | null {
  const text = normalizeReason(reason).toLowerCase();
  if (text === "no-show") return "no-show";
  if (text === "inappropriate behavior") return "inappropriate-behavior";
  return null;
}

export function tagsForSubmit(draft: FeedbackDraft) {
  const tags = [...draft.tags];
  const mapped = reasonRequired(draft.rating) ? reasonTag(draft.reason) : null;
  if (mapped && !tags.includes(mapped)) tags.push(mapped);
  return tags;
}

export function fillReason(reason: string, label: string) {
  const lines = reason.split(/\n/);
  if (lines.some(line => line.trim() === label)) return reason;
  const trimmed = reason.trim();
  return trimmed ? `${trimmed}\n${label}` : label;
}

export function clearReasonLabel(reason: string, label: string) {
  return reason
    .split(/\n/)
    .filter(line => line.trim() !== label)
    .join("\n")
    .trim();
}

export function selectRating(draft: FeedbackDraft, rating: number): FeedbackDraft {
  if (!RATING_STEPS.some(step => step === rating)) {
    throw new Error("Rating must be from 0 to 5 in steps of 0.5.");
  }
  return { reason: "", ...draft, rating };
}

export function selectTag(draft: FeedbackDraft, tag: string): FeedbackDraft {
  if (!isFeedbackTag(tag)) {
    throw new Error("Unknown tag.");
  }
  if (draft.tags.includes(tag)) {
    throw new Error("Repeated tag.");
  }
  return { reason: "", ...draft, tags: [...draft.tags, tag] };
}

export function toggleTag(draft: FeedbackDraft, tag: string): FeedbackDraft {
  if (!isFeedbackTag(tag)) {
    throw new Error("Unknown tag.");
  }
  if (draft.tags.includes(tag)) {
    return { reason: "", ...draft, tags: draft.tags.filter(item => item !== tag) };
  }
  return selectTag(draft, tag);
}

export function toggleFeedbackTag(draft: FeedbackDraft, tag: string): FeedbackDraft {
  const next = toggleTag(draft, tag);
  const label = isFeedbackTag(tag) ? REASON_LABELS[tag] : undefined;
  if (!label) return next;
  const turningOn = next.tags.includes(tag);
  return { ...next, reason: turningOn ? fillReason(draft.reason ?? "", label) : clearReasonLabel(draft.reason ?? "", label) };
}

function isFeedbackTag(tag: string): tag is FeedbackTag {
  return FEEDBACK_TAGS.some(item => item === tag);
}
