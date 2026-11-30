import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { createApp } from "../src/app";
import { ApplicationError } from "../src/errors";
import { createBlockDirectory } from "../src/repositories/block.repository";
import { createMemoryCallSessionRepository } from "../src/repositories/callSession.repository";
import { createMatchRepository, type MatchRecord } from "../src/repositories/match.repository";
import { createMemoryRepository } from "../src/repositories/memory";
import { createQueueRepository } from "../src/repositories/queue.repository";
import { INVITE_COOLDOWN_MS, INVITE_WINDOW_MS, createInviteService } from "../src/services/invite.service";
import { createQueueService } from "../src/services/queue.service";
import type { AccountRecord } from "../src/types";
import { CURRENT_GUIDELINES_VERSION } from "../src/utils/guidelines";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

function code(expected: string) {
  return (error: unknown) => error instanceof ApplicationError && error.code === expected;
}

// Re-request invites (FR-016) wired the way app.ts wires them.
async function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-11-29T12:00:00Z") });
  const accounts = createMemoryRepository();
  const callSessions = createMemoryCallSessionRepository();
  const matches = createMatchRepository();
  const directory = createBlockDirectory();
  const queue = createQueueService(createQueueRepository(), matches, { isBlocked: directory.isBlocked });
  const invites = createInviteService(callSessions, accounts, queue, directory.isBlocked);
  t.after(() => invites.close());

  const received: Array<{ to: string; payload: Record<string, unknown> }> = [];
  const closed: Array<{ to: string; payload: Record<string, unknown> }> = [];
  const results: Array<{ to: string; payload: Record<string, unknown> }> = [];
  const started: MatchRecord[] = [];
  const delivered: string[] = [];
  invites.events.on("received", (to, payload) => received.push({ to, payload }));
  invites.events.on("closed", (to, payload) => closed.push({ to, payload }));
  invites.events.on("result", (to, payload) => results.push({ to, payload }));
  queue.events.on("matched", (match: MatchRecord) => started.push(match));
  queue.events.on("match", (connectionId: string) => delivered.push(connectionId));

  async function user(name: string, native: string, targets: string[]) {
    const row = accounts.seedUser({ email: `${name.toLowerCase()}@example.com`, username: name, displayName: name, role: "learner" });
    await accounts.saveProfile(row.id, { native_language: native, introduction: "", proficient: [], targets });
    await accounts.acceptGuidelines(row.id, CURRENT_GUIDELINES_VERSION);
    const tab = `${name}-tab`;
    queue.connect(tab, row.id, `${name}-token`);
    return {
      id: row.id,
      tab,
      account: async () => (await accounts.getByUserId(row.id)) as AccountRecord,
    };
  }

  async function pastCall(a: string, b: string, connected = true) {
    const session = await callSessions.create({
      kind: "queue",
      participants: [{ userId: a, queuedAt: null }, { userId: b, queuedAt: null }],
    });
    if (connected) await callSessions.markConnected(session.id, "direct");
    await callSessions.finish(session.id, new Date().toISOString(), false);
    return session.id;
  }

  return { accounts, queue, invites, directory, matches, received, closed, results, started, delivered, user, pastCall };
}

test("an accepted re-request starts a one-to-one call without the queue", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada", "en", ["fr"]);
  const ben = await f.user("Ben", "fr", ["en"]);
  const sessionId = await f.pastCall(ada.id, ben.id);

  const sent = await f.invites.send(await ada.account(), { session_id: sessionId, connection_id: ada.tab });
  assert.deepEqual(Object.keys(sent).sort(), ["expires_at", "invite_id"]);
  assert.equal(Date.parse(sent.expires_at) - Date.now(), INVITE_WINDOW_MS);

  // Ben is told who is calling, and nothing about blocks or history.
  assert.equal(f.received.length, 1);
  assert.equal(f.received[0].to, ben.id);
  assert.deepEqual(f.received[0].payload, {
    invite_id: sent.invite_id,
    expires_at: sent.expires_at,
    from: { display_name: "Ada", username: "Ada" },
  });

  const accepted = await f.invites.accept(await ben.account(), sent.invite_id, { connection_id: ben.tab });

  const match = f.matches.get(ada.id);
  assert.ok(match);
  assert.equal(match.id, accepted.match_id);
  assert.equal(match.kind, "rerequest");
  assert.equal(match.participants[0].target_language, "fr");
  assert.deepEqual(f.started.map((row) => row.id), [match.id]);
  // Both tabs get the same match.ready a queue match sends.
  assert.deepEqual(f.delivered.sort(), [ada.tab, ben.tab].sort());
  assert.deepEqual(f.results, [{ to: ada.tab, payload: { invite_id: sent.invite_id, outcome: "accepted" } }]);
  assert.equal(f.queue.getState(ada.id).status, "matched");

  // The invite is used up.
  t.mock.timers.tick(INVITE_WINDOW_MS);
  assert.equal(f.results.length, 1);
});

