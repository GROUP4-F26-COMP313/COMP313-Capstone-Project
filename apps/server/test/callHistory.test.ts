import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { createApp } from "../src/app";
import { createMemoryCallSessionRepository } from "../src/repositories/callSession.repository";
import { createMemoryRepository } from "../src/repositories/memory";
import { createCallSessionService, HISTORY_LIMIT } from "../src/services/callSession.service";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

const SECRET = "call-history-test-secret";
const START = Date.parse("2026-10-23T14:00:00.000Z");

interface HistoryBody {
  sessions: {
    id: string;
    kind: string;
    started_at: string;
    ended_at: string;
    duration_seconds: number;
    connected: boolean;
    path: string | null;
    partners: {
      display_name: string;
      native_language: string | null;
      proficient: string[];
      targets: string[];
    }[];
  }[];
}

async function fixture(t: TestContext) {
  const accounts = createMemoryRepository();
  const callSessions = createMemoryCallSessionRepository();
  const calls = createCallSessionService(callSessions, accounts);
  const app = createApp({
    repository: accounts,
    callSessions,
    sessionSecret: SECRET,
    verifyIdToken: async () => {
      throw new Error("Google sign-in is not used in call history tests.");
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

  // A finished queue call between two users, starting `offsetMinutes` after START.
  async function call(
    a: string,
    b: string,
    { offsetMinutes = 0, seconds = 600, connected = true } = {},
  ) {
    const startedAt = new Date(START + offsetMinutes * 60_000);
    const session = await calls.start(
      {
        kind: "queue",
        participants: [
          { userId: a, queuedAt: new Date(startedAt.getTime() - 40_000).toISOString() },
          { userId: b, queuedAt: new Date(startedAt.getTime() - 10_000).toISOString() },
        ],
      },
      startedAt,
    );
    if (connected) {
      await calls.markConnected(session.id, "direct");
    }
    return calls.end(session.id, new Date(startedAt.getTime() + seconds * 1000));
  }

  async function history(cookie?: string) {
    return fetch(`${baseUrl}/sessions`, {
      headers: cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {},
    });
  }

  // The partner card a history entry opens. History shows display_name, which is the username.
  async function card(cookie: string, username: string) {
    return fetch(`${baseUrl}/partners/${encodeURIComponent(username)}/profile`, {
      headers: { Cookie: `${COOKIE_NAME}=${cookie}` },
    });
  }

  return { calls, user, call, history, card };
}

test("signed-out callers get 401", async (t) => {
  const { history } = await fixture(t);
  const response = await history();
  assert.equal(response.status, 401);
});

test("a user with no calls gets an empty list", async (t) => {
  const { user, history } = await fixture(t);
  const ada = await user("Ada");
  const response = await history(ada.cookie);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { sessions: [] });
});

test("a finished call shows the partner, start, duration, path, and connected flag", async (t) => {
  const { user, call, history } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const session = await call(ada.id, ben.id, { seconds: 754 });

  const body = (await (await history(ada.cookie)).json()) as HistoryBody;

  assert.deepEqual(body.sessions, [
    {
      id: session.id,
      kind: "queue",
      started_at: "2026-10-23T14:00:00.000Z",
      ended_at: "2026-10-23T14:12:34.000Z",
      duration_seconds: 754,
      connected: true,
      path: "direct",
      partners: [{ display_name: "Ben", native_language: "en", proficient: ["es"], targets: ["fr"] }],
    },
  ]);
});

test("both participants see the call, each with the other as partner", async (t) => {
  const { user, call, history } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  await call(ada.id, ben.id);

  const forAda = (await (await history(ada.cookie)).json()) as HistoryBody;
  const forBen = (await (await history(ben.cookie)).json()) as HistoryBody;

  assert.equal(forAda.sessions[0].partners[0].display_name, "Ben");
  assert.equal(forBen.sessions[0].partners[0].display_name, "Ada");
  assert.equal(forAda.sessions[0].id, forBen.sessions[0].id);
});

test("a user never sees calls they were not in", async (t) => {
  const { user, call, history } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const carl = await user("Carl");
  const dina = await user("Dina");
  const adaCall = await call(ada.id, ben.id);
  await call(carl.id, dina.id);

  const forAda = (await (await history(ada.cookie)).json()) as HistoryBody;
  assert.deepEqual(
    forAda.sessions.map((session) => session.id),
    [adaCall.id],
  );

  const forCarl = (await (await history(carl.cookie)).json()) as HistoryBody;
  assert.ok(forCarl.sessions.every((session) => session.id !== adaCall.id));
});

test("calls are listed newest first", async (t) => {
  const { user, call, history } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const carl = await user("Carl");
  const first = await call(ada.id, ben.id, { offsetMinutes: 0 });
  const second = await call(ada.id, carl.id, { offsetMinutes: 30 });

  const body = (await (await history(ada.cookie)).json()) as HistoryBody;
  assert.deepEqual(
    body.sessions.map((session) => session.id),
    [second.id, first.id],
  );
});

test("a call that never connected is listed with connected false and no path", async (t) => {
  const { user, call, history } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  await call(ada.id, ben.id, { seconds: 2, connected: false });

  const body = (await (await history(ada.cookie)).json()) as HistoryBody;
  assert.equal(body.sessions.length, 1);
  assert.equal(body.sessions[0].connected, false);
  assert.equal(body.sessions[0].path, null);
  assert.equal(body.sessions[0].duration_seconds, 2);
});

test("a call still in progress is not listed", async (t) => {
  const { calls, user, history } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  await calls.start({ kind: "queue", participants: [{ userId: ada.id }, { userId: ben.id }] });

  const body = (await (await history(ada.cookie)).json()) as HistoryBody;
  assert.deepEqual(body.sessions, []);
});

test("history holds no admin metadata or private partner fields", async (t) => {
  const { user, call, history } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  await call(ada.id, ben.id);

  const text = await (await history(ada.cookie)).text();
  const body = JSON.parse(text) as HistoryBody;

  assert.deepEqual(Object.keys(body.sessions[0]).sort(), [
    "connected",
    "duration_seconds",
    "ended_at",
    "id",
    "kind",
    "partners",
    "path",
    "started_at",
  ]);
  assert.deepEqual(Object.keys(body.sessions[0].partners[0]).sort(), [
    "display_name",
    "native_language",
    "proficient",
    "targets",
  ]);
  for (const hidden of [
    "ben@example.com",
    "Private introduction",
    "queued_at",
    "left_at",
    "early_dropoff",
    ben.id,
    "B2",
  ]) {
    assert.ok(!text.includes(hidden), `history must not include ${hidden}`);
  }
});

test("history is capped at the most recent calls", async (t) => {
  const { user, call, history } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  for (let index = 0; index <= HISTORY_LIMIT; index += 1) {
    await call(ada.id, ben.id, { offsetMinutes: index * 15, seconds: 60 });
  }

  const body = (await (await history(ada.cookie)).json()) as HistoryBody;
  assert.equal(body.sessions.length, HISTORY_LIMIT);
  assert.equal(
    body.sessions[0].started_at,
    new Date(START + HISTORY_LIMIT * 15 * 60_000).toISOString(),
  );
});

test("a past call partner can open the partner card from history", async (t) => {
  const { user, call, history, card } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  await call(ada.id, ben.id);

  const entry = ((await (await history(ada.cookie)).json()) as HistoryBody).sessions[0];
  const response = await card(ada.cookie, entry.partners[0].display_name);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    reputation: 4,
    feedback_tags: [],
    display_name: "Ben",
    native_language: "en",
    proficient: [{ language: "es", claimed_cefr: "B2", verified: false }],
    targets: ["fr"],
  });
  assert.equal((await card(ben.cookie, "Ada")).status, 200);
});

test("the partner card stays closed without a finished call together", async (t) => {
  const { calls, user, call, card } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const cal = await user("Cal");
  await call(ben.id, cal.id);
  await calls.start(
    { kind: "queue", participants: [{ userId: ada.id, queuedAt: null }, { userId: cal.id, queuedAt: null }] },
    new Date(START),
  );

  for (const [cookie, username] of [
    [ada.cookie, "Ben"],
    [ada.cookie, "Cal"],
    [ada.cookie, "Ada"],
  ]) {
    const response = await card(cookie, username);
    assert.equal(response.status, 403, `${username} must stay hidden`);
    assert.equal(((await response.json()) as { error_code: string }).error_code, "NOT_A_MATCH");
  }
});
