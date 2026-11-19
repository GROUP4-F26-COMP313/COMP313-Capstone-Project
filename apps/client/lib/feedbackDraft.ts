// End-of-call feedback. Rating is the 0.5 grid from 0 through 5.
// Tags are optional. A repeated or unknown tag is rejected. There is no note.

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
}

export const EMPTY_FEEDBACK: FeedbackDraft = { rating: null, tags: [] };

export function selectRating(draft: FeedbackDraft, rating: number): FeedbackDraft {
  if (!RATING_STEPS.some(step => step === rating)) {
    throw new Error("Rating must be from 0 to 5 in steps of 0.5.");
  }
  return { ...draft, rating };
}

export function selectTag(draft: FeedbackDraft, tag: string): FeedbackDraft {
  if (!isFeedbackTag(tag)) {
    throw new Error("Unknown tag.");
  }
  if (draft.tags.includes(tag)) {
    throw new Error("Repeated tag.");
  }
  return { ...draft, tags: [...draft.tags, tag] };
}

export function toggleTag(draft: FeedbackDraft, tag: string): FeedbackDraft {
  if (!isFeedbackTag(tag)) {
    throw new Error("Unknown tag.");
  }
  if (draft.tags.includes(tag)) {
    return { ...draft, tags: draft.tags.filter(item => item !== tag) };
  }
  return selectTag(draft, tag);
}

function isFeedbackTag(tag: string): tag is FeedbackTag {
  return FEEDBACK_TAGS.some(item => item === tag);
}