test("no answer within 30 seconds is no response, and the same person cannot be called again for 5 minutes", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada", "en", ["fr"]);
  const ben = await f.user("Ben", "fr", ["en"]);
  const sessionId = await f.pastCall(ada.id, ben.id);
  const body = { session_id: sessionId, connection_id: ada.tab };

  const sent = await f.invites.send(await ada.account(), body);
  t.mock.timers.tick(INVITE_WINDOW_MS - 1);
  assert.equal(f.results.length, 0);
  t.mock.timers.tick(1);
  assert.deepEqual(f.results, [{ to: ada.tab, payload: { invite_id: sent.invite_id, outcome: "no_response" } }]);
  assert.deepEqual(f.closed, [{ to: ben.id, payload: { invite_id: sent.invite_id } }]);
  await assert.rejects(f.invites.accept(await ben.account(), sent.invite_id, { connection_id: ben.tab }), code("NOT_FOUND"));

  await assert.rejects(f.invites.send(await ada.account(), body), code("COOLDOWN"));
  t.mock.timers.tick(INVITE_COOLDOWN_MS - INVITE_WINDOW_MS);
  await f.invites.send(await ada.account(), body);
  assert.equal(f.received.length, 2);
});

test("a decline closes the prompt now, but the sender only sees no response when the window ends", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada", "en", ["fr"]);
  const ben = await f.user("Ben", "fr", ["en"]);
  const sent = await f.invites.send(await ada.account(), { session_id: await f.pastCall(ada.id, ben.id), connection_id: ada.tab });

  f.invites.decline(ben.id, sent.invite_id);
  assert.deepEqual(f.closed, [{ to: ben.id, payload: { invite_id: sent.invite_id } }]);
  assert.equal(f.results.length, 0);
  await assert.rejects(f.invites.accept(await ben.account(), sent.invite_id, { connection_id: ben.tab }), code("NOT_FOUND"));
  assert.throws(() => f.invites.decline(ben.id, sent.invite_id), code("NOT_FOUND"));

  t.mock.timers.tick(INVITE_WINDOW_MS);
  assert.deepEqual(f.results, [{ to: ada.tab, payload: { invite_id: sent.invite_id, outcome: "no_response" } }]);
  // The prompt was already closed by the decline.
  assert.equal(f.closed.length, 1);
  assert.equal(f.matches.get(ada.id), null);
});

test("a blocked, offline or busy receiver looks exactly like one who does not answer (18.4)", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada", "en", ["fr"]);
  const ben = await f.user("Ben", "fr", ["en"]);
  const cora = await f.user("Cora", "fr", ["en"]);
  const dan = await f.user("Dan", "fr", ["en"]);
  const eve = await f.user("Eve", "fr", ["en"]);
  const fay = await f.user("Fay", "fr", ["en"]);

  f.directory.remember(ada.id, ben.id); // Ada blocked Ben.
  f.directory.remember(cora.id, ada.id); // Cora blocked Ada.
  f.queue.disconnect(dan.tab); // Dan is offline.
  await f.queue.join(await eve.account(), eve.tab, ["en"]); // Eve is waiting in the queue.
  await f.queue.join(await fay.account(), fay.tab, ["en"]);
  const busy = f.matches.get(eve.id) ? eve : fay;

  const ignored = await f.user("Gus", "fr", ["en"]);
  const replies = [];
  for (const person of [ben, cora, dan, busy, ignored]) {
    const sessionId = await f.pastCall(ada.id, person.id);
    replies.push(await f.invites.send(await ada.account(), { session_id: sessionId, connection_id: ada.tab }));
    // Ada may only have one invite out at a time; let each one run out.
    t.mock.timers.tick(INVITE_WINDOW_MS);
  }

  // Only Gus, who simply ignores it, was shown the invite.
  assert.deepEqual(f.received.map((row) => row.to), [ignored.id]);
  // Every reply and every outcome has the same shape.
  for (const reply of replies) assert.deepEqual(Object.keys(reply).sort(), ["expires_at", "invite_id"]);
  assert.deepEqual(f.results.map((row) => row.payload.outcome), Array(5).fill("no_response"));
  assert.equal(f.matches.get(ada.id), null);
});

