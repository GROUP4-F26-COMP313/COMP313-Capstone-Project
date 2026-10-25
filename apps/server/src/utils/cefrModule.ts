import type { CefrLevel } from "./languages";

export const EXAM_IDS = [
  "ielts_overall",
  "celpip_general",
  "toefl_ibt_0_120",
  "toefl_ibt_1_6",
  "tef_canada",
  "tcf_canada",
] as const;

export type ExamId = (typeof EXAM_IDS)[number];

export const IELTS_SOURCE =
  "https://ielts.org/organisations/ielts-for-organisations/compare-ielts/ielts-and-the-cefr";
export const CELPIP_SOURCE = "https://www.celpip.ca/test-format-scoring/";
export const TOEFL_TOTAL_SOURCE =
  "https://www.eu.ets.org/toefl/institutions/ibt/compare-scores.html";
export const TOEFL_BAND_SOURCE = "ETS band scale, January 2026";

export type SkillModuleResult =
  | { outcome: "proposed"; cefr: CefrLevel; source: string }
  | { outcome: "unmapped"; source: string };

export type ModuleResult =
  | { outcome: "proposed"; cefr: CefrLevel; source: string }
  | { outcome: "borderline"; choices: CefrLevel[]; source: string }
  | { outcome: "unmapped"; source: string }
  | {
      listening: SkillModuleResult;
      reading: SkillModuleResult;
      writing: SkillModuleResult;
      speaking: SkillModuleResult;
    };

export type FrenchSkillScore = {
  score: number;
  cefr: CefrLevel | "below_A1";
};

export type FrenchCertificateScores = {
  listening: FrenchSkillScore;
  reading: FrenchSkillScore;
  writing: FrenchSkillScore;
  speaking: FrenchSkillScore;
};


export type CertificateScores =
  | { overall: number }
  | {
      listening: number | "NA";
      reading: number | "NA";
      writing: number | "NA";
      speaking: number | "NA";
    }
  | { band: number }
  | { total: number }
  | FrenchCertificateScores;

export interface ICefrModule {
  translate(exam: ExamId, scores: unknown): ModuleResult;
}

export const cefrModule: ICefrModule = {
  translate,
};

export function translate(exam: ExamId, scores: unknown): ModuleResult {
  if (
  (exam === "tef_canada" || exam === "tcf_canada") &&
  hasFrenchScores(scores)
) {
  const validRange =
    exam === "tef_canada"
      ? ["listening", "reading", "writing", "speaking"].every(
          (skill) => {
            const score =
              scores[skill as keyof FrenchCertificateScores].score;
            return Number.isInteger(score) && score >= 0 && score <= 699;
          }
        )
      : ["listening", "reading"].every(
          (skill) => {
            const score =
              scores[skill as "listening" | "reading"].score;
            return Number.isInteger(score) && score >= 100 && score <= 699;
          }
        ) &&
        ["writing", "speaking"].every(
          (skill) => {
            const score =
              scores[skill as "writing" | "speaking"].score;
            return Number.isInteger(score) && score >= 0 && score <= 20;
          }
        );

  if (!validRange) {
    return { outcome: "unmapped", source: "Invalid French exam score range" };
      }

      const source =
        exam === "tef_canada"
          ? "https://www.lefrancaisdesaffaires.fr/en/candidate/test-evaluation-francais/tef-canada/results/"
          : "France Éducation international — TCF Canada";

      const skillResult = (
        skill: FrenchSkillScore
      ): SkillModuleResult =>
        skill.cefr === "below_A1"
          ? { outcome: "unmapped", source }
          : { outcome: "proposed", cefr: skill.cefr, source };

      return {
        listening: skillResult(scores.listening),
        reading: skillResult(scores.reading),
        writing: skillResult(scores.writing),
        speaking: skillResult(scores.speaking),
      };
    }


  if (exam === "ielts_overall" && hasNumber(scores, "overall")) {
    return translateIelts(scores.overall);
  }
  if (
    exam === "celpip_general" &&
    hasCelpip(scores)
  ) {
    return {
      listening: translateCelpipLevel(scores.listening),
      reading: translateCelpipLevel(scores.reading),
      writing: translateCelpipLevel(scores.writing),
      speaking: translateCelpipLevel(scores.speaking),
    };
  }
  if (exam === "toefl_ibt_1_6" && hasNumber(scores, "band")) {
    return translateToeflBand(scores.band);
  }
  if (exam === "toefl_ibt_0_120" && hasNumber(scores, "total")) {
    return translateToeflTotal(scores.total);
  }
  return { outcome: "unmapped", source: "unknown" };
}

