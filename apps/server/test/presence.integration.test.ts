import type { ProfileInput } from "../src/types";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { io, type Socket } from "socket.io-client";

import { createServer } from "../src/app";
import { createMemoryRepository } from "../src/repositories/memory";
import { createMemoryCallSessionRepository } from "../src/repositories/callSession.repository";
import { createMemoryFriendshipRepository } from "../src/repositories/friendship.repository";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

const SECRET = "presence-integration-test-secret";

async function fixture(t: TestContext) {
  const accounts = createMemoryRepository();
  const callSessions = createMemoryCallSessionRepository();
  const friendships = createMemoryFriendshipRepository();
  const blocked = new Set<string>();
  const sockets: Socket[] = [];

  const server = createServer({
    repository: accounts,
    callSessions,
    friendships,
    sessionSecret: SECRET,
    verifyIdToken: async () => {
      throw new Error("Google sign-in is not used.");
    },
    isBlockedBetween: async (a, b) =>
      blocked.has(`${a}:${b}`) ||
      blocked.has(`${b}:${a}`),
  });

  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );

  const baseUrl =
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  t.after(async () => {
    for (const socket of sockets) {
      socket.disconnect();
    }

    await new Promise<void>((resolve, reject) => {
      server.close((error) =>
        error ? reject(error) : resolve(),
      );
    });
  });


  async function connectQueue(cookie: string) {
    const client = io(baseUrl, {
      autoConnect: false,
      forceNew: true,
      reconnection: false,
      transports: ["websocket"],
      addTrailingSlash: false,
      extraHeaders: {
        Cookie: `${COOKIE_NAME}=${cookie}`,
      },
    });

    sockets.push(client);

    const initial = event(client, "queue.state");

    client.connect();
    await initial;

    return client;
  }


  async function user(
  name: string,
  profile: Partial<ProfileInput> = {},
    ) {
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
      ...profile,
    });

    return {
      id: row.id,
      cookie: signSession(row.id, null, SECRET),
    };
  }


  async function previousCall(a: string, b: string) {
    const session = await callSessions.create({
      kind: "queue",
      startedAt: new Date().toISOString(),
      participants: [
        { userId: a, queuedAt: null },
        { userId: b, queuedAt: null },
      ],
    });

    await callSessions.markConnected(
      session.id,
      "direct",
    );

    await callSessions.finish(
      session.id,
      new Date().toISOString(),
      false,
    );

    return session.id;
  }


  function request(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(cookie
          ? { Cookie: `${COOKIE_NAME}=${cookie}` }
          : {}),
      },
      ...(body !== undefined
        ? { body: JSON.stringify(body) }
        : {}),
    });
  }

  function socket(cookie?: string) {
    const client = io(`${baseUrl}/presence`, {
      autoConnect: false,
      forceNew: true,
      reconnection: false,
      transports: ["websocket"],
      addTrailingSlash: false,
      extraHeaders: cookie
        ? { Cookie: `${COOKIE_NAME}=${cookie}` }
        : {},
    });

    sockets.push(client);
    return client;
  }

  async function connect(cookie: string) {
    const client = socket(cookie);

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("Presence connection timed out."));
      }, 3000);

      client.once("connect", () => {
        clearTimeout(timer);
        resolve();
      });

      client.once("connect_error", (error) => {
        clearTimeout(timer);
        reject(error);
      });

      client.connect();
    });

    return client;
  }

  async function status(
    viewerCookie: string,
    targetId: string,
  ) {
    const response = await request(
      "GET",
      `/presence/${targetId}`,
      viewerCookie,
    );

    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("cache-control"),
      "no-store",
    );

    const body = await response.json();

    assert.equal(body.user_id, targetId);
    return body.status;
  }

  async function expectStatus(
    viewerCookie: string,
    targetId: string,
    expected: string,
  ) {
    const deadline = Date.now() + 3000;

    while (true) {
      const actual = await status(
        viewerCookie,
        targetId,
      );

      if (actual === expected) return;

      if (Date.now() >= deadline) {
        assert.equal(actual, expected);
      }

      await new Promise((resolve) =>
        setTimeout(resolve, 25),
      );
    }
  }


  return {
    user,
    previousCall,
    request,
    socket,
    connect,
    connectQueue,
    status,
    expectStatus,
    blocked,
    friendships,
    callSessions,
    accounts,
  };
}

