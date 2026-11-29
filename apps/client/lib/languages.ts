export const LANGUAGES = [
  { tag: "en", label: "English" },
  { tag: "es", label: "Spanish" },
  { tag: "fr", label: "French" },
] as const;

export const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;

export type LanguageTag = (typeof LANGUAGES)[number]["tag"];
export type CefrLevel = (typeof CEFR_LEVELS)[number];

export interface ProficientClaim {
  id?: string;
  language: LanguageTag;
  claimed_cefr: CefrLevel;
  verified?: boolean;
}

export interface EditableProfile {
  reputation: number;
  warning_gate_open?: boolean;
  display_name: string;
  username: string | null;
  role: "learner" | "admin";
  native_language: LanguageTag | null;
  introduction: string;
  proficient: ProficientClaim[];
  targets: LanguageTag[];
  guidelines_accepted?: boolean;
  guidelines_version?: number;
}

export interface ApiError {
  message?: string;
}
