import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { io, type Socket } from "socket.io-client";
import { createServer } from "../src/app";
import { createMemoryCallSessionRepository, type CallSessionRepository } from "../src/repositories/callSession.repository";
import { createMemoryRepository } from "../src/repositories/memory";
import type { ProfileInput } from "../src/types";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

const SECRET = "call-history-integration-secret";
type User = { id: string; cookie: string };
type History = {
  sessions: {
    id: string;
    kind: string;
    started_at: string;
    ended_at: string;
    duration_seconds: number;
    connected: boolean;
    path: string | null;
    partners: { display_name: string }[];
  }[];
};

async function fixture(t: TestContext, callSessions: CallSessionRepository = createMemoryCallSessionRepository()) {
  const repository = createMemoryRepository();
  const server = createServer({
    repository, callSessions, sessionSecret: SECRET,
    verifyIdToken: async () => { throw new Error("Google sign-in is not used in call history integration tests."); },
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const clients: Socket[] = [];
  t.after(async () => {
    for (const client of clients) client.disconnect();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });

  async function user(name: string, profile: Partial<ProfileInput> = {}) {
    const row = repository.seedUser({ email: name.toLowerCase() + "@example.com", username: name, role: "learner" });
    await repository.saveProfile(row.id, {
      native_language: "en", introduction: "", proficient: [], targets: ["fr"], ...profile,
    });
    return { id: row.id, cookie: signSession(row.id, null, SECRET) };
  }

  async function connect(user: User) {
    const client = io(baseUrl, {
      autoConnect: false, reconnection: false, transports: ["websocket"],
      extraHeaders: { cookie: COOKIE_NAME + "=" + user.cookie },
    });
    clients.push(client);
    const initial = event(client, "queue.state");
    client.connect();
    await initial;
    return client;
  }

  function request(user: User, method: string, path: string, body?: unknown) {
    return fetch(baseUrl + path, {
      method,
      headers: {
        cookie: COOKIE_NAME + "=" + user.cookie,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  async function history(user: User) {
    const response = await request(user, "GET", "/sessions");
    assert.equal(response.status, 200);
    return (await response.json() as History).sessions;
  }

  async function pair() {
    const ada = await user("Ada");
    const bea = await user("Bea", { native_language: "fr", targets: ["en"] });
    const first = await connect(ada);
    const second = await connect(bea);
    const matched = event<{ id: string }>(first, "match.ready");
    assert.equal((await request(ada, "POST", "/queue", {
      connection_id: first.id, target_languages: ["fr"],
    })).status, 204);
    assert.equal((await request(bea, "POST", "/queue", {
      connection_id: second.id, target_languages: ["en"],
    })).status, 204);
    return { ada, bea, first, second, matchId: (await matched).id };
  }

  async function ready(first: Socket, second: Socket, matchId: string) {
    const starts = [event(first, "call.start"), event(second, "call.start")];
    await action(first, "call.ready", { match_id: matchId });
    await action(second, "call.ready", { match_id: matchId });
    await Promise.all(starts);
  }

  return { user, connect, request, history, pair, ready };
}

type HistoryNotice = { match_id: string; session_id: string };

function event<T = unknown>(client: Socket, name: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off(name, receive);
      reject(new Error("Timed out waiting for " + name));
    }, 3000);
    function receive(value: T) {
      clearTimeout(timer);
      resolve(value);
    }
    client.once(name, receive);
  });
}

async function action(client: Socket, name: string, payload: object) {
  const result = await client.timeout(3000).emitWithAck(name, payload);
  assert.deepEqual(result, { ok: true });
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

test("live calls save one shared history row after hang-up and notify only owning tabs", async t => {
  const f = await fixture(t);
  const { ada, bea, first, second, matchId } = await f.pair();
  const outsider = await f.user("Carl");
  const outsiderClient = await f.connect(outsider);
  const otherTab = await f.connect(ada);
  const privateEvents: unknown[] = [];
  outsiderClient.on("call.history.updated", payload => privateEvents.push(payload));
  otherTab.on("call.history.updated", payload => privateEvents.push(payload));
  assert.deepEqual(await f.history(ada), []);
  assert.deepEqual(await f.history(bea), []);

  await f.ready(first, second, matchId);
  for (const client of [first, second, first, second]) {
    await action(client, "call.connection", { match_id: matchId, connected: true });
  }
  assert.deepEqual(await f.history(ada), []);

  const updates = [event<HistoryNotice>(first, "call.history.updated"), event<HistoryNotice>(second, "call.history.updated")];
  await action(first, "call.hangup", { match_id: matchId });
  const [adaNotice, beaNotice] = await Promise.all(updates);
  assert.equal(adaNotice.match_id, matchId);
  assert.equal(beaNotice.match_id, matchId);
  assert.equal(adaNotice.session_id, beaNotice.session_id);
  const [forAda, forBea, forOutsider] = await Promise.all([
    f.history(ada), f.history(bea), f.history(outsider),
  ]);
  assert.equal(forAda.length, 1);
  assert.equal(forBea.length, 1);
  assert.equal(forAda[0].id, forBea[0].id);
  assert.equal(forAda[0].id, adaNotice.session_id);
  const feedback = await f.request(ada, "GET", `/sessions/${adaNotice.session_id}`);
  assert.equal(feedback.status, 200);
  assert.deepEqual((await feedback.json() as { call: { id: string; partner: { id: string; display_name: string } } }).call.partner, {
    id: bea.id, display_name: "Bea", native_language: "fr", proficient: [], targets: ["en"],
  });
  assert.equal(forAda[0].kind, "queue");
  assert.equal(forAda[0].connected, true);
  assert.equal(forAda[0].path, "direct");
  assert.deepEqual(forAda[0].partners.map(partner => partner.display_name), ["Bea"]);
  assert.deepEqual(forBea[0].partners.map(partner => partner.display_name), ["Ada"]);
  assert.ok(Date.parse(forAda[0].ended_at) >= Date.parse(forAda[0].started_at));
  assert.ok(forAda[0].duration_seconds >= 0);
  assert.deepEqual(forOutsider, []);
  for (const client of [outsiderClient, otherTab]) {
    const result = await client.timeout(3000).emitWithAck("call.ready", { match_id: matchId });
    assert.equal(result.ok, false);
  }
  assert.deepEqual(privateEvents, []);
});

test("leaving immediately after matching waits for session creation before publishing readable history", async t => {
  const callSessions = createMemoryCallSessionRepository();
  const create = callSessions.create.bind(callSessions);
  const started = deferred();
  const release = deferred();
  callSessions.create = async input => {
    started.resolve();
    await release.promise;
    return create(input);
  };
  t.after(() => release.resolve());
  const f = await fixture(t, callSessions);
  const { ada, bea, first, second, matchId } = await f.pair();
  await started.promise;
  const updates = [event<HistoryNotice>(first, "call.history.updated"), event<HistoryNotice>(second, "call.history.updated")];
  assert.equal((await f.request(ada, "DELETE", "/match", { connection_id: first.id })).status, 204);
  assert.deepEqual(await f.history(ada), []);
  release.resolve();

  const [adaNotice, beaNotice] = await Promise.all(updates);
  assert.equal(adaNotice.match_id, matchId);
  assert.equal(beaNotice.session_id, adaNotice.session_id);
  const history = await f.history(ada);
  assert.equal(history.length, 1);
  assert.equal(history[0].id, adaNotice.session_id);
  assert.equal(history[0].connected, false);
  assert.equal(history[0].path, null);
  assert.equal((await f.history(bea))[0].id, history[0].id);
  assert.equal((await f.request(ada, "DELETE", "/match", { connection_id: first.id })).status, 204);
  assert.equal((await f.history(ada)).length, 1);
});

test("logging out during a call saves history before notifying the remaining partner", async t => {
  const f = await fixture(t);
  const { ada, bea, first, second, matchId } = await f.pair();
  await f.ready(first, second, matchId);
  await action(first, "call.connection", { match_id: matchId, connected: true });
  await action(second, "call.connection", { match_id: matchId, connected: true });
  const updated = event<HistoryNotice>(second, "call.history.updated");
  const ended = event(second, "call.ended");
  assert.equal((await f.request(ada, "POST", "/session/logout")).status, 204);
  assert.equal((await ended as { match_id: string }).match_id, matchId);
  const notice = await updated;
  assert.equal(notice.match_id, matchId);
  assert.equal(typeof notice.session_id, "string");
  const history = await f.history(bea);
  assert.equal(history[0]?.id, notice.session_id);
  assert.equal(history.length, 1);
  assert.equal(history[0].connected, true);
  assert.equal(history[0].path, "direct");
  assert.deepEqual(history[0].partners.map(partner => partner.display_name), ["Ada"]);
  assert.equal((await f.request(ada, "GET", "/sessions")).status, 401);
});

test("an explicit owning socket disconnect ends an unfinished call and records it once", async t => {
  const f = await fixture(t);
  const { ada, bea, first, second, matchId } = await f.pair();
  const updated = event<HistoryNotice>(second, "call.history.updated");
  first.disconnect();
  const notice = await updated;
  assert.equal(notice.match_id, matchId);
  assert.equal(typeof notice.session_id, "string");
  const [forAda, forBea] = await Promise.all([f.history(ada), f.history(bea)]);
  assert.equal(forAda.length, 1);
  assert.equal(forBea[0].id, forAda[0].id);
  assert.equal(forAda[0].id, notice.session_id);
  assert.equal(forAda[0].connected, false);
  assert.equal(forAda[0].path, null);
  second.disconnect();
  assert.equal((await f.history(ada)).length, 1);
});