// Authentication

test("presence endpoint requires authentication", async (t) => {
  const f = await fixture(t);
  const bob = await f.user("Bob");

  const response = await f.request(
    "GET",
    `/presence/${bob.id}`,
  );

  assert.equal(response.status, 401);
});

test("presence socket rejects unauthenticated users", async (t) => {
  const f = await fixture(t);
  const client = f.socket();

  const error = await new Promise<Error>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Expected authentication rejection."));
    }, 3000);

    client.once("connect_error", (error) => {
      clearTimeout(timer);
      resolve(error);
    });

    client.once("connect", () => {
      clearTimeout(timer);
      reject(new Error("Unauthenticated socket connected."));
    });

    client.connect();
  });

  assert.match(error.message, /Sign in required/i);
  assert.equal(client.connected, false);
});

test("presence endpoint rejects invalid user IDs", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");

  const response = await f.request(
    "GET",
    "/presence/invalid-id",
    alice.cookie,
  );

  assert.equal(response.status, 422);
});

// Relationships and activity

test("previous partners can see online activity", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");

  await f.previousCall(alice.id, bob.id);
  await f.connect(bob.cookie);

  assert.equal(
    await f.status(alice.cookie, bob.id),
    "online",
  );
});

test("accepted friends can see online activity", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");

  const pending = await f.friendships.createPending(
    alice.id,
    bob.id,
  );

  const accepted = await f.friendships.acceptPending(
    pending.id,
    bob.id,
  );

  assert.ok(accepted);

  await f.connect(bob.cookie);

  assert.equal(
    await f.status(alice.cookie, bob.id),
    "online",
  );
});

test("unrelated users cannot see online activity", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");

  await f.connect(bob.cookie);

  assert.equal(
    await f.status(alice.cookie, bob.id),
    "offline",
  );
});

test("blocking in either direction hides activity", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");

  await f.previousCall(alice.id, bob.id);
  await f.connect(alice.cookie);
  await f.connect(bob.cookie);

  assert.equal(
    await f.status(alice.cookie, bob.id),
    "online",
  );

  f.blocked.add(`${alice.id}:${bob.id}`);

  assert.equal(
    await f.status(alice.cookie, bob.id),
    "offline",
  );

  assert.equal(
    await f.status(bob.cookie, alice.id),
    "offline",
  );
});

// Connection lifecycle

test("multiple tabs preserve online status until the last disconnect", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");

  await f.previousCall(alice.id, bob.id);

  const first = await f.connect(bob.cookie);
  const second = await f.connect(bob.cookie);

  assert.equal(
    await f.status(alice.cookie, bob.id),
    "online",
  );

  first.disconnect();

  assert.equal(
    await f.status(alice.cookie, bob.id),
    "online",
  );

  second.disconnect();

  await f.expectStatus(
    alice.cookie,
    bob.id,
    "offline",
  );
});

test("logout disconnects presence and clears online status", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");

  await f.previousCall(alice.id, bob.id);
  const client = await f.connect(bob.cookie);

  assert.equal(
    await f.status(alice.cookie, bob.id),
    "online",
  );

  const disconnected = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Logout did not disconnect presence."));
    }, 3000);

    client.once("disconnect", () => {
      clearTimeout(timer);
      resolve();
    });
  });

  const response = await f.request(
    "POST",
    "/session/logout",
    bob.cookie,
  );

  assert.equal(response.status, 204);
  await disconnected;

  await f.expectStatus(
    alice.cookie,
    bob.id,
    "offline",
  );

  const replay = await f.request(
    "GET",
    `/presence/${alice.id}`,
    bob.cookie,
  );

  assert.equal(replay.status, 401);
});

function event<T = unknown>(client: Socket, name: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off(name, receive);
      reject(new Error(`Timed out waiting for ${name}`));
    }, 3000);
    function receive(value: T) {
      clearTimeout(timer);
      resolve(value);
    }
    client.once(name, receive);
  });
}

async function action(client: Socket, name: string, payload: object) {
  assert.deepEqual(await client.timeout(3000).emitWithAck(name, payload), { ok: true });
}

