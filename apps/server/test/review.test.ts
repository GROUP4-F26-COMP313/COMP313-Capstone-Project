import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { createApp } from "../src/app";
import { createMemoryCallSessionRepository } from "../src/repositories/callSession.repository";
import { createMemoryRepository } from "../src/repositories/memory";
import { createMemoryReviewRepository } from "../src/repositories/review.repository";
import { createCallSessionService } from "../src/services/callSession.service";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

const SECRET = "review-test-secret";
const START = Date.parse("2026-10-23T15:00:00.000Z");

async function fixture(t: TestContext) {
  const accounts = createMemoryRepository();
  const callSessions = createMemoryCallSessionRepository();
  const calls = createCallSessionService(callSessions, accounts);
  const reviews = createMemoryReviewRepository(accounts);
  const app = createApp({
    repository: accounts,
    callSessions,
    reviews,
    sessionSecret: SECRET,
    verifyIdToken: async () => {
      throw new Error("Google sign-in is not used in review tests.");
    },
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));

  async function user(name: string) {
    const row = accounts.seedUser({
      email: `${name.toLowerCase()}@example.com`,
      username: name,
      role: "learner",
    });
    await accounts.saveProfile(row.id, {
      native_language: "en",
      introduction: "",
      proficient: [],
      targets: ["fr"],
    });
    return { id: row.id, cookie: signSession(row.id, null, SECRET) };
  }

  async function endedCall(a: string, b: string, seconds = 60) {
    const session = await calls.start({
      kind: "queue",
      participants: [
        { userId: a, queuedAt: new Date(START - 40_000).toISOString() },
        { userId: b, queuedAt: new Date(START - 10_000).toISOString() },
      ],
    }, new Date(START));
    return calls.end(session.id, new Date(START + seconds * 1000));
  }

  function submit(cookie: string | undefined, sessionId: string, body: unknown) {
    return fetch(`${baseUrl}/calls/${sessionId}/reviews`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  return { accounts, reviews, user, endedCall, submit };
}

test("the first submit is saved and changes the weight, and the second submit is rejected", async (t) => {
  const { accounts, reviews, user, endedCall, submit } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const session = await endedCall(ada.id, ben.id);
  const review = { subject_id: ben.id, rating: 5, tags: ["mvp"] };

  const first = await submit(ada.cookie, session.id, review);
  const saved = await first.json() as {
    id: string;
    session_id: string;
    reviewer_id: string;
    subject_id: string;
    rating: number;
    tags: string[];
  };
  const stored = await reviews.find(session.id, ada.id, ben.id);
  const partner = await accounts.getByUserId(ben.id);
  const reviewer = await accounts.getByUserId(ada.id);

  assert.equal(first.status, 201);
  assert.equal(saved.session_id, session.id);
  assert.equal(saved.reviewer_id, ada.id);
  assert.equal(saved.subject_id, ben.id);
  assert.equal(saved.rating, 5);
  assert.deepEqual(saved.tags, ["mvp"]);
  assert.equal(JSON.stringify(saved).includes("weight"), false);
  assert.equal(JSON.stringify(saved).includes("misconduct"), false);
  assert.equal(JSON.stringify(saved).includes("video"), false);
  assert.ok(stored);
  assert.equal(stored.good_session_bonus, true);
  assert.equal(partner?.profile.weight, 94);
  assert.equal(partner?.profile.consecutive_misconduct_reports, 0);
  assert.equal(reviewer?.profile.weight, 75);

  const second = await submit(ada.cookie, session.id, review);
  assert.equal(second.status, 409);
  assert.equal((await second.json()).error_code, "CONFLICT");
  assert.equal((await accounts.getByUserId(ben.id))?.profile.weight, 94);
  assert.equal((await reviews.find(session.id, ada.id, ben.id))?.id, saved.id);
});

test("a review rejects another person, a bad rating, or a bad tag, and clamps weight", async (t) => {
  const { accounts, reviews, user, endedCall, submit } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const cara = await user("Cara");
  const session = await endedCall(ada.id, ben.id, 3);
  const body = { subject_id: ben.id, rating: 0, tags: ["no-show"], reason: "Left the call" };

  assert.equal((await submit(ada.cookie, session.id, { ...body, rating: 0.2 })).status, 422);
  assert.equal((await submit(ada.cookie, session.id, { ...body, tags: ["mvp", "mvp"] })).status, 422);
  assert.equal((await submit(ada.cookie, session.id, { ...body, tags: ["not-a-tag"] })).status, 422);
  assert.equal((await submit(ada.cookie, session.id, { ...body, note: "hello" })).status, 422);
  assert.equal((await submit(ada.cookie, session.id, { ...body, reason: "   " })).status, 422);
  assert.equal((await submit(ada.cookie, session.id, { subject_id: ben.id, rating: 5, tags: [], reason: "No-show" })).status, 422);
  assert.equal((await submit(ada.cookie, session.id, { ...body, subject_id: cara.id })).status, 403);
  assert.equal((await submit(ada.cookie, session.id, { ...body, subject_id: ada.id })).status, 403);
  assert.equal(await reviews.find(session.id, ada.id, ben.id), null);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.weight, 75);

  await accounts.applyWeightDelta(ben.id, -75);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.weight, 0);
  const low = await submit(ada.cookie, session.id, body);
  assert.equal(low.status, 201);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.weight, 0);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.consecutive_misconduct_reports, 0);
  assert.equal((await reviews.find(session.id, ada.id, ben.id))?.good_session_bonus, false);

  const highSession = await endedCall(ada.id, cara.id, 60);
  await accounts.applyWeightDelta(cara.id, 30);
  assert.equal((await accounts.getByUserId(cara.id))?.profile.weight, 100);
  const high = await submit(ada.cookie, highSession.id, { subject_id: cara.id, rating: 5, tags: ["good-partner"] });
  assert.equal(high.status, 201);
  assert.equal((await accounts.getByUserId(cara.id))?.profile.weight, 100);
  assert.equal((await accounts.getByUserId(cara.id))?.profile.consecutive_misconduct_reports, 0);
});

