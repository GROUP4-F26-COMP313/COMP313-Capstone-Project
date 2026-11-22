import assert from "node:assert/strict";
import test from "./playwrightCase";
import { translate } from "../apps/server/src/utils/cefrModule";
import { validateCertificate } from "../apps/server/src/utils/validateCertificate";

// Locks in which certificate inputs are accepted today, how they are cleaned,
// and what is rejected, so the registry refactor can be checked against it.

const OUTSIDE_SCALE = { ok: false, message: "Score is outside the exam scale." };

function accepted(exam: string, scores: unknown) {
  const result = validateCertificate(exam, JSON.stringify(scores));
  assert.equal(result.ok, true, `${exam} ${JSON.stringify(scores)} should be accepted`);
  return result as Extract<typeof result, { ok: true }>;
}

function rejected(exam: string, scores: unknown) {
  assert.deepEqual(
    validateCertificate(exam, JSON.stringify(scores)),
    OUTSIDE_SCALE,
    `${exam} ${JSON.stringify(scores)} should be rejected`,
  );
}

test("an unknown or missing exam is rejected", () => {
  for (const exam of ["", "ielts", "IELTS_OVERALL", "dele_b2", undefined]) {
    assert.deepEqual(validateCertificate(exam, '{"overall":7}'), { ok: false, message: "Unknown exam." });
  }
  assert.equal(validateCertificate("  ielts_overall  ", '{"overall":7}').ok, true);
});

test("missing, unreadable, or non-object scores are rejected", () => {
  for (const scores of [undefined, "", "not json", "[7]", "7", "null"]) {
    assert.deepEqual(validateCertificate("ielts_overall", scores), OUTSIDE_SCALE, `scores ${scores}`);
  }
});

test("IELTS accepts 0–9 in half bands only", () => {
  for (const overall of [0, 4.5, 7, 7.5, 9]) {
    assert.deepEqual(accepted("ielts_overall", { overall }).scores, { overall });
  }
  for (const overall of [-0.5, 9.5, 7.25, "7", null]) {
    rejected("ielts_overall", { overall });
  }
  rejected("ielts_overall", {});
});

test("CELPIP accepts each skill 0–12 or NA", () => {
  assert.deepEqual(
    accepted("celpip_general", { listening: 12, reading: 0, writing: "na", speaking: " NA " }).scores,
    { listening: 12, reading: 0, writing: "NA", speaking: "NA" },
  );
  for (const bad of [13, -1, 10.5, "ten", null]) {
    rejected("celpip_general", { listening: bad, reading: 8, writing: 8, speaking: 8 });
  }
  rejected("celpip_general", { listening: 8, reading: 8, writing: 8 });
});

test("TOEFL iBT 1–6 accepts half bands from 1 to 6", () => {
  for (const band of [1, 3.5, 6]) {
    assert.deepEqual(accepted("toefl_ibt_1_6", { band }).scores, { band });
  }
  for (const band of [0.5, 6.5, 4.25]) {
    rejected("toefl_ibt_1_6", { band });
  }
});

test("TOEFL iBT 0–120 accepts whole totals from 0 to 120", () => {
  for (const total of [0, 95, 120]) {
    assert.deepEqual(accepted("toefl_ibt_0_120", { total }).scores, { total });
  }
  for (const total of [-1, 121, 100.5, "100"]) {
    rejected("toefl_ibt_0_120", { total });
  }
});

test("extra fields are dropped before saving", () => {
  assert.deepEqual(accepted("ielts_overall", { overall: 7, hack: 1 }).scores, { overall: 7 });
  assert.deepEqual(
    accepted("celpip_general", { listening: 9, reading: 9, writing: 9, speaking: 9, overall: 12 }).scores,
    { listening: 9, reading: 9, writing: 9, speaking: 9 },
  );
});

test("an accepted certificate carries the module's suggestion", () => {
  const cases: [string, unknown][] = [
    ["ielts_overall", { overall: 8 }],
    ["celpip_general", { listening: 10, reading: 8, writing: 5, speaking: "NA" }],
    ["toefl_ibt_1_6", { band: 4.5 }],
    ["toefl_ibt_0_120", { total: 94 }],
  ];
  for (const [exam, scores] of cases) {
    const result = accepted(exam, scores);
    assert.equal(result.exam, exam);
    assert.deepEqual(result.moduleResult, translate(result.exam, result.scores));
  }
});

// Known bugs, recorded as they behave today. Fixing them will change these tests.
test("known bug: TEF and TCF scores fall through to the TOEFL 0–120 check", () => {
  const skill = (score: number, cefr: string) => ({ score, cefr });
  const french = { listening: skill(500, "B2"), reading: skill(450, "B2"), writing: skill(300, "B1"), speaking: skill(300, "B1") };
  rejected("tef_canada", french);
  rejected("tcf_canada", french);

  const total = accepted("tef_canada", { total: 50 });
  assert.deepEqual(total.scores, { total: 50 });
  assert.deepEqual(total.moduleResult, { outcome: "unmapped", source: "unknown" });
});