test("connected calls mark participants busy until hangup", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob", { native_language: "fr", targets: ["en"] });
  const observer = await f.user("Observer");
  const stranger = await f.user("Stranger");
  const aliceSessionId = await f.previousCall(observer.id, alice.id);
  const bobSessionId = await f.previousCall(observer.id, bob.id);
  await f.connect(alice.cookie);
  await f.connect(bob.cookie);
  const first = await f.connectQueue(alice.cookie);
  const second = await f.connectQueue(bob.cookie);
  assert.equal(await f.status(observer.cookie, alice.id), "online");
  const matched = event<{ id: string }>(first, "match.ready");
  assert.equal((await f.request("POST", "/queue", alice.cookie, {
    connection_id: first.id, target_languages: ["fr"],
  })).status, 204);
  assert.equal((await f.request("POST", "/queue", bob.cookie, {
    connection_id: second.id, target_languages: ["en"],
  })).status, 204);
  const matchId = (await matched).id;
  assert.equal(await f.status(observer.cookie, alice.id), "online");
  const starts = [event(first, "call.start"), event(second, "call.start")];
  await action(first, "call.ready", { match_id: matchId });
  await action(second, "call.ready", { match_id: matchId });
  await Promise.all(starts);
  await action(first, "call.connection", { match_id: matchId, connected: true });
  await action(second, "call.connection", { match_id: matchId, connected: true });
  await f.expectStatus(observer.cookie, alice.id, "busy");
  await f.expectStatus(observer.cookie, bob.id, "busy");
  for (const sessionId of [aliceSessionId, bobSessionId]) {
  const response = await f.request(
        "GET",
        `/presence/session/${sessionId}`,
        observer.cookie,
    );

    assert.equal(response.status, 200);

    assert.deepEqual(await response.json(), {
        session_id: sessionId,
        status: "busy",
    });
  }
  assert.equal(await f.status(stranger.cookie, alice.id), "offline");
  f.blocked.add(`${alice.id}:${observer.id}`);
  assert.equal(await f.status(observer.cookie, alice.id), "offline");
  f.blocked.clear();
  await action(first, "call.hangup", { match_id: matchId });
  await f.expectStatus(observer.cookie, alice.id, "online");
  await f.expectStatus(observer.cookie, bob.id, "online");

    for (const sessionId of [aliceSessionId, bobSessionId]) {
    const response = await f.request(
        "GET",
        `/presence/session/${sessionId}`,
        observer.cookie,
    );

    assert.equal(response.status, 200);

    assert.deepEqual(await response.json(), {
        session_id: sessionId,
        status: "online",
    });
    }
});

test("presence returns online after reconnecting", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");
  await f.previousCall(alice.id, bob.id);
  const first = await f.connect(bob.cookie);
  await f.expectStatus(alice.cookie, bob.id, "online");
  first.disconnect();
  await f.expectStatus(alice.cookie, bob.id, "offline");
  await f.connect(bob.cookie);
  await f.expectStatus(alice.cookie, bob.id, "online");
});


// Session-based activity and partner privacy

test("session presence requires authentication", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");

  const sessionId = await f.previousCall(alice.id, bob.id);

  const response = await f.request(
    "GET",
    `/presence/session/${sessionId}`,
  );

  assert.equal(response.status, 401);
});

test("session presence rejects invalid session IDs", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");

  const response = await f.request(
    "GET",
    "/presence/session/invalid-id",
    alice.cookie,
  );

  assert.equal(response.status, 422);
});

test("previous partners can see activity without exposing private IDs", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");

  const sessionId = await f.previousCall(alice.id, bob.id);

  await f.connect(bob.cookie);

  const response = await f.request(
    "GET",
    `/presence/session/${sessionId}`,
    alice.cookie,
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");

  const body = await response.json();

  assert.deepEqual(body, {
    session_id: sessionId,
    status: "online",
  });

  assert.ok(!JSON.stringify(body).includes(bob.id));
});

test("non-participants cannot see session activity", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");
  const stranger = await f.user("Stranger");

  const sessionId = await f.previousCall(alice.id, bob.id);

  await f.connect(alice.cookie);
  await f.connect(bob.cookie);

  const response = await f.request(
    "GET",
    `/presence/session/${sessionId}`,
    stranger.cookie,
  );

  assert.equal(response.status, 200);

  assert.deepEqual(await response.json(), {
    session_id: sessionId,
    status: "offline",
  });
});

