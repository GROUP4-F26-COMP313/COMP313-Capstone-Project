import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";

import { createApp } from "../src/app";

import {
  createMemoryCallSessionRepository,
} from "../src/repositories/callSession.repository";

import {
  createMemoryFriendshipRepository,
} from "../src/repositories/friendship.repository";

import {
  createMemoryRepository,
} from "../src/repositories/memory";

import type {
  FriendshipRecord,
} from "../src/repositories/friendship.repository";

import {
  COOKIE_NAME,
  signSession,
} from "../src/utils/sessionCookie";

const SECRET = "friendship-integration-test-secret";

async function fixture(
  t: TestContext,
  enableFriendships = true,
) {
  const accounts = createMemoryRepository();
  const callSessions =
    createMemoryCallSessionRepository();

  const friendships =
    createMemoryFriendshipRepository();

  const blocked = new Set<string>();

  const app = createApp({
    repository: accounts,
    callSessions,
    friendships,
    sessionSecret: SECRET,

    verifyIdToken: async () => {
      throw new Error(
        "Google sign-in is not used in friendship tests.",
      );
    },

    isBlockedBetween: enableFriendships
      ? async (a, b) =>
          blocked.has(`${a}:${b}`) ||
          blocked.has(`${b}:${a}`)
      : undefined,
  });

  const server = createServer(app);

  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );

  const baseUrl =
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) =>
          error ? reject(error) : resolve(),
        );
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
      introduction: "",
      proficient: [],
      targets: ["fr"],
    });

    return {
      id: row.id,
      cookie: signSession(row.id, null, SECRET),
    };
  }

  async function connectedCall(
    a: string,
    b: string,
  ) {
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

    return session;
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
          ? {
              Cookie: `${COOKIE_NAME}=${cookie}`,
            }
          : {}),
      },

      ...(body !== undefined
        ? { body: JSON.stringify(body) }
        : {}),
    });
  }

  return {
    accounts,
    friendships,
    callSessions,
    blocked,
    user,
    connectedCall,
    request,
  };
}

async function pendingFixture(t: TestContext) {
  const f = await fixture(t);

  const ada = await f.user("Ada");
  const ben = await f.user("Ben");
  const cara = await f.user("Cara");

  await f.connectedCall(ada.id, ben.id);

  const response = await f.request(
    "POST",
    "/friend-requests",
    ada.cookie,
    { user_id: ben.id },
  );

  assert.equal(response.status, 201);

  const pending =
    (await response.json()) as FriendshipRecord;

  return {
    ...f,
    ada,
    ben,
    cara,
    pending,
  };
}

// --------------------------------------------------
// Authentication
// --------------------------------------------------

test("friendship endpoints require an authenticated session", async (t) => {
  const { request } = await fixture(t);

  const routes = [
    ["POST", "/friend-requests"],
    ["GET", "/friend-requests"],
    ["POST", "/friend-requests/example/accept"],
    ["POST", "/friend-requests/example/decline"],
    ["GET", "/friends"],
    ["DELETE", "/friends/example"],
  ];

  for (const [method, path] of routes) {
    const response = await request(method, path);

    assert.equal(response.status, 401);
  }
});

// --------------------------------------------------
// Send friend requests
// --------------------------------------------------

test("a connected call permits an authenticated friend request", async (t) => {
  const {
    ada, ben, pending, friendships,
  } = await pendingFixture(t);

  assert.equal(pending.status, "pending");
  assert.equal(pending.requester_id, ada.id);
  assert.equal(pending.addressee_id, ben.id);
  assert.equal(pending.accepted_at, null);

  assert.deepEqual(
    await friendships.findBetween(
      ada.id,
      ben.id,
    ),
    pending,
  );
});

test("duplicate friend requests return 409", async (t) => {
  const {
    ada, ben, request,
  } = await pendingFixture(t);

  const response = await request(
    "POST",
    "/friend-requests",
    ada.cookie,
    { user_id: ben.id },
  );

  assert.equal(response.status, 409);

  const body = await response.json();

  assert.equal(body.error_code, "CONFLICT");
});

