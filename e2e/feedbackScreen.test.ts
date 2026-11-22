import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { feedbackForEndedCall, type EndedCall } from "../apps/client/lib/feedbackScreen";
import { createApp } from "../apps/server/src/app";
import { createMemoryCallSessionRepository } from "../apps/server/src/repositories/callSession.repository";
import { createMemoryRepository } from "../apps/server/src/repositories/memory";
import { createCallSessionService } from "../apps/server/src/services/callSession.service";
import { COOKIE_NAME, signSession } from "../apps/server/src/utils/sessionCookie";

const SECRET = "feedback-screen-test-secret";
const START = Date.parse("2026-10-23T14:00:00.000Z");

async function fixture(t: TestContext) {
  const accounts = createMemoryRepository();
  const callSessions = createMemoryCallSessionRepository();
  const calls = createCallSessionService(callSessions, accounts);
  const app = createApp({
    repository: accounts,
    callSessions,
    sessionSecret: SECRET,
    verifyIdToken: async () => {
      throw new Error("Google sign-in is not used in feedback screen tests.");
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
      introduction: `Private introduction of ${name}`,
      proficient: [{ language: "es", claimed_cefr: "B2" }],
      targets: ["fr"],
    });
    return { id: row.id, cookie: signSession(row.id, null, SECRET) };
  }

  async function start(a: string, b: string) {
    return calls.start({
      kind: "queue",
      participants: [
        { userId: a, queuedAt: new Date(START - 40_000).toISOString() },
        { userId: b, queuedAt: new Date(START - 10_000).toISOString() },
      ],
    }, new Date(START));
  }

  function feedback(cookie: string | undefined, sessionId: string) {
    return fetch(`${baseUrl}/sessions/${sessionId}`, {
      headers: cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {},
    });
  }

  return { calls, user, start, feedback };
}

test("ending a call opens the feedback screen for the other participant", async (t) => {
  const { calls, user, start, feedback } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const outsider = await user("Cara");
  const session = await calls.end(await start(ada.id, ben.id).then((row) => row.id), new Date(START + 754_000));
  const before = await calls.find(session.id);

  const response = await feedback(ada.cookie, session.id);
  const body = await response.json() as { call: EndedCall };
  const again = await feedback(ada.cookie, session.id);

  assert.equal(response.status, 200);
  assert.deepEqual(body.call, {
    id: session.id,
    kind: "queue",
    started_at: "2026-10-23T14:00:00.000Z",
    ended_at: "2026-10-23T14:12:34.000Z",
    duration_seconds: 754,
    connected: false,
    path: null,
    partner: { id: ben.id, display_name: "Ben", native_language: "en", proficient: ["es"], targets: ["fr"] },
  });
  assert.equal(JSON.stringify(await again.json()), JSON.stringify(body));
  assert.deepEqual(await calls.find(session.id), before);
  assert.equal(feedbackForEndedCall(body.call), true);
  assert.equal((await feedback(ben.cookie, session.id)).status, 200);
  const hidden = await (await feedback(outsider.cookie, session.id)).text();
  assert.equal(JSON.parse(hidden).error_code, "NOT_FOUND");
  assert.equal(hidden.includes("Ben"), false);
  assert.equal(hidden.includes("Private introduction"), false);
});

test("opening the feedback screen with no ended call does not", async (t) => {
  const { user, start, feedback } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const open = await start(ada.id, ben.id);
  const response = await feedback(ada.cookie, open.id);
  const missing = await feedback(ada.cookie, "not-a-call");
  const signedOut = await feedback(undefined, open.id);
  const unfinished: EndedCall = {
    id: open.id,
    kind: "queue",
    started_at: open.started_at,
    ended_at: null,
    duration_seconds: 0,
    connected: false,
    path: null,
    partner: { display_name: "Ben", native_language: "en", proficient: ["es"], targets: ["fr"] },
  };

  assert.equal(response.status, 404);
  assert.equal((await response.json()).error_code, "NOT_FOUND");
  assert.equal(missing.status, 404);
  assert.equal(signedOut.status, 401);
  assert.equal(feedbackForEndedCall(null), false);
  assert.equal(feedbackForEndedCall(unfinished), false);
});