function translateIelts(overall: number): ModuleResult {
  if (overall === 8.5 || overall === 9) {
    return { outcome: "proposed", cefr: "C2", source: IELTS_SOURCE };
  }
  if (overall === 8) {
    return { outcome: "borderline", choices: ["C1", "C2"], source: IELTS_SOURCE };
  }
  if (overall === 7 || overall === 7.5) {
    return { outcome: "proposed", cefr: "C1", source: IELTS_SOURCE };
  }
  if (overall === 6.5) {
    return { outcome: "borderline", choices: ["B2", "C1"], source: IELTS_SOURCE };
  }
  return { outcome: "unmapped", source: IELTS_SOURCE };
}

function translateCelpipLevel(level: number | "NA"): SkillModuleResult {
  if (level === "NA" || level === 0 || level === 1) {
    return { outcome: "unmapped", source: CELPIP_SOURCE };
  }
  const cefr: CefrLevel | null =
    level === 12
      ? "C2"
      : level >= 10
        ? "C1"
        : level >= 7
          ? "B2"
          : level >= 5
            ? "B1"
            : level >= 3
              ? "A2"
              : level === 2
                ? "A1"
                : null;
  if (!cefr) {
    return { outcome: "unmapped", source: CELPIP_SOURCE };
  }
  return { outcome: "proposed", cefr, source: CELPIP_SOURCE };
}

function translateToeflBand(band: number): ModuleResult {
  const table: Record<string, CefrLevel> = {
    "6": "C2",
    "5.5": "C1",
    "5": "C1",
    "4.5": "B2",
    "4": "B2",
    "3.5": "B1",
    "3": "B1",
    "2.5": "A2",
    "2": "A2",
    "1.5": "A1",
    "1": "A1",
  };
  const cefr = table[String(band)];
  if (!cefr) {
    return { outcome: "unmapped", source: TOEFL_BAND_SOURCE };
  }
  return { outcome: "proposed", cefr, source: TOEFL_BAND_SOURCE };
}

function translateToeflTotal(total: number): ModuleResult {
  if (total >= 114) {
    return { outcome: "proposed", cefr: "C2", source: TOEFL_TOTAL_SOURCE };
  }
  if (total >= 95) {
    return { outcome: "proposed", cefr: "C1", source: TOEFL_TOTAL_SOURCE };
  }
  if (total >= 72) {
    return { outcome: "proposed", cefr: "B2", source: TOEFL_TOTAL_SOURCE };
  }
  if (total >= 42) {
    return { outcome: "proposed", cefr: "B1", source: TOEFL_TOTAL_SOURCE };
  }
  return { outcome: "unmapped", source: TOEFL_TOTAL_SOURCE };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasNumber<Key extends string>(
  value: unknown,
  key: Key,
): value is Record<Key, number> {
  return isRecord(value) && typeof value[key] === "number";
}

function hasCelpip(value: unknown): value is {
  listening: number | "NA";
  reading: number | "NA";
  writing: number | "NA";
  speaking: number | "NA";
} {
  if (!isRecord(value)) {
    return false;
  }
  return (
    isCelpipScore(value.listening) &&
    isCelpipScore(value.reading) &&
    isCelpipScore(value.writing) &&
    isCelpipScore(value.speaking)
  );
}

function isCelpipScore(value: unknown): value is number | "NA" {
  return value === "NA" || typeof value === "number";
}

function isFrenchSkillScore(value: unknown): value is FrenchSkillScore {
  if (!isRecord(value)) {
    return false;
  }

  const validCefrLevels = [
    "A1", "A2", "B1", "B2", "C1", "C2", "below_A1",
  ];

  return (
    typeof value.score === "number" &&
    Number.isFinite(value.score) &&
    value.score >= 0 &&
    typeof value.cefr === "string" &&
    validCefrLevels.includes(value.cefr)
  );
}

function hasFrenchScores(value: unknown): value is FrenchCertificateScores {
  if (!isRecord(value)) {
    return false;
  }

  return (
    isFrenchSkillScore(value.listening) &&
    isFrenchSkillScore(value.reading) &&
    isFrenchSkillScore(value.writing) &&
    isFrenchSkillScore(value.speaking)
  );
}