test("users without a shared connected call cannot send requests", async (t) => {
  const f = await fixture(t);

  const ada = await f.user("Ada");
  const ben = await f.user("Ben");

  const response = await f.request(
    "POST",
    "/friend-requests",
    ada.cookie,
    { user_id: ben.id },
  );

  assert.equal(response.status, 403);

  const body = await response.json();

  assert.equal(body.error_code, "NOT_A_MATCH");

  assert.equal(
    await f.friendships.findBetween(
      ada.id,
      ben.id,
    ),
    null,
  );
});

test("blocked users cannot send requests and blocking remains private", async (t) => {
  const f = await fixture(t);

  const ada = await f.user("Ada");
  const ben = await f.user("Ben");

  await f.connectedCall(ada.id, ben.id);

  f.blocked.add(`${ben.id}:${ada.id}`);

  for (const [from, to] of [
    [ada, ben],
    [ben, ada],
  ]) {
    const response = await f.request(
      "POST",
      "/friend-requests",
      from.cookie,
      { user_id: to.id },
    );

    assert.equal(response.status, 403);

    const body = await response.json();

    assert.equal(body.error_code, "UNAVAILABLE");
    assert.equal(
      body.message,
      "This user is unavailable.",
    );

    assert.equal(
      JSON.stringify(body)
        .toLowerCase()
        .includes("blocked"),
      false,
    );
  }

  assert.equal(
    await f.friendships.findBetween(
      ada.id,
      ben.id,
    ),
    null,
  );
});

test("invalid friend request bodies return 422", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");

  const response = await f.request(
    "POST",
    "/friend-requests",
    ada.cookie,
    { user_id: "invalid" },
  );

  assert.equal(response.status, 422);

  assert.equal(
    (await response.json()).error_code,
    "VALIDATION_ERROR",
  );
});

// --------------------------------------------------
// Incoming requests
// --------------------------------------------------

test("only the recipient can view an incoming request", async (t) => {
  const {
    ada, ben, cara, pending, request,
  } = await pendingFixture(t);

  const recipient = await request(
    "GET",
    "/friend-requests",
    ben.cookie,
  );

  assert.equal(recipient.status, 200);

  assert.deepEqual(
  (await recipient.json()).requests,
    [
        {
        ...pending,
        partner: {
            id: ada.id,
            display_name: "Ada",
            username: "Ada",
        },
        },
    ],
  );

  for (const person of [ada, cara]) {
    const response = await request(
      "GET",
      "/friend-requests",
      person.cookie,
    );

    assert.equal(response.status, 200);

    assert.deepEqual(
      (await response.json()).requests,
      [],
    );
  }
});

// --------------------------------------------------
// Acceptance
// --------------------------------------------------

test("only the addressee can accept a friend request", async (t) => {
  const {
    ada, ben, cara, pending, request,
  } = await pendingFixture(t);

  const path =
    `/friend-requests/${pending.id}/accept`;

  for (const person of [ada, cara]) {
    const response = await request(
      "POST",
      path,
      person.cookie,
    );

    assert.equal(response.status, 404);
  }

  const accepted = await request(
    "POST",
    path,
    ben.cookie,
  );

  assert.equal(accepted.status, 200);

  const row =
    (await accepted.json()) as FriendshipRecord;

  assert.equal(row.id, pending.id);
  assert.equal(row.status, "accepted");
  assert.ok(row.accepted_at);
});

test("a block added after sending prevents HTTP acceptance", async (t) => {
  const {
    ada, ben, pending, blocked, request,
  } = await pendingFixture(t);

  blocked.add(`${ada.id}:${ben.id}`);

  const response = await request(
    "POST",
    `/friend-requests/${pending.id}/accept`,
    ben.cookie,
  );

  assert.equal(response.status, 403);

  assert.equal(
    (await response.json()).error_code,
    "UNAVAILABLE",
  );
});

