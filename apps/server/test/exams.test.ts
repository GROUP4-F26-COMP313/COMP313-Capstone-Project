import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { createApp } from "../src/app";
import { createMemoryRepository } from "../src/repositories/memory";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

const SECRET = "exams-test-secret";

async function fixture(t: TestContext) {
  const accounts = createMemoryRepository();
  const app = createApp({
    repository: accounts,
    sessionSecret: SECRET,
    verifyIdToken: async () => {
      throw new Error("Google sign-in is not used in exam list tests.");
    },
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );
  const learner = accounts.seedUser({ email: "ada@example.com", username: "Ada", role: "learner" });
  const cookie = signSession(learner.id, null, SECRET);

  return (query = "", signedIn = true) =>
    fetch(`${baseUrl}/exams${query}`, {
      headers: signedIn ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {},
    });
}

test("signed-out callers get 401", async (t) => {
  const exams = await fixture(t);
  assert.equal((await exams("?language=en", false)).status, 401);
});

test("English lists every English template with its score inputs", async (t) => {
  const exams = await fixture(t);
  const response = await exams("?language=en");
  assert.equal(response.status, 200);
  const body = (await response.json()) as { exams: { id: string; scores: unknown[] }[] };

  assert.deepEqual(
    body.exams.map((exam) => exam.id),
    ["ielts_overall", "celpip_general", "toefl_ibt_0_120", "toefl_ibt_1_6"],
  );
  assert.deepEqual(body.exams[0], {
    id: "ielts_overall",
    label: "IELTS overall",
    language: "en",
    source: "https://ielts.org/organisations/ielts-for-organisations/compare-ielts/ielts-and-the-cefr",
    scores: [{ name: "overall", label: "Overall band", min: 0, max: 9, step: 0.5, not_assessed: false }],
  });
  assert.deepEqual(body.exams[1].scores, [
    { name: "listening", label: "Listening", min: 0, max: 12, step: 1, not_assessed: true },
    { name: "reading", label: "Reading", min: 0, max: 12, step: 1, not_assessed: true },
    { name: "writing", label: "Writing", min: 0, max: 12, step: 1, not_assessed: true },
    { name: "speaking", label: "Speaking", min: 0, max: 12, step: 1, not_assessed: true },
  ]);
});

test("a language without templates gets an empty list", async (t) => {
  const exams = await fixture(t);
  for (const language of ["es", "fr"]) {
    const response = await exams(`?language=${language}`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { exams: [] });
  }
});

test("without a language every template is listed", async (t) => {
  const exams = await fixture(t);
  const body = (await (await exams()).json()) as { exams: unknown[] };
  assert.equal(body.exams.length, 4);
});

test("an unknown language returns 422", async (t) => {
  const exams = await fixture(t);
  for (const query of ["?language=xx", "?language=EN", "?language=en&language=fr"]) {
    const response = await exams(query);
    assert.equal(response.status, 422, query);
    assert.equal(((await response.json()) as { error_code: string }).error_code, "VALIDATION_ERROR");
  }
});
