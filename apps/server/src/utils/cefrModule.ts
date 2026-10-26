import type { CefrLevel, LanguageTag } from "./languages";

export const EXAM_IDS = [
  "ielts_overall",
  "celpip_general",
  "toefl_ibt_0_120",
  "toefl_ibt_1_6",
  "tef_canada",
  "tcf_canada",
] as const;

export type ExamId = (typeof EXAM_IDS)[number];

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

// A test template describes one exam: which scores it takes, the scale each
// score must sit on, and which CEFR level each score range maps to. A range
// with two levels is borderline: the admin chooses between them. Scores
// outside every range are unmapped. One mapper and one validator read every
// template, so adding an exam means adding a template (FR-013, DD-006).

export interface ScoreScale {
  min: number;
  max: number;
  step: number;
}

export interface ScoreRange {
  min: number;
  max: number;
  levels: [CefrLevel] | [CefrLevel, CefrLevel];
}

interface TemplateBase {
  exam: ExamId;
  label: string;
  language: LanguageTag;
  source: string;
  scale: ScoreScale;
  ranges: ScoreRange[];
}

// One overall score, stored under `field` and shown as `fieldLabel`.
export interface OverallTemplate extends TemplateBase {
  scoring: "overall";
  field: "overall" | "band" | "total";
  fieldLabel: string;
}

// One score per skill, each on the same scale. "NA" means not assessed.
// The module never picks a single level for these.
export interface SkillsTemplate extends TemplateBase {
  scoring: "skills";
}

export type TestTemplate = OverallTemplate | SkillsTemplate;

const SKILLS = ["listening", "reading", "writing", "speaking"] as const;

export const TEST_TEMPLATES: Partial<Record<ExamId, TestTemplate>> = {
  ielts_overall: {
    exam: "ielts_overall",
    label: "IELTS overall",
    language: "en",
    source: "https://ielts.org/organisations/ielts-for-organisations/compare-ielts/ielts-and-the-cefr",
    scoring: "overall",
    field: "overall",
    fieldLabel: "Overall band",
    scale: { min: 0, max: 9, step: 0.5 },
    ranges: [
      { min: 8.5, max: 9, levels: ["C2"] },
      { min: 8, max: 8, levels: ["C1", "C2"] },
      { min: 7, max: 7.5, levels: ["C1"] },
      { min: 6.5, max: 6.5, levels: ["B2", "C1"] },
    ],
  },
  celpip_general: {
    exam: "celpip_general",
    label: "CELPIP General",
    language: "en",
    source: "https://www.celpip.ca/test-format-scoring/",
    scoring: "skills",
    scale: { min: 0, max: 12, step: 1 },
    ranges: [
      { min: 12, max: 12, levels: ["C2"] },
      { min: 10, max: 11, levels: ["C1"] },
      { min: 7, max: 9, levels: ["B2"] },
      { min: 5, max: 6, levels: ["B1"] },
      { min: 3, max: 4, levels: ["A2"] },
      { min: 2, max: 2, levels: ["A1"] },
    ],
  },
  toefl_ibt_0_120: {
    exam: "toefl_ibt_0_120",
    label: "TOEFL iBT 0–120",
    language: "en",
    source: "https://www.eu.ets.org/toefl/institutions/ibt/compare-scores.html",
    scoring: "overall",
    field: "total",
    fieldLabel: "Total",
    scale: { min: 0, max: 120, step: 1 },
    ranges: [
      { min: 114, max: 120, levels: ["C2"] },
      { min: 95, max: 113, levels: ["C1"] },
      { min: 72, max: 94, levels: ["B2"] },
      { min: 42, max: 71, levels: ["B1"] },
    ],
  },
  toefl_ibt_1_6: {
    exam: "toefl_ibt_1_6",
    label: "TOEFL iBT 1–6",
    language: "en",
    source: "ETS band scale, January 2026",
    scoring: "overall",
    field: "band",
    fieldLabel: "Band",
    scale: { min: 1, max: 6, step: 0.5 },
    ranges: [
      { min: 6, max: 6, levels: ["C2"] },
      { min: 5, max: 5.5, levels: ["C1"] },
      { min: 4, max: 4.5, levels: ["B2"] },
      { min: 3, max: 3.5, levels: ["B1"] },
      { min: 2, max: 2.5, levels: ["A2"] },
      { min: 1, max: 1.5, levels: ["A1"] },
    ],
  },
};

// What the certificate upload form needs to offer an exam: its label and one
// input per score, with the scale the score must sit on (GET /exams).
export interface ExamDescription {
  id: ExamId;
  label: string;
  language: LanguageTag;
  source: string;
  scores: {
    name: string;
    label: string;
    min: number;
    max: number;
    step: number;
    not_assessed: boolean;
  }[];
}

