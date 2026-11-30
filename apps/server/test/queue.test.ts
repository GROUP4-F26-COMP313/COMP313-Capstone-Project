import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { io, type Socket } from "socket.io-client";
import { createServer } from "../src/app";
import { createMemoryRepository, type MemoryRepository } from "../src/repositories/memory";
import type { ProfileInput } from "../src/types";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

const SECRET = "queue-test-session-secret";
type Match = {
  id: string;
  connection_id: string;
  target_language: string;
  partner: {
    display_name: string;
    username: string;
    native_language: string;
    proficient: Array<{ language: string; claimed_cefr: string; verified: boolean }>;
    targets: string[];
  };
};
type QueueState =
  | { status: "idle"; entry: null }
  | { status: "waiting"; entry: { id: string; user_id: string; target_languages: string[]; joined_at: string; connection_id: string } }
  | { status: "matched"; entry: null; match: Match };
type User = { id: string; cookie: string };

async function fixture(t: TestContext, repository: MemoryRepository = createMemoryRepository()) {
  const server = createServer({
    repository,
    sessionSecret: SECRET,
    verifyIdToken: async () => { throw new Error("Google sign-in is not used in queue tests."); },
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const clients: Socket[] = [];
  t.after(async () => {
    clients.forEach((socket) => socket.disconnect());
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  async function user(name: string, profile: Partial<ProfileInput> | false = {}) {
    const row = repository.seedUser({ email: `${name.toLowerCase()}@example.com`, username: name, role: "learner" });
    if (profile !== false) {
      await repository.saveProfile(row.id, {
        native_language: "en", introduction: "Private introduction", proficient: [], targets: ["fr", "es"], ...profile,
      });
    }
    return { id: row.id, cookie: signSession(row.id, null, SECRET) };
  }

  function socket(cookie?: string) {
    const client = io(baseUrl, {
      autoConnect: false, reconnection: false, transports: ["websocket"],
      extraHeaders: cookie ? { cookie: `${COOKIE_NAME}=${cookie}` } : {},
    });
    clients.push(client);
    return client;
  }

  async function connect(cookie: string) {
    const client = socket(cookie);
    const connected = event(client, "connect");
    const initialState = event(client, "queue.state");
    client.connect();
    await Promise.all([connected, initialState]);
    return client;
  }

  function request(method: string, cookie?: string, body?: unknown, path = "/queue") {
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(cookie ? { cookie: `${COOKIE_NAME}=${cookie}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  async function state(cookie: string) {
    const response = await request("GET", cookie);
    assert.equal(response.status, 200);
    return await response.json() as QueueState;
  }

  async function join(user: User, client: Socket, targets = ["fr"]) {
    assert.equal((await request("POST", user.cookie, { connection_id: client.id, target_languages: targets })).status, 204);
  }

  async function pair() {
    const ada = await user("Ada");
    const bea = await user("Bea", { native_language: "fr", targets: ["en"] });
    const first = await connect(ada.cookie);
    const second = await connect(bea.cookie);
    await join(ada, first);
    await join(bea, second, ["en"]);
    assert.equal((await state(ada.cookie)).status, "matched");
    return { ada, bea, first, second };
  }
  return { repository, user, socket, connect, request, state, join, pair };
}

function event(socket: Socket, name: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(name, receive);
      reject(new Error(`Timed out waiting for ${name}`));
    }, 3000);
    function receive(value: unknown) {
      clearTimeout(timer);
      resolve(value);
    }
    socket.once(name, receive);
  });
}

async function eventually(check: () => Promise<boolean>) {
  const deadline = Date.now() + 3000;
  while (!(await check())) {
    assert.ok(Date.now() < deadline, "Queue state did not settle before the deadline.");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function error(response: Response, status: number, code: string) {
  assert.equal(response.status, status);
  assert.equal((await response.json() as { error_code: string }).error_code, code);
}

test("queue HTTP, match exit, and socket connections require a valid session", async (t) => {
  const f = await fixture(t);
  await error(await f.request("GET"), 401, "UNAUTHENTICATED");
  await error(await f.request("POST", undefined, {}), 401, "UNAUTHENTICATED");
  await error(await f.request("DELETE", undefined, {}), 401, "UNAUTHENTICATED");
  await error(await f.request("DELETE", undefined, {}, "/match"), 401, "UNAUTHENTICATED");
  for (const cookie of [undefined, "invalid-session"]) {
    const client = f.socket(cookie);
    const rejected = event(client, "connect_error");
    client.connect();
    await rejected;
    assert.equal(client.connected, false);
  }
  const ada = await f.user("Ada");
  assert.deepEqual(await f.state(ada.cookie), { status: "idle", entry: null });
});

test("joining validates saved targets, profile, ban, and socket ownership", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const bea = await f.user("Bea");
  const incomplete = await f.user("Incomplete", false);
  const client = await f.connect(ada.cookie);
  const incompleteClient = await f.connect(incomplete.cookie);
  await error(await f.request("POST", ada.cookie, { target_languages: ["fr"] }), 409, "SOCKET_REQUIRED");
  await error(await f.request("POST", bea.cookie, {
    connection_id: client.id, target_languages: ["fr"],
  }), 409, "SOCKET_REQUIRED");
  for (const targets of [undefined, null, "fr", [], ["fr", "fr"], ["ja"], ["fr", "ja"], [3], [""]]) {
    await error(await f.request("POST", ada.cookie, {
      connection_id: client.id, target_languages: targets,
    }), 422, "VALIDATION_ERROR");
  }
  await error(await f.request("POST", incomplete.cookie, {
    connection_id: incompleteClient.id, target_languages: ["fr"],
  }), 403, "PROFILE_REQUIRED");
  const loadAccount = f.repository.getByUserId;
  f.repository.getByUserId = async (id) => {
    const account = await loadAccount(id);
    return account && id === ada.id ? {
      ...account, profile: { ...account.profile, banned_until: new Date(Date.now() + 60_000).toISOString() },
    } : account;
  };
  await error(await f.request("POST", ada.cookie, {
    connection_id: client.id, target_languages: ["fr"],
  }), 403, "BANNED");
  f.repository.getByUserId = loadAccount;
  assert.equal((await f.state(ada.cookie)).status, "idle");
});

test("concurrent joins create only one entry and preserve selected languages and join time", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const client = await f.connect(ada.cookie);
  const body = { connection_id: client.id, target_languages: ["fr", "es"] };
  const changed = event(client, "queue.state");
  const responses = await Promise.all([f.request("POST", ada.cookie, body), f.request("POST", ada.cookie, body)]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [204, 409]);
  await error(responses.find((response) => response.status === 409)!, 409, "BUSY");
  const waiting = await f.state(ada.cookie);
  assert.equal(waiting.status, "waiting");
  if (waiting.status !== "waiting") return;
  assert.equal(waiting.entry.user_id, ada.id);
  assert.equal(waiting.entry.connection_id, client.id);
  assert.deepEqual(waiting.entry.target_languages, ["fr", "es"]);
  assert.ok(waiting.entry.id);
  assert.ok(Number.isFinite(Date.parse(waiting.entry.joined_at)));
  assert.deepEqual(await changed, waiting);
  assert.deepEqual(await f.state(ada.cookie), waiting);
});

test("only the owning tab can leave, leaving is idempotent, and unrelated disconnects preserve queue entries", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const owner = await f.connect(ada.cookie);
  const other = await f.connect(ada.cookie);
  await f.join(ada, owner);
  await error(await f.request("POST", ada.cookie, {
    connection_id: other.id, target_languages: ["fr"],
  }), 409, "BUSY");
  await error(await f.request("DELETE", ada.cookie, { connection_id: other.id }), 403, "QUEUE_OWNER_REQUIRED");
  other.disconnect();
  assert.equal((await f.state(ada.cookie)).status, "waiting");
  const left = event(owner, "queue.state");
  assert.equal((await f.request("DELETE", ada.cookie, { connection_id: owner.id })).status, 204);
  assert.deepEqual(await left, { status: "idle", entry: null });
  assert.equal((await f.request("DELETE", ada.cookie, { connection_id: owner.id })).status, 204);
  assert.deepEqual(await f.state(ada.cookie), { status: "idle", entry: null });
});

test("owner disconnect removes the entry and a reconnect stays idle until an explicit join", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const owner = await f.connect(ada.cookie);
  const oldId = owner.id;
  await f.join(ada, owner);
  owner.disconnect();
  await eventually(async () => (await f.state(ada.cookie)).status === "idle");
  await error(await f.request("POST", ada.cookie, {
    connection_id: oldId, target_languages: ["fr"],
  }), 409, "SOCKET_REQUIRED");
  const reconnected = await f.connect(ada.cookie);
  assert.notEqual(reconnected.id, oldId);
  assert.equal((await f.state(ada.cookie)).status, "idle");
  await f.join(ada, reconnected, ["es"]);
  const waiting = await f.state(ada.cookie);
  assert.equal(waiting.status, "waiting");
  if (waiting.status === "waiting") assert.equal(waiting.entry.connection_id, reconnected.id);
});

test("logout clears the queue, disconnects that session, and rejects cookie replay", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const owner = await f.connect(ada.cookie);
  const otherTab = await f.connect(ada.cookie);
  await f.join(ada, owner);
  const ownerDisconnected = event(owner, "disconnect");
  const otherDisconnected = event(otherTab, "disconnect");
  assert.equal((await f.request("POST", ada.cookie, undefined, "/session/logout")).status, 204);
  await Promise.all([ownerDisconnected, otherDisconnected]);
  await error(await f.request("GET", ada.cookie), 401, "UNAUTHENTICATED");
  const replay = f.socket(ada.cookie);
  const rejected = event(replay, "connect_error");
  replay.connect();
  await rejected;
  const newCookie = signSession(ada.id, null, SECRET, Date.now() + 1);
  assert.deepEqual(await f.state(newCookie), { status: "idle", entry: null });
});

test("logout also rejects a socket whose session lookup was already in flight", { timeout: 5000 }, async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  let releaseLookup!: () => void;
  let lookupStarted!: () => void;
  const release = new Promise<void>((resolve) => { releaseLookup = resolve; });
  const started = new Promise<void>((resolve) => { lookupStarted = resolve; });
  const loadAccount = f.repository.getByUserId;
  let delayFirstLookup = true;
  f.repository.getByUserId = async (id) => {
    if (delayFirstLookup) {
      delayFirstLookup = false;
      lookupStarted();
      await release;
    }
    return loadAccount(id);
  };
  const client = f.socket(ada.cookie);
  const rejected = event(client, "connect_error");
  client.connect();
  await started;
  try {
    assert.equal((await f.request("POST", ada.cookie, undefined, "/session/logout")).status, 204);
  } finally {
    releaseLookup();
  }
  await rejected;
  assert.equal(client.connected, false);
  await error(await f.request("GET", ada.cookie), 401, "UNAUTHENTICATED");
});

test("incompatible users remain waiting with private updates and a restarted server has an empty queue", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const bea = await f.user("Bea", { native_language: "fr", targets: ["es"] });
  const first = await f.connect(ada.cookie);
  const second = await f.connect(bea.cookie);
  const firstUpdates: QueueState[] = [];
  const secondUpdates: QueueState[] = [];
  first.on("queue.state", (state: QueueState) => firstUpdates.push(state));
  second.on("queue.state", (state: QueueState) => secondUpdates.push(state));
  await f.join(ada, first);
  await f.join(bea, second, ["es"]);
  await eventually(async () => firstUpdates.some((state) => state.status === "waiting") &&
    secondUpdates.some((state) => state.status === "waiting"));
  assert.equal((await f.state(ada.cookie)).status, "waiting");
  assert.equal((await f.state(bea.cookie)).status, "waiting");
  assert.ok(firstUpdates.every((state) => !state.entry || state.entry.user_id === ada.id));
  assert.ok(secondUpdates.every((state) => !state.entry || state.entry.user_id === bea.id));
  const fresh = await fixture(t, f.repository);
  assert.deepEqual(await fresh.state(ada.cookie), { status: "idle", entry: null });
});

test("reciprocal native languages automatically match and only owning sockets receive match.ready", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const bea = await f.user("Bea", { native_language: "fr", targets: ["en"] });
  const observer = await f.user("Observer", { native_language: "ja", targets: ["it"] });
  const first = await f.connect(ada.cookie);
  const second = await f.connect(bea.cookie);
  const otherTab = await f.connect(ada.cookie);
  const watching = await f.connect(observer.cookie);
  const otherReady: unknown[] = [];
  const observerReady: unknown[] = [];
  otherTab.on("match.ready", (value) => otherReady.push(value));
  watching.on("match.ready", (value) => observerReady.push(value));
  const firstReady = event(first, "match.ready");
  const secondReady = event(second, "match.ready");
  const tabMatched = new Promise<void>((resolve) => otherTab.on("queue.state", (state: QueueState) => {
    if (state.status === "matched") resolve();
  }));
  await f.join(ada, first);
  await f.join(bea, second, ["en"]);
  const [firstPayload, secondPayload] = await Promise.all([firstReady, secondReady]);
  const adaState = await f.state(ada.cookie);
  const beaState = await f.state(bea.cookie);
  assert.equal(adaState.status, "matched");
  assert.equal(beaState.status, "matched");
  if (adaState.status !== "matched" || beaState.status !== "matched") return;
  assert.equal(adaState.entry, null);
  assert.equal(adaState.match.id, beaState.match.id);
  assert.equal(adaState.match.connection_id, first.id);
  assert.equal(adaState.match.target_language, "fr");
  assert.equal(beaState.match.target_language, "en");
  assert.equal(adaState.match.partner.display_name, "Bea");
  assert.equal(beaState.match.partner.display_name, "Ada");
  assert.equal(adaState.match.partner.username, "Bea");
  assert.equal(beaState.match.partner.username, "Ada");
  assert.deepEqual(firstPayload, adaState.match);
  assert.deepEqual(secondPayload, beaState.match);
  assert.equal(adaState.match.partner.user_id, bea.id);
  assert.equal(beaState.match.partner.user_id, ada.id);

  assert.deepEqual(
    Object.keys(adaState.match.partner).sort(),
    [
      "display_name",
      "native_language",
      "proficient",
      "reputation",
      "targets",
      "user_id",
      "username",
    ],
  );
  assert.equal(JSON.stringify(adaState).includes("@example.com"), false);
  assert.equal(JSON.stringify(adaState).includes("Private introduction"), false);
  await tabMatched;
  const observerUpdate = event(watching, "queue.state");
  await f.join(observer, watching, ["it"]);
  await observerUpdate;
  assert.deepEqual(otherReady, []);
  assert.deepEqual(observerReady, []);
});

test("multiple selected targets match through verified or unverified proficient languages", async (t) => {
  for (const verified of [false, true]) {
    await t.test(`verified=${verified}`, async (t) => {
      const f = await fixture(t);
      const ada = await f.user("Ada");
      const bea = await f.user("Bea", {
        native_language: "de", proficient: [{ language: "es", claimed_cefr: "B2" }], targets: ["en"],
      });
      assert.equal(f.repository.setProficientVerified(bea.id, "es", verified), true);
      const first = await f.connect(ada.cookie);
      const second = await f.connect(bea.cookie);
      await f.join(ada, first, ["fr", "es"]);
      await f.join(bea, second, ["en"]);
      const state = await f.state(ada.cookie);
      assert.equal(state.status, "matched");
      if (state.status === "matched") {
        assert.equal(state.match.target_language, "es");
        assert.deepEqual(state.match.partner.proficient, [{ language: "es", claimed_cefr: "B2", verified }]);
      }
    });
  }
});

test("saved but unchecked targets are excluded from matching", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const bea = await f.user("Bea", { native_language: "es", targets: ["en"] });
  const first = await f.connect(ada.cookie);
  const second = await f.connect(bea.cookie);
  await f.join(ada, first, ["fr"]);
  await f.join(bea, second, ["en"]);
  assert.equal((await f.state(ada.cookie)).status, "waiting");
  assert.equal((await f.state(bea.cookie)).status, "waiting");
});

test("the oldest compatible person wins and concurrent arrivals cannot reserve them twice", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const bea = await f.user("Bea");
  const cora = await f.user("Cora", { native_language: "fr", targets: ["en"] });
  const dana = await f.user("Dana", { native_language: "fr", targets: ["en"] });
  const first = await f.connect(ada.cookie);
  const second = await f.connect(bea.cookie);
  const third = await f.connect(cora.cookie);
  const fourth = await f.connect(dana.cookie);
  await f.join(ada, first);
  await f.join(bea, second);
  await f.join(cora, third, ["en"]);
  const oldest = await f.state(ada.cookie);
  assert.equal(oldest.status, "matched");
  if (oldest.status === "matched") assert.equal(oldest.match.partner.display_name, "Cora");
  assert.equal((await f.state(bea.cookie)).status, "waiting");
  const body = { connection_id: fourth.id, target_languages: ["en"] };
  const responses = await Promise.all([f.request("POST", dana.cookie, body), f.request("POST", dana.cookie, body)]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [204, 409]);
  const beaState = await f.state(bea.cookie);
  const danaState = await f.state(dana.cookie);
  assert.equal(beaState.status, "matched");
  assert.equal(danaState.status, "matched");
  if (beaState.status === "matched" && danaState.status === "matched" && oldest.status === "matched") {
    assert.equal(beaState.match.id, danaState.match.id);
    assert.notEqual(beaState.match.id, oldest.match.id);
  }
  await error(await f.request("POST", ada.cookie, {
    connection_id: first.id, target_languages: ["fr"],
  }), 409, "BUSY");
});

test("only matched or past call partners can read the card and only the owning tab can end a match", async (t) => {
  const f = await fixture(t);
  const outsider = await f.user("Outsider");
  const { ada, bea, first } = await f.pair();
  const otherTab = await f.connect(ada.cookie);
  const path = "/partners/Bea/profile";
  await error(await f.request("GET", outsider.cookie, undefined, path), 403, "NOT_A_MATCH");
  assert.equal((await f.request("GET", ada.cookie, undefined, path)).status, 200);
  await error(await f.request("DELETE", ada.cookie, { connection_id: otherTab.id }, "/match"), 403, "MATCH_OWNER_REQUIRED");
  otherTab.disconnect();
  assert.equal((await f.state(ada.cookie)).status, "matched");
  const historySaved = event(first, "call.history.updated");
  assert.equal((await f.request("DELETE", ada.cookie, { connection_id: first.id }, "/match")).status, 204);
  await historySaved;
  assert.deepEqual(await f.state(ada.cookie), { status: "idle", entry: null });
  assert.deepEqual(await f.state(bea.cookie), { status: "idle", entry: null });
  assert.equal((await f.request("GET", ada.cookie, undefined, path)).status, 200);
  await error(await f.request("GET", outsider.cookie, undefined, path), 403, "NOT_A_MATCH");
  assert.equal((await f.request("DELETE", ada.cookie, { connection_id: first.id }, "/match")).status, 204);
});

test("owning socket disconnect and logout release both matched users", async (t) => {
  for (const action of ["disconnect", "logout"]) {
    await t.test(action, async (t) => {
      const f = await fixture(t);
      const { ada, bea, first, second } = await f.pair();
      const partnerIdle = event(second, "queue.state");
      const historySaved = event(second, "call.history.updated");
      if (action === "disconnect") first.disconnect();
      else assert.equal((await f.request("POST", ada.cookie, undefined, "/session/logout")).status, 204);
      assert.deepEqual(await partnerIdle, { status: "idle", entry: null });
      assert.deepEqual(await f.state(bea.cookie), { status: "idle", entry: null });
      const freshCookie = signSession(ada.id, null, SECRET, Date.now() + 1);
      assert.deepEqual(await f.state(freshCookie), { status: "idle", entry: null });
      await historySaved;
      assert.equal((await f.request("GET", bea.cookie, undefined, "/partners/Ada/profile")).status, 200);
    });
  }
});

test("call signaling is restricted to owning tabs and temporary transport loss recovers the same match", async t => {
  const f = await fixture(t);
  const { ada, bea, first, second } = await f.pair();
  const state = await f.state(ada.cookie);
  assert.equal(state.status, "matched");
  if (state.status !== "matched") return;
  const payload = { match_id: state.match.id };
  const otherTab = await f.connect(ada.cookie);
  assert.equal((await otherTab.timeout(3000).emitWithAck("call.ready", payload)).ok, false);
  const firstStart = event(first, "call.start");
  const secondStart = event(second, "call.start");
  assert.equal((await first.timeout(3000).emitWithAck("call.ready", payload)).ok, true);
  assert.equal((await second.timeout(3000).emitWithAck("call.ready", payload)).ok, true);
  await Promise.all([firstStart, secondStart]);
  const forwarded = event(second, "call.signal");
  const description = { type: "offer", sdp: "test-sdp" };
  assert.equal((await first.timeout(3000).emitWithAck("call.signal", { ...payload, description })).ok, true);
  assert.deepEqual(await forwarded, { ...payload, description });
  const previousId = first.id;
  const lost = event(first, "disconnect");
  const reconnecting = event(second, "call.reconnecting");
  first.io.engine.close();
  await Promise.all([lost, reconnecting]);
  assert.equal((await f.state(bea.cookie)).status, "matched");
  const connected = event(first, "connect");
  const restored = event(first, "queue.state");
  first.connect();
  await Promise.all([connected, restored]);
  assert.equal(first.recovered, true);
  assert.equal(first.id, previousId);
  assert.equal((await f.state(ada.cookie)).status, "matched");
  const ended = event(second, "call.ended");
  assert.equal((await first.timeout(3000).emitWithAck("call.hangup", payload)).ok, true);
  assert.equal((await ended as { reason: string }).reason, "left");
  assert.equal((await f.state(bea.cookie)).status, "idle");
});


test("HTTP warning gate requires acceptance and public profile/match responses hide raw weight", async t => {
  const f = await fixture(t);
  const user = await f.user("Warning");
  const socket = await f.connect(user.cookie);
  await f.repository.acceptGuidelines(user.id, 1);
  await f.repository.applyWeightDelta(user.id, -25);
  await error(await f.request("POST", user.cookie, { connection_id: socket.id, target_languages: ["fr"] }), 403, "GUIDELINES_REQUIRED");
  const profile = await (await f.request("GET", user.cookie, undefined, "/profile")).json() as Record<string, unknown>;
  assert.equal(profile.reputation, 2.5);
  assert.equal(profile.guidelines_accepted, false);
  assert.equal("weight" in profile, false);
  assert.equal((await f.request("POST", user.cookie, { version: 1 }, "/guidelines/accept")).status, 204);
  await f.join(user, socket);
  assert.equal((await f.state(user.cookie)).status, "waiting");
  const { ada, bea } = await f.pair();
  for (const person of [ada, bea]) {
    const state = await f.state(person.cookie);
    assert.ok(state.status === "matched");
    assert.equal((state.match.partner as Match["partner"] & { reputation: number }).reputation, 4);
    assert.equal(JSON.stringify(state).includes('"weight"'), false);
  }
});
