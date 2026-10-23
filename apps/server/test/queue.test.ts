import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { io, type Socket } from "socket.io-client";
import { createServer } from "../src/app";
import { createMemoryRepository, type MemoryRepository } from "../src/repositories/memory";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

const SECRET = "queue-test-session-secret";
type QueueState = {
  status: "idle" | "waiting";
  entry: null | {
    id: string;
    user_id: string;
    target_language: string;
    joined_at: string;
    connection_id: string;
  };
};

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
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  async function user(name: string, complete = true) {
    const row = repository.seedUser({
      email: `${name.toLowerCase()}@example.com`, username: name, role: "learner",
    });
    if (complete) {
      await repository.saveProfile(row.id, {
        native_language: "en", introduction: "", proficient: [], targets: ["fr", "es"],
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
  return { repository, user, socket, connect, request, state };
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

test("queue HTTP and socket connections require a valid session", async (t) => {
  const f = await fixture(t);
  await error(await f.request("GET"), 401, "UNAUTHENTICATED");
  await error(await f.request("POST", undefined, {}), 401, "UNAUTHENTICATED");
  await error(await f.request("DELETE", undefined, {}), 401, "UNAUTHENTICATED");
  for (const cookie of [undefined, "invalid-session"]) {
    const socket = f.socket(cookie);
    const rejected = event(socket, "connect_error");
    socket.connect();
    await rejected;
    assert.equal(socket.connected, false);
  }
  const user = await f.user("Ada");
  assert.deepEqual(await f.state(user.cookie), { status: "idle", entry: null });
});

test("joining validates the saved target language, profile, ban, and socket ownership", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const bea = await f.user("Bea");
  const incomplete = await f.user("Incomplete", false);
  const socket = await f.connect(ada.cookie);
  const incompleteSocket = await f.connect(incomplete.cookie);
  await error(await f.request("POST", ada.cookie, { target_language: "fr" }), 409, "SOCKET_REQUIRED");
  await error(await f.request("POST", bea.cookie, {
    connection_id: socket.id, target_language: "fr",
  }), 409, "SOCKET_REQUIRED");
  await error(await f.request("POST", ada.cookie, {
    connection_id: socket.id, target_language: "ja",
  }), 422, "VALIDATION_ERROR");
  await error(await f.request("POST", incomplete.cookie, {
    connection_id: incompleteSocket.id, target_language: "fr",
  }), 403, "PROFILE_REQUIRED");
  const loadAccount = f.repository.getByUserId;
  f.repository.getByUserId = async (id) => {
    const account = await loadAccount(id);
    return account && id === ada.id ? {
      ...account, profile: { ...account.profile, banned_until: new Date(Date.now() + 60_000).toISOString() },
    } : account;
  };
  await error(await f.request("POST", ada.cookie, {
    connection_id: socket.id, target_language: "fr",
  }), 403, "BANNED");
  f.repository.getByUserId = loadAccount;
  assert.equal((await f.state(ada.cookie)).status, "idle");
});

test("concurrent joins create only one entry and preserve its selected language and join time", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const socket = await f.connect(ada.cookie);
  const body = { connection_id: socket.id, target_language: "es" };
  const changed = event(socket, "queue.state");
  const responses = await Promise.all([f.request("POST", ada.cookie, body), f.request("POST", ada.cookie, body)]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [204, 409]);
  await error(responses.find((response) => response.status === 409)!, 409, "BUSY");
  const waiting = await f.state(ada.cookie);
  assert.equal(waiting.status, "waiting");
  assert.equal(waiting.entry?.user_id, ada.id);
  assert.equal(waiting.entry?.connection_id, socket.id);
  assert.equal(waiting.entry?.target_language, "es");
  assert.ok(waiting.entry?.id);
  assert.ok(Number.isFinite(Date.parse(waiting.entry!.joined_at)));
  assert.deepEqual(await changed, waiting);
  assert.deepEqual(await f.state(ada.cookie), waiting);
});

test("only the owning tab can leave, leaving is idempotent, and unrelated disconnects do not remove entries", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const owner = await f.connect(ada.cookie);
  const other = await f.connect(ada.cookie);
  assert.equal((await f.request("POST", ada.cookie, {
    connection_id: owner.id, target_language: "fr",
  })).status, 204);
  await error(await f.request("POST", ada.cookie, {
    connection_id: other.id, target_language: "fr",
  }), 409, "BUSY");
  await error(await f.request("DELETE", ada.cookie, {
    connection_id: other.id,
  }), 403, "QUEUE_OWNER_REQUIRED");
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
  assert.equal((await f.request("POST", ada.cookie, {
    connection_id: oldId, target_language: "fr",
  })).status, 204);
  owner.disconnect();
  await eventually(async () => (await f.state(ada.cookie)).status === "idle");
  await error(await f.request("POST", ada.cookie, {
    connection_id: oldId, target_language: "fr",
  }), 409, "SOCKET_REQUIRED");
  const reconnected = await f.connect(ada.cookie);
  assert.notEqual(reconnected.id, oldId);
  assert.equal((await f.state(ada.cookie)).status, "idle");
  assert.equal((await f.request("POST", ada.cookie, {
    connection_id: reconnected.id, target_language: "es",
  })).status, 204);
  assert.equal((await f.state(ada.cookie)).entry?.connection_id, reconnected.id);
});

test("logout clears the queue, disconnects that session, and rejects cookie replay", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const owner = await f.connect(ada.cookie);
  const otherTab = await f.connect(ada.cookie);
  assert.equal((await f.request("POST", ada.cookie, {
    connection_id: owner.id, target_language: "fr",
  })).status, 204);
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
  const socket = f.socket(ada.cookie);
  const rejected = event(socket, "connect_error");
  socket.connect();
  await started;
  try {
    assert.equal((await f.request("POST", ada.cookie, undefined, "/session/logout")).status, 204);
  } finally {
    releaseLookup();
  }
  await rejected;
  assert.equal(socket.connected, false);
  await error(await f.request("GET", ada.cookie), 401, "UNAUTHENTICATED");
});

test("users have isolated updates, remain waiting together, and a new server has an empty queue", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const bea = await f.user("Bea");
  await f.repository.saveProfile(bea.id, {
    native_language: "fr", introduction: "", proficient: [], targets: ["en"],
  });
  const first = await f.connect(ada.cookie);
  const second = await f.connect(bea.cookie);
  const firstUpdates: QueueState[] = [];
  const secondUpdates: QueueState[] = [];
  first.on("queue.state", (state: QueueState) => firstUpdates.push(state));
  second.on("queue.state", (state: QueueState) => secondUpdates.push(state));
  for (const [user, socket, language] of [[ada, first, "fr"], [bea, second, "en"]] as const) {
    assert.equal((await f.request("POST", user.cookie, {
      connection_id: socket.id, target_language: language,
    })).status, 204);
  }
  await eventually(async () => firstUpdates.some((state) => state.status === "waiting") &&
    secondUpdates.some((state) => state.status === "waiting"));
  assert.equal((await f.state(ada.cookie)).status, "waiting");
  assert.equal((await f.state(bea.cookie)).status, "waiting");
  assert.ok(firstUpdates.every((state) => !state.entry || state.entry.user_id === ada.id));
  assert.ok(secondUpdates.every((state) => !state.entry || state.entry.user_id === bea.id));
  const fresh = await fixture(t, f.repository);
  assert.deepEqual(await fresh.state(ada.cookie), { status: "idle", entry: null });
});