test("a block made after the invite arrived stops the call when it is accepted", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada", "en", ["fr"]);
  const ben = await f.user("Ben", "fr", ["en"]);
  const sent = await f.invites.send(await ada.account(), { session_id: await f.pastCall(ada.id, ben.id), connection_id: ada.tab });

  f.directory.remember(ada.id, ben.id);
  await assert.rejects(f.invites.accept(await ben.account(), sent.invite_id, { connection_id: ben.tab }), code("NOT_FOUND"));
  assert.equal(f.matches.get(ada.id), null);
  assert.deepEqual(f.results, [{ to: ada.tab, payload: { invite_id: sent.invite_id, outcome: "no_response" } }]);
});

test("only the receiver, from their own live tab, can answer an invite", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada", "en", ["fr"]);
  const ben = await f.user("Ben", "fr", ["en"]);
  const cora = await f.user("Cora", "fr", ["en"]);
  const sent = await f.invites.send(await ada.account(), { session_id: await f.pastCall(ada.id, ben.id), connection_id: ada.tab });

  await assert.rejects(f.invites.accept(await ada.account(), sent.invite_id, { connection_id: ada.tab }), code("NOT_FOUND"));
  await assert.rejects(f.invites.accept(await cora.account(), sent.invite_id, { connection_id: cora.tab }), code("NOT_FOUND"));
  assert.throws(() => f.invites.decline(cora.id, sent.invite_id), code("NOT_FOUND"));
  await assert.rejects(f.invites.accept(await ben.account(), sent.invite_id, { connection_id: cora.tab }), code("SOCKET_REQUIRED"));
  assert.equal(f.matches.get(ben.id), null);

  // The real answer still works.
  await f.invites.accept(await ben.account(), sent.invite_id, { connection_id: ben.tab });
  assert.equal(f.matches.get(ben.id)?.kind, "rerequest");
});

test("the sender needs a past connected call, current guidelines, no ban, a live tab and to be free", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada", "en", ["fr"]);
  const ben = await f.user("Ben", "fr", ["en"]);
  const cora = await f.user("Cora", "fr", ["en"]);
  const sessionId = await f.pastCall(ada.id, ben.id);
  const body = { session_id: sessionId, connection_id: ada.tab };

  // No shared history: a call that never connected, and someone else's call.
  await assert.rejects(f.invites.send(await ada.account(), { session_id: await f.pastCall(ada.id, cora.id, false), connection_id: ada.tab }), code("UNAVAILABLE"));
  await assert.rejects(f.invites.send(await ada.account(), { session_id: await f.pastCall(ben.id, cora.id), connection_id: ada.tab }), code("UNAVAILABLE"));
  await assert.rejects(f.invites.send(await ada.account(), { session_id: "not-a-call", connection_id: ada.tab }), code("VALIDATION_ERROR"));
  await assert.rejects(f.invites.send(await ada.account(), { session_id: sessionId, connection_id: ben.tab }), code("SOCKET_REQUIRED"));

  const account = await ada.account();
  await assert.rejects(
    f.invites.send({ ...account, profile: { ...account.profile, guidelines_version_accepted: null } }, body),
    code("GUIDELINES_REQUIRED"),
  );
  await assert.rejects(
    f.invites.send({ ...account, profile: { ...account.profile, warning_gate_open: true } }, body),
    code("GUIDELINES_REQUIRED"),
  );
  await assert.rejects(
    f.invites.send({ ...account, profile: { ...account.profile, banned_until: new Date(Date.now() + 60_000).toISOString() } }, body),
    code("BANNED"),
  );

  // None of the refusals above used up the cooldown or reached Ben.
  assert.equal(f.received.length, 0);

  // One invite out at a time.
  await f.invites.send(account, body);
  await assert.rejects(f.invites.send(account, { session_id: await f.pastCall(ada.id, cora.id), connection_id: ada.tab }), code("BUSY"));
});