test("session presence respects blocking in both directions", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");

  const sessionId = await f.previousCall(alice.id, bob.id);

  await f.connect(alice.cookie);
  await f.connect(bob.cookie);

  f.blocked.add(`${alice.id}:${bob.id}`);

  for (const viewer of [alice, bob]) {
    const response = await f.request(
      "GET",
      `/presence/session/${sessionId}`,
      viewer.cookie,
    );

    assert.equal(response.status, 200);

    assert.deepEqual(await response.json(), {
      session_id: sessionId,
      status: "offline",
    });
  }
});

test("session presence returns offline for disconnected partners", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");

  const sessionId = await f.previousCall(alice.id, bob.id);

  const response = await f.request(
    "GET",
    `/presence/session/${sessionId}`,
    alice.cookie,
  );

  assert.equal(response.status, 200);

  assert.deepEqual(await response.json(), {
    session_id: sessionId,
    status: "offline",
  });
});

test("nonexistent sessions return offline activity", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");

  const sessionId = "00000000-0000-4000-8000-000000000001";

  const response = await f.request(
    "GET",
    `/presence/session/${sessionId}`,
    alice.cookie,
  );

  assert.equal(response.status, 200);

  assert.deepEqual(await response.json(), {
    session_id: sessionId,
    status: "offline",
  });
});


test("unfinished sessions cannot expose partner activity", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");

  // Establish an existing relationship.
  await f.previousCall(alice.id, bob.id);
  await f.connect(bob.cookie);

  const session = await f.callSessions.create({
    kind: "queue",
    startedAt: new Date().toISOString(),
    participants: [
      { userId: alice.id, queuedAt: null },
      { userId: bob.id, queuedAt: null },
    ],
  });

  assert.equal(await f.status(alice.cookie, bob.id), "online");

  const response = await f.request(
    "GET",
    `/presence/session/${session.id}`,
    alice.cookie,
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    session_id: session.id,
    status: "offline",
  });
});

test("group sessions cannot expose ambiguous partner activity", async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");
  const charlie = await f.user("Charlie");

  await f.previousCall(alice.id, bob.id);
  await f.connect(bob.cookie);
  await f.connect(charlie.cookie);

  const session = await f.callSessions.create({
    kind: "group",
    startedAt: new Date().toISOString(),
    participants: [
      { userId: alice.id, queuedAt: null },
      { userId: bob.id, queuedAt: null },
      { userId: charlie.id, queuedAt: null },
    ],
  });

  await f.callSessions.markConnected(session.id, "direct");

  await f.callSessions.finish(
    session.id,
    new Date().toISOString(),
    false,
  );

  assert.equal(await f.status(alice.cookie, bob.id), "online");

  const response = await f.request(
    "GET",
    `/presence/session/${session.id}`,
    alice.cookie,
  );

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    session_id: session.id,
    status: "offline",
  });
});


test("logout rejects presence authentication already in flight", { timeout: 5000 }, async (t) => {
  const f = await fixture(t);
  const alice = await f.user("Alice");
  const bob = await f.user("Bob");

  await f.previousCall(alice.id, bob.id);

  let releaseLookup!: () => void;
  let lookupStarted!: () => void;

  const release = new Promise<void>((resolve) => {
    releaseLookup = resolve;
  });

  const started = new Promise<void>((resolve) => {
    lookupStarted = resolve;
  });

  const loadAccount = f.accounts.getByUserId;
  let delayFirstLookup = true;

  f.accounts.getByUserId = async (id) => {
    if (id === bob.id && delayFirstLookup) {
      delayFirstLookup = false;
      lookupStarted();
      await release;
    }

    return loadAccount(id);
  };

  const client = f.socket(bob.cookie);
  const rejected = event(client, "connect_error");

  client.connect();

  await started;

  try {
    const response = await f.request(
      "POST",
      "/session/logout",
      bob.cookie,
    );

    assert.equal(response.status, 204);
  } finally {
    releaseLookup();
  }

  await rejected;

  assert.equal(client.connected, false);

  await f.expectStatus(
    alice.cookie,
    bob.id,
    "offline",
  );

  const replay = await f.request(
    "GET",
    `/presence/${alice.id}`,
    bob.cookie,
  );

  assert.equal(replay.status, 401);
});
