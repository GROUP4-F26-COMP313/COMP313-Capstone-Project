import { CEFR_LEVELS, type CefrLevel } from "@/lib/languages";

// The CEFR module's suggestion, stored as module_result on each certificate
// submission when it is uploaded (FR-013). The admin's level still decides.
export type CefrSuggestion =
  | { kind: "proposed"; level: CefrLevel; source: string | null }
  | { kind: "borderline"; choices: CefrLevel[]; source: string | null }
  | { kind: "skills"; skills: { skill: string; level: CefrLevel | null }[]; source: string | null }
  | { kind: "none"; source: string | null };

const SKILLS = ["listening", "reading", "writing", "speaking"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCefr(value: unknown): value is CefrLevel {
  return typeof value === "string" && (CEFR_LEVELS as readonly string[]).includes(value);
}

function sourceOf(value: Record<string, unknown>): string | null {
  return typeof value.source === "string" && value.source.trim() ? value.source : null;
}

export function readSuggestion(moduleResult: unknown): CefrSuggestion {
  if (!isRecord(moduleResult)) return { kind: "none", source: null };

  // CELPIP, TEF, and TCF report one result per skill and no single level.
  if (SKILLS.every(skill => isRecord(moduleResult[skill]))) {
    const rows = SKILLS.map(skill => moduleResult[skill] as Record<string, unknown>);
    return {
      kind: "skills",
      skills: SKILLS.map((skill, index) => {
        const row = rows[index];
        return { skill, level: row.outcome === "proposed" && isCefr(row.cefr) ? row.cefr : null };
      }),
      source: rows.map(sourceOf).find(Boolean) ?? null,
    };
  }

  const source = sourceOf(moduleResult);
  if (moduleResult.outcome === "proposed" && isCefr(moduleResult.cefr)) {
    return { kind: "proposed", level: moduleResult.cefr, source };
  }
  if (moduleResult.outcome === "borderline" && Array.isArray(moduleResult.choices)) {
    const choices = moduleResult.choices.filter(isCefr);
    if (choices.length) return { kind: "borderline", choices, source };
  }
  return { kind: "none", source };
}

// Only a single proposed level pre-fills the approval dropdown; anything less
// certain leaves the choice to the admin.
export function defaultLevel(suggestion: CefrSuggestion): CefrLevel | null {
  return suggestion.kind === "proposed" ? suggestion.level : null;
}

export function suggestedLevels(suggestion: CefrSuggestion): CefrLevel[] {
  if (suggestion.kind === "proposed") return [suggestion.level];
  if (suggestion.kind === "borderline") return suggestion.choices;
  return [];
}

// Sources are either an official chart URL or a short label such as
// "ETS band scale, January 2026".
export function sourceLink(source: string | null): string | null {
  return source && /^https?:\/\//i.test(source) ? source : null;
}
