import {
  EXAM_IDS,
  cefrModule,
  normalizeScores,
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
