import assert from "node:assert/strict";
import test from "./playwrightCase";
import { translate } from "../apps/server/src/utils/cefrModule";

// Locks in what the CEFR module proposes for every exam and score boundary.
// Sources are written out so a wrong chart link in a template fails here.

const IELTS_SOURCE =
  "https://ielts.org/organisations/ielts-for-organisations/compare-ielts/ielts-and-the-cefr";
const CELPIP_SOURCE = "https://www.celpip.ca/test-format-scoring/";
const TOEFL_TOTAL_SOURCE = "https://www.eu.ets.org/toefl/institutions/ibt/compare-scores.html";
const TOEFL_BAND_SOURCE = "ETS band scale, January 2026";

const proposed = (cefr: string, source: string) => ({ outcome: "proposed", cefr, source });
const borderline = (choices: string[], source: string) => ({ outcome: "borderline", choices, source });
const unmapped = (source: string) => ({ outcome: "unmapped", source });

test("IELTS overall bands map to CEFR, with 8 and 6.5 borderline", () => {
  const cases: [number, unknown][] = [
    [9, proposed("C2", IELTS_SOURCE)],
    [8.5, proposed("C2", IELTS_SOURCE)],
    [8, borderline(["C1", "C2"], IELTS_SOURCE)],
    [7.5, proposed("C1", IELTS_SOURCE)],
    [7, proposed("C1", IELTS_SOURCE)],
    [6.5, borderline(["B2", "C1"], IELTS_SOURCE)],
    [6, unmapped(IELTS_SOURCE)],
    [4.5, unmapped(IELTS_SOURCE)],
    [0, unmapped(IELTS_SOURCE)],
  ];
  for (const [overall, expected] of cases) {
    assert.deepEqual(translate("ielts_overall", { overall }), expected, `IELTS ${overall}`);
  }
});

test("CELPIP returns one result per skill and never a single level", () => {
  const cases: [number | "NA", unknown][] = [
    [12, proposed("C2", CELPIP_SOURCE)],
    [11, proposed("C1", CELPIP_SOURCE)],
    [10, proposed("C1", CELPIP_SOURCE)],
    [9, proposed("B2", CELPIP_SOURCE)],
    [7, proposed("B2", CELPIP_SOURCE)],
    [6, proposed("B1", CELPIP_SOURCE)],
    [5, proposed("B1", CELPIP_SOURCE)],
    [4, proposed("A2", CELPIP_SOURCE)],
    [3, proposed("A2", CELPIP_SOURCE)],
    [2, proposed("A1", CELPIP_SOURCE)],
    [1, unmapped(CELPIP_SOURCE)],
    [0, unmapped(CELPIP_SOURCE)],
    ["NA", unmapped(CELPIP_SOURCE)],
  ];
  for (const [level, expected] of cases) {
    const result = translate("celpip_general", {
      listening: level,
      reading: level,
      writing: level,
      speaking: level,
    });
    assert.deepEqual(
      result,
      { listening: expected, reading: expected, writing: expected, speaking: expected },
      `CELPIP ${level}`,
    );
  }
  assert.deepEqual(
    translate("celpip_general", { listening: 10, reading: 8, writing: 5, speaking: "NA" }),
    {
      listening: proposed("C1", CELPIP_SOURCE),
      reading: proposed("B2", CELPIP_SOURCE),
      writing: proposed("B1", CELPIP_SOURCE),
      speaking: unmapped(CELPIP_SOURCE),
    },
  );
});

test("TOEFL iBT 1–6 bands map half-band by half-band", () => {
  const cases: [number, unknown][] = [
    [6, proposed("C2", TOEFL_BAND_SOURCE)],
    [5.5, proposed("C1", TOEFL_BAND_SOURCE)],
    [5, proposed("C1", TOEFL_BAND_SOURCE)],
    [4.5, proposed("B2", TOEFL_BAND_SOURCE)],
    [4, proposed("B2", TOEFL_BAND_SOURCE)],
    [3.5, proposed("B1", TOEFL_BAND_SOURCE)],
    [3, proposed("B1", TOEFL_BAND_SOURCE)],
    [2.5, proposed("A2", TOEFL_BAND_SOURCE)],
    [2, proposed("A2", TOEFL_BAND_SOURCE)],
    [1.5, proposed("A1", TOEFL_BAND_SOURCE)],
    [1, proposed("A1", TOEFL_BAND_SOURCE)],
    [0.5, unmapped(TOEFL_BAND_SOURCE)],
  ];
  for (const [band, expected] of cases) {
    assert.deepEqual(translate("toefl_ibt_1_6", { band }), expected, `TOEFL band ${band}`);
  }
});

