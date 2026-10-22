export const LANGUAGE_TAGS = ["en", "es", "fr"] as const;
export const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;

export type LanguageTag = (typeof LANGUAGE_TAGS)[number];
export type CefrLevel = (typeof CEFR_LEVELS)[number];

const languageTagSet: readonly string[] = LANGUAGE_TAGS;
const cefrSet: readonly string[] = CEFR_LEVELS;

export function isLanguageTag(value: string): value is LanguageTag {
  return languageTagSet.includes(value);
}

export function isCefrLevel(value: string): value is CefrLevel {
  return cefrSet.includes(value);
}
