import assert from "node:assert/strict";
import { createServer } from "node:http";
import test, { type TestContext } from "./playwrightCase";
import { serve } from "./helpers/http";
import { createApp } from "../apps/server/src/app";

type EndedCall = {
  id: string;
  kind: string;
  started_at: string;
  ended_at: string | null;
  duration_seconds: number;
  connected: boolean;
  path: string | null;
  partner: {
    id?: string;
    display_name: string;
    native_language: string | null;
    proficient: string[];
    targets: string[];
  };
};

function feedbackForEndedCall(call: EndedCall | null): call is EndedCall {
  return Boolean(call?.id && call.ended_at && call.partner.display_name);
}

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
  const baseUrl = await serve(t, createServer(app));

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

  function feedback(cookie: string | undefined, sessionId?: string) {
    const path = sessionId === undefined ? "/sessions" : `/sessions/${sessionId}`;
    return fetch(`${baseUrl}${path}`, {
      headers: cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {},
    });
  }

  return { calls, user, start, feedback };
}

test("ending a call opens the feedback screen for the other participant", async ({ t }) => {
  const { calls, user, start, feedback } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const outsider = await user("Cara");
  const session = await calls.end(await start(ada.id, ben.id).then((row) => row.id), new Date(START + 754_000));
  const before = await calls.find(session.id);

  const response = await feedback(ada.cookie);
  assert.equal(response.status, 200);
  const body = await response.json() as { sessions: Array<Omit<EndedCall, "partner"> & { partners: EndedCall["partner"][] }> };
  const again = await feedback(ada.cookie);

  assert.deepEqual(body.sessions, [{
    id: session.id,
    kind: "queue",
    started_at: "2026-10-23T14:00:00.000Z",
    ended_at: "2026-10-23T14:12:34.000Z",
    duration_seconds: 754,
    connected: false,
    path: null,
    partners: [{ display_name: "Ben", native_language: "en", proficient: ["es"], targets: ["fr"] }],
  }]);
  const call = body.sessions[0];
  assert.equal(feedbackForEndedCall({ ...call, partner: call.partners[0] }), true);
  assert.equal(JSON.stringify(await again.json()), JSON.stringify(body));
  assert.deepEqual(await calls.find(session.id), before);
  assert.equal((await feedback(ben.cookie)).status, 200);
  const hidden = await (await feedback(outsider.cookie)).text();
  assert.deepEqual(JSON.parse(hidden), { sessions: [] });
  assert.equal(hidden.includes("Ben"), false);
  assert.equal(hidden.includes("Private introduction"), false);
});

test("opening the feedback screen with no ended call does not", async ({ t }) => {
  const { user, start, feedback } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const open = await start(ada.id, ben.id);
  const response = await feedback(ada.cookie);
  const missing = await feedback(ada.cookie, "not-a-call");
  const signedOut = await feedback(undefined);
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

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { sessions: [] });
  assert.equal(missing.status, 404);
  assert.equal((await missing.text()).includes("Private introduction"), false);
  assert.equal(signedOut.status, 401);
  assert.equal(feedbackForEndedCall(null), false);
  assert.equal(feedbackForEndedCall(unfinished), false);
});