test("TOEFL iBT 0–120 totals map at 114, 95, 72, and 42", () => {
  const cases: [number, unknown][] = [
    [120, proposed("C2", TOEFL_TOTAL_SOURCE)],
    [114, proposed("C2", TOEFL_TOTAL_SOURCE)],
    [113, proposed("C1", TOEFL_TOTAL_SOURCE)],
    [95, proposed("C1", TOEFL_TOTAL_SOURCE)],
    [94, proposed("B2", TOEFL_TOTAL_SOURCE)],
    [72, proposed("B2", TOEFL_TOTAL_SOURCE)],
    [71, proposed("B1", TOEFL_TOTAL_SOURCE)],
    [42, proposed("B1", TOEFL_TOTAL_SOURCE)],
    [41, unmapped(TOEFL_TOTAL_SOURCE)],
    [0, unmapped(TOEFL_TOTAL_SOURCE)],
  ];
  for (const [total, expected] of cases) {
    assert.deepEqual(translate("toefl_ibt_0_120", { total }), expected, `TOEFL total ${total}`);
  }
});

test("TEF and TCF Canada echo the per-skill CEFR sent with each score", () => {
  const tefSource =
    "https://www.lefrancaisdesaffaires.fr/en/candidate/test-evaluation-francais/tef-canada/results/";
  const tcfSource = "France Éducation international — TCF Canada";
  const skill = (score: number, cefr: string) => ({ score, cefr });

  assert.deepEqual(
    translate("tef_canada", {
      listening: skill(500, "B2"),
      reading: skill(450, "B2"),
      writing: skill(300, "B1"),
      speaking: skill(100, "below_A1"),
    }),
    {
      listening: proposed("B2", tefSource),
      reading: proposed("B2", tefSource),
      writing: proposed("B1", tefSource),
      speaking: unmapped(tefSource),
    },
  );
  assert.deepEqual(
    translate("tcf_canada", {
      listening: skill(500, "C1"),
      reading: skill(400, "B2"),
      writing: skill(12, "B2"),
      speaking: skill(10, "B1"),
    }),
    {
      listening: proposed("C1", tcfSource),
      reading: proposed("B2", tcfSource),
      writing: proposed("B2", tcfSource),
      speaking: proposed("B1", tcfSource),
    },
  );
  // TCF listening and reading start at 100; writing and speaking stop at 20.
  for (const [exam, scores] of [
    ["tef_canada", { listening: skill(700, "C2"), reading: skill(400, "B2"), writing: skill(300, "B1"), speaking: skill(300, "B1") }],
    ["tcf_canada", { listening: skill(99, "A1"), reading: skill(400, "B2"), writing: skill(12, "B2"), speaking: skill(10, "B1") }],
    ["tcf_canada", { listening: skill(400, "B2"), reading: skill(400, "B2"), writing: skill(21, "C2"), speaking: skill(10, "B1") }],
  ] as const) {
    assert.deepEqual(translate(exam, scores), unmapped("Invalid French exam score range"), `${exam} out of range`);
  }
});

test("scores in the wrong shape for the exam are unmapped", () => {
  assert.deepEqual(translate("ielts_overall", { band: 7 }), unmapped("unknown"));
  assert.deepEqual(translate("toefl_ibt_0_120", { overall: 7 }), unmapped("unknown"));
  assert.deepEqual(translate("celpip_general", { listening: 10 }), unmapped("unknown"));
  assert.deepEqual(translate("tef_canada", { total: 50 }), unmapped("unknown"));
});