// --------------------------------------------------
// Decline requests
// --------------------------------------------------

test("only the addressee can decline a pending request", async (t) => {
  const {
    ada, ben, cara, pending,
    request, friendships,
  } = await pendingFixture(t);

  const path =
    `/friend-requests/${pending.id}/decline`;

  for (const person of [ada, cara]) {
    const response = await request(
      "POST",
      path,
      person.cookie,
    );

    assert.equal(response.status, 404);
  }

  const response = await request(
    "POST",
    path,
    ben.cookie,
  );

  assert.equal(response.status, 204);

  assert.equal(
    await friendships.findBetween(
      ada.id,
      ben.id,
    ),
    null,
  );
});

// --------------------------------------------------
// Friends list and unfriend
// --------------------------------------------------

test("accepted friends appear for both participants but not outsiders", async (t) => {
  const {
    ada, ben, cara, pending, request,
  } = await pendingFixture(t);

  const accepted = await request(
    "POST",
    `/friend-requests/${pending.id}/accept`,
    ben.cookie,
  );

  assert.equal(accepted.status, 200);

  const row = await accepted.json();

  for (const person of [ada, ben]) {
    const response = await request(
      "GET",
      "/friends",
      person.cookie,
    );

    assert.equal(response.status, 200);

    const other = person.id === ada.id ? ben : ada;
    const otherName = person.id === ada.id ? "Ben" : "Ada";

    const body = await response.json();

    assert.equal(body.current_user_id, person.id);

    assert.deepEqual(
    body.friends,
        [
            {
            ...row,
            partner: {
                id: other.id,
                display_name: otherName,
                username: otherName,
            },
            },
        ],
    );
  }

  const outsider = await request(
    "GET",
    "/friends",
    cara.cookie,
  );

  assert.equal(outsider.status, 200);

  assert.deepEqual(
    (await outsider.json()).friends,
    [],
  );
});

test("either participant can unfriend but an outsider cannot", async (t) => {
  const {
    ada, ben, cara, pending,
    request, friendships,
  } = await pendingFixture(t);

  const accepted = await request(
    "POST",
    `/friend-requests/${pending.id}/accept`,
    ben.cookie,
  );

  assert.equal(accepted.status, 200);

  const outsider = await request(
    "DELETE",
    `/friends/${ada.id}`,
    cara.cookie,
  );

  assert.equal(outsider.status, 404);

  const removed = await request(
    "DELETE",
    `/friends/${ben.id}`,
    ada.cookie,
  );

  assert.equal(removed.status, 204);

  assert.equal(
    await friendships.findBetween(
      ada.id,
      ben.id,
    ),
    null,
  );

  for (const person of [ada, ben]) {
    const response = await request(
      "GET",
      "/friends",
      person.cookie,
    );

    assert.equal(response.status, 200);

    assert.deepEqual(
      (await response.json()).friends,
      [],
    );
  }
});

// --------------------------------------------------
// FR-017 dependency safeguard
// --------------------------------------------------

test("friendship routes are disabled without a block checker", async (t) => {
  const f = await fixture(t, false);

  const ada = await f.user("Ada");
  const ben = await f.user("Ben");

  await f.connectedCall(ada.id, ben.id);

  const routes = [
    ["POST", "/friend-requests"],
    ["GET", "/friend-requests"],
    ["POST", "/friend-requests/example/accept"],
    ["POST", "/friend-requests/example/decline"],
    ["GET", "/friends"],
    ["DELETE", `/friends/${ben.id}`],
  ];

  for (const [method, path] of routes) {
    const response = await f.request(
      method,
      path,
      ada.cookie,
      method === "POST"
        ? { user_id: ben.id }
        : undefined,
    );

    assert.equal(response.status, 404);
  }

  assert.equal(
    await f.friendships.findBetween(
      ada.id,
      ben.id,
    ),
    null,
  );
});
