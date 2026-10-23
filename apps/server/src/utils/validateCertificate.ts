import {
  EXAM_IDS,
  cefrModule,
  type CertificateScores,
  type ExamId,
  type ModuleResult,
} from "./cefrModule";

const examIds: readonly string[] = EXAM_IDS;

export type CertificateValidation =
  | { ok: true; exam: ExamId; scores: CertificateScores; moduleResult: ModuleResult }
  | { ok: false; message: string };

const OUTSIDE_SCALE = "Score is outside the exam scale.";

export function validateCertificate(
  examField: string | undefined,
  scoresField: string | undefined,
): CertificateValidation {
  const exam = (examField ?? "").trim();
  if (!examIds.includes(exam)) {
    return { ok: false, message: "Unknown exam." };
  }
  if (scoresField === undefined) {
    return { ok: false, message: OUTSIDE_SCALE };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(scoresField);
  } catch {
    return { ok: false, message: OUTSIDE_SCALE };
  }
  const scores = normalizeScores(exam as ExamId, parsed);
  if (!scores) {
    return { ok: false, message: OUTSIDE_SCALE };
  }
  return {
    ok: true,
    exam: exam as ExamId,
    scores,
    moduleResult: cefrModule.translate(exam as ExamId, scores),
  };
}

function normalizeScores(exam: ExamId, parsed: unknown): CertificateScores | null {
  if (!isRecord(parsed)) {
    return null;
  }
  if (exam === "ielts_overall") {
    const overall = halfBand(parsed.overall, 0, 9);
    return overall === null ? null : { overall };
  }
  if (exam === "celpip_general") {
    const listening = celpipLevel(parsed.listening);
    const reading = celpipLevel(parsed.reading);
    const writing = celpipLevel(parsed.writing);
    const speaking = celpipLevel(parsed.speaking);
    if (listening === null || reading === null || writing === null || speaking === null) {
      return null;
    }
    return { listening, reading, writing, speaking };
  }
  if (exam === "toefl_ibt_1_6") {
    const band = halfBand(parsed.band, 1, 6);
    return band === null ? null : { band };
  }
  const total = integerIn(parsed.total, 0, 120);
  return total === null ? null : { total };
}

function halfBand(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  const steps = Math.round(value * 2);
  if (Math.abs(value * 2 - steps) > 1e-8) {
    return null;
  }
  const band = steps / 2;
  if (band < min || band > max) {
    return null;
  }
  return band;
}

function integerIn(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    return null;
  }
  return value;
}

function celpipLevel(value: unknown): number | "NA" | null {
  if (typeof value === "string" && value.trim().toUpperCase() === "NA") {
    return "NA";
  }
  return integerIn(value, 0, 12);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
