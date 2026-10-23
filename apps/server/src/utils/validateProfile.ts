import { isCefrLevel, isLanguageTag } from "./languages";
import type { ProfileInput } from "../types";

const MAX_INTRODUCTION = 500;

export type ValidationResult =
  | { ok: true; value: ProfileInput }
  | { ok: false; message: string };

export function validateProfile(body: unknown): ValidationResult {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "Profile body must be an object." };
  }

  const record = body as Record<string, unknown>;

  if (Array.isArray(record.native_language)) {
    return { ok: false, message: "More than one native language." };
  }

  if (typeof record.native_language !== "string") {
    return { ok: false, message: "Native language is required." };
  }

  const nativeLanguage = record.native_language.trim();
  const nativeError = languageError(nativeLanguage, "Native language");
  if (nativeError) {
    return { ok: false, message: nativeError };
  }
  if (!isLanguageTag(nativeLanguage)) {
    return { ok: false, message: "Native language must be en, es, or fr." };
  }

  if (!Array.isArray(record.proficient)) {
    return { ok: false, message: "proficient must be an array." };
  }

  if (!Array.isArray(record.targets)) {
    return { ok: false, message: "targets must be an array." };
  }

  let introduction = "";
  if (record.introduction !== undefined && record.introduction !== null) {
    if (typeof record.introduction !== "string") {
      return { ok: false, message: "Introduction must be text." };
    }
    introduction = record.introduction;
  }

  if (introduction.length > MAX_INTRODUCTION) {
    return {
      ok: false,
      message: "Introduction must be at most 500 characters.",
    };
  }

  const proficient: ProfileInput["proficient"] = [];
  const seenProficient = new Set<string>();
  for (const row of record.proficient) {
    if (row === null || typeof row !== "object" || Array.isArray(row)) {
      return { ok: false, message: "Each proficient language must be an object." };
    }
    const item = row as Record<string, unknown>;
    if (typeof item.language !== "string") {
      return { ok: false, message: "Each proficient language needs a language tag." };
    }
    const language = item.language.trim();
    const tagError = languageError(language, "Proficient language");
    if (tagError) {
      return { ok: false, message: tagError };
    }
    if (!isLanguageTag(language)) {
      return { ok: false, message: "Proficient language must be en, es, or fr." };
    }
    if (seenProficient.has(language)) {
      return { ok: false, message: "Duplicate proficient language." };
    }
    seenProficient.add(language);
    if (typeof item.claimed_cefr !== "string" || !isCefrLevel(item.claimed_cefr)) {
      return { ok: false, message: "Unknown CEFR level." };
    }
    proficient.push({ language, claimed_cefr: item.claimed_cefr });
  }
  if (proficient.length === 0) {
    return { ok: false, message: "Choose at least one proficient language." };
  }

  const targets: ProfileInput["targets"] = [];
  const seenTargets = new Set<string>();
  for (const tag of record.targets) {
    if (typeof tag !== "string") {
      return { ok: false, message: "Each target language must be a tag." };
    }
    const language = tag.trim();
    const tagError = languageError(language, "Target language");
    if (tagError) {
      return { ok: false, message: tagError };
    }
    if (!isLanguageTag(language)) {
      return { ok: false, message: "Target language must be en, es, or fr." };
    }
    if (seenTargets.has(language)) {
      return { ok: false, message: "Duplicate target language." };
    }
    seenTargets.add(language);
    targets.push(language);
  }

  return {
    ok: true,
    value: {
      native_language: nativeLanguage,
      introduction,
      proficient,
      targets,
    },
  };
}

function languageError(tag: string, label: string): string | null {
  if (!tag) {
    return `${label} is required.`;
  }
  if (!isLanguageTag(tag)) {
    return `${label} must be en, es, or fr.`;
  }
  return null;
}