test("a rating under 3 requires a reason, and an exact known reason selects that tag", async (t) => {
  const { accounts, reviews, user, endedCall, submit } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const cara = await user("Cara");
  const exactSession = await endedCall(ada.id, ben.id);
  const exact = await submit(ada.cookie, exactSession.id, { subject_id: ben.id, rating: 2, tags: [], reason: "  No-show  " });
  const exactBody = await exact.json() as { tags: string[]; reason: string };
  assert.equal(exact.status, 201);
  assert.deepEqual(exactBody.tags, ["no-show"]);
  assert.equal(exactBody.reason, "No-show");
  assert.equal((await reviews.find(exactSession.id, ada.id, ben.id))?.reason, "No-show");
  // 75 initial - 2 for the rating - 10 for the mapped no-show tag.
  assert.equal((await accounts.getByUserId(ben.id))?.profile.weight, 63);

  const customSession = await endedCall(ada.id, cara.id);
  const custom = await submit(ada.cookie, customSession.id, { subject_id: cara.id, rating: 2, tags: [], reason: "They left early" });
  const customBody = await custom.json() as { tags: string[]; reason: string };
  assert.equal(custom.status, 201);
  assert.deepEqual(customBody.tags, []);
  assert.equal(customBody.reason, "They left early");
  // A custom reason adds no negative tag: 75 - 2 + 4 completion bonus.
  assert.equal((await accounts.getByUserId(cara.id))?.profile.weight, 77);

  const neutral = await endedCall(ben.id, cara.id);
  const held = await submit(ben.cookie, neutral.id, { subject_id: cara.id, rating: 3, tags: [] });
  assert.equal(held.status, 201);
  assert.equal((await held.json() as { reason: string | null }).reason, null);
});