test("invite routes need a session, validate the call, and hide unknown invites", async (t) => {
  const accounts = createMemoryRepository();
  const app = createApp({
    repository: accounts,
    sessionSecret: "invite-test-secret",
    verifyIdToken: async () => { throw new Error("Google sign-in is not used in invite tests."); },
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))));

  for (const path of ["/invites", "/invites/x/accept", "/invites/x/decline"]) {
    const response = await fetch(`${baseUrl}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert.equal(response.status, 401, path);
  }

  const row = accounts.seedUser({ email: "ada@example.com", username: "Ada", role: "learner" });
  const cookie = `${COOKIE_NAME}=${signSession(row.id, null, "invite-test-secret")}`;
  const invalid = await fetch(`${baseUrl}/invites`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ session_id: "not-a-call" }),
  });
  assert.equal(invalid.status, 422);
  const missing = await fetch(`${baseUrl}/invites/${"0".repeat(8)}-0000-4000-8000-${"0".repeat(12)}/accept`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ connection_id: "nope" }),
  });
  assert.equal(missing.status, 404);
});

// 19.4 deviates from FR-016: a partner who is in a call is reported at once.
// A block still wins, and waiting in the queue still looks like no response.
test("a partner in a call is reported right away, unless there is a block (19.4)", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada", "en", ["fr"]);
  const ben = await f.user("Ben", "fr", ["en"]);
  const cora = await f.user("Cora", "en", ["fr"]);
  const dan = await f.user("Dan", "fr", ["en"]);
  const eve = await f.user("Eve", "en", ["fr"]);
  const toBen = { session_id: await f.pastCall(ada.id, ben.id), connection_id: ada.tab };
  const toDan = { session_id: await f.pastCall(ada.id, dan.id), connection_id: ada.tab };

  // Ben and Cora are matched and talking; so are Dan and Eve.
  await f.queue.join(await ben.account(), ben.tab, ["en"]);
  await f.queue.join(await cora.account(), cora.tab, ["fr"]);
  assert.ok(f.matches.get(ben.id));
  await f.queue.join(await dan.account(), dan.tab, ["en"]);
  await f.queue.join(await eve.account(), eve.tab, ["fr"]);
  assert.ok(f.matches.get(dan.id));

  // Ada is told straight away, by name, and nothing reaches Ben.
  await assert.rejects(
    f.invites.send(await ada.account(), toBen),
    (error: unknown) => code("IN_CALL")(error) && (error as Error).message === "Ben is on a call right now. Try again later.",
  );
  assert.equal(f.received.length, 0);
  assert.equal(f.results.length, 0);

  // No cooldown was used: once Ben's call ends, Ada can call him at once.
  f.queue.endMatchBetween(ben.id, cora.id);
  await f.invites.send(await ada.account(), toBen);
  assert.deepEqual(f.received.map((row) => row.to), [ben.id]);
  t.mock.timers.tick(INVITE_WINDOW_MS);

  // Dan blocked Ada and is in a call: Ada gets the ordinary no response.
  f.directory.remember(dan.id, ada.id);
  const sent = await f.invites.send(await ada.account(), toDan);
  assert.deepEqual(Object.keys(sent).sort(), ["expires_at", "invite_id"]);
  t.mock.timers.tick(INVITE_WINDOW_MS);
  assert.deepEqual(f.results.map((row) => row.payload.outcome), ["no_response", "no_response"]);
  assert.deepEqual(f.received.map((row) => row.to), [ben.id]);
});