export function examsFor(language?: LanguageTag): ExamDescription[] {
  return Object.values(TEST_TEMPLATES)
    .filter((template) => !language || template.language === language)
    .map((template) => ({
      id: template.exam,
      label: template.label,
      language: template.language,
      source: template.source,
      scores:
        template.scoring === "overall"
          ? [{ name: template.field, label: template.fieldLabel, ...template.scale, not_assessed: false }]
          : SKILLS.map((skill) => ({
              name: skill,
              label: skill.charAt(0).toUpperCase() + skill.slice(1),
              ...template.scale,
              not_assessed: true,
            })),
    }));
}

export function translate(exam: ExamId, scores: unknown): ModuleResult {
  // TEF and TCF Canada are not templates yet; their mapping is unchanged.
  if ((exam === "tef_canada" || exam === "tcf_canada") && hasFrenchScores(scores)) {
    return translateFrench(exam, scores);
  }
  const template = TEST_TEMPLATES[exam];
  if (!template || !isRecord(scores)) {
    return { outcome: "unmapped", source: "unknown" };
  }
  if (template.scoring === "overall") {
    const score = scores[template.field];
    if (typeof score !== "number") {
      return { outcome: "unmapped", source: "unknown" };
    }
    return mapScore(template, score);
  }
  if (!SKILLS.every((skill) => isSkillScore(scores[skill]))) {
    return { outcome: "unmapped", source: "unknown" };
  }
  const skill = (value: unknown): SkillModuleResult => {
    const result = value === "NA" ? null : mapScore(template, value as number);
    return result?.outcome === "proposed" ? result : { outcome: "unmapped", source: template.source };
  };
  return {
    listening: skill(scores.listening),
    reading: skill(scores.reading),
    writing: skill(scores.writing),
    speaking: skill(scores.speaking),
  };
}

// Checks scores against the exam's template and keeps only the fields the
// template names. Returns null when any score is missing or off the scale.
export function normalizeScores(exam: ExamId, parsed: unknown): CertificateScores | null {
  if (!isRecord(parsed)) {
    return null;
  }
  // Known bug kept until TEF and TCF become templates: exams without a
  // template are checked as TOEFL iBT 0–120.
  const template = TEST_TEMPLATES[exam] ?? TEST_TEMPLATES.toefl_ibt_0_120!;
  if (template.scoring === "overall") {
    const score = onScale(parsed[template.field], template.scale);
    return score === null ? null : ({ [template.field]: score } as CertificateScores);
  }
  const skills: Record<string, number | "NA"> = {};
  for (const skill of SKILLS) {
    const value = parsed[skill];
    const score =
      typeof value === "string" && value.trim().toUpperCase() === "NA"
        ? "NA"
        : onScale(value, template.scale);
    if (score === null) {
      return null;
    }
    skills[skill] = score;
  }
  return skills as CertificateScores;
}

function mapScore(template: TestTemplate, value: number): Exclude<ModuleResult, { listening: unknown }> {
  const score = onScale(value, template.scale);
  const range =
    score === null ? undefined : template.ranges.find((item) => score >= item.min && score <= item.max);
  if (!range) {
    return { outcome: "unmapped", source: template.source };
  }
  return range.levels.length === 1
    ? { outcome: "proposed", cefr: range.levels[0], source: template.source }
    : { outcome: "borderline", choices: [...range.levels], source: template.source };
}

// The score snapped to the scale's step, or null when it is not a number on
// the scale (for example IELTS 7.25, or a TOEFL total of 121).
function onScale(value: unknown, scale: ScoreScale): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  const steps = Math.round(value / scale.step);
  if (Math.abs(value / scale.step - steps) > 1e-8) {
    return null;
  }
  const score = steps * scale.step;
  return score >= scale.min && score <= scale.max ? score : null;
}

function translateFrench(exam: "tef_canada" | "tcf_canada", scores: FrenchCertificateScores): ModuleResult {
  const validRange =
    exam === "tef_canada"
      ? SKILLS.every((skill) => {
          const score = scores[skill].score;
          return Number.isInteger(score) && score >= 0 && score <= 699;
        })
      : (["listening", "reading"] as const).every((skill) => {
          const score = scores[skill].score;
          return Number.isInteger(score) && score >= 100 && score <= 699;
        }) &&
        (["writing", "speaking"] as const).every((skill) => {
          const score = scores[skill].score;
          return Number.isInteger(score) && score >= 0 && score <= 20;
        });

  if (!validRange) {
    return { outcome: "unmapped", source: "Invalid French exam score range" };
  }

  const source =
    exam === "tef_canada"
      ? "https://www.lefrancaisdesaffaires.fr/en/candidate/test-evaluation-francais/tef-canada/results/"
      : "France Éducation international — TCF Canada";

  const skillResult = (skill: FrenchSkillScore): SkillModuleResult =>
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSkillScore(value: unknown): value is number | "NA" {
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
