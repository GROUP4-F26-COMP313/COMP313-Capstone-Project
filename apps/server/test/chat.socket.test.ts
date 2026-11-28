import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { io, type Socket } from "socket.io-client";
import type { AddressInfo } from "node:net";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { Pool } from "pg";

import { createServer } from "../src/app";

import {
  createMemoryRepository,
} from "../src/repositories/memory";

import {
  createMemoryCallSessionRepository,
} from "../src/repositories/callSession.repository";

import {
  createMemoryFriendshipRepository,
} from "../src/repositories/friendship.repository";

import {
  createPostgresChatRepository,
} from "../src/repositories/chat.repository";

import {
  COOKIE_NAME,
  signSession,
} from "../src/utils/sessionCookie";

const SECRET = "chat-socket-test-secret";

const enabled =
  process.env.CHAT_SOCKET_TEST === "1";

// ========================================
// Integration Test Fixture
// ========================================

async function fixture(
  t: TestContext,
  enableChat = true,
) {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required.");
  }

  const hostname = new URL(databaseUrl).hostname;

  if (
    !["localhost", "127.0.0.1", "[::1]"].includes(hostname)
  ) {
    throw new Error(
      "Chat socket tests require a local database.",
    );
  }

  const schema =
    `chat_socket_test_${randomUUID().replace(/-/g, "")}`;

  const adminPool = new Pool({
    connectionString: databaseUrl,
  });

  const pool = new Pool({
    connectionString: databaseUrl,
    options: `-c search_path=${schema}`,
  });

  let schemaCreated = false;
  let server: ReturnType<typeof createServer> | undefined;
  const clients: Socket[] = [];

  t.after(async () => {
    try {
      try {
        clients.forEach((socket) => socket.disconnect());
        if (server?.listening) {
          const activeServer = server;
          await new Promise<void>((resolve, reject) => {
            activeServer.close((error) => error ? reject(error) : resolve());
            activeServer.closeIdleConnections();
          });
        }
      } finally {
        await pool.end();
      }

      if (schemaCreated) {
        await adminPool.query(
          `DROP SCHEMA "${schema}" CASCADE`,
        );
      }
    } finally {
      await adminPool.end();
    }
  });

  await adminPool.query(
    `CREATE SCHEMA "${schema}"`,
  );

  schemaCreated = true;

  for (const file of [
    "001_init.sql",
    "013_conversations.sql",
  ]) {
    const sql = readFileSync(
      path.join(__dirname, "..", "sql", file),
      "utf8",
    );

    await pool.query(sql);
  }

  const accounts = createMemoryRepository();

  const friendships =
    createMemoryFriendshipRepository();

  const callSessions =
    createMemoryCallSessionRepository();

  const chats =
    createPostgresChatRepository(pool);

  const blocked = new Set<string>();

  const httpServer = createServer({
    repository: accounts,
    friendships,
    callSessions,
    chats,

    sessionSecret: SECRET,

    verifyIdToken: async () => {
      throw new Error(
        "Google sign-in is not used in chat tests.",
      );
    },

    isBlockedBetween: enableChat
      ? async (a, b) =>
          blocked.has(`${a}:${b}`) ||
          blocked.has(`${b}:${a}`)
      : undefined,
  });

  server = httpServer;
  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(0, "127.0.0.1", () => {
      httpServer.off("error", reject);
      resolve();
    });
  });

  const baseUrl =
    `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;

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

    // Give the PostgreSQL chat repository the same
    // user IDs as our in-memory account repository.
    await pool.query(
      `INSERT INTO users (
         id,
         email,
         username,
         display_name,
         created_at
       )
       VALUES ($1, $2, $3, $4, NOW())`,
      [
        row.id,
        row.email,
        row.username,
        row.display_name,
      ],
    );

    return {
      id: row.id,
      cookie: signSession(row.id, null, SECRET),
    };
  }

  async function acceptFriendship(
    first: string,
    second: string,
  ) {
    const request =
      await friendships.createPending(
        first,
        second,
      );

    await friendships.acceptPending(
      request.id,
      second,
    );
  }

  function request(
    method: string,
    route: string,
    cookie?: string,
    body?: unknown,
  ) {
    return fetch(`${baseUrl}${route}`, {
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

  async function connect(cookie: string) {
    const socket = io(baseUrl, {
      autoConnect: false,
      reconnection: false,
      transports: ["websocket"],
      extraHeaders: { cookie: `${COOKIE_NAME}=${cookie}` },
    });
    clients.push(socket);
    const events: unknown[][] = [];
    socket.on("chat.changed", (...args: unknown[]) => events.push(args));
    const ready = waitForEvent(socket, "queue.state");
    socket.connect();
    await ready;
    return { socket, events };
  }

  const ada = await user("Ada");
  const bea = await user("Bea");
  const charlie = await user("Charlie");
  const outsider = await user("Outsider");

  return {
    pool,
    chats,
    friendships,
    blocked,
    request,
    acceptFriendship,
    connect,
    ada,
    bea,
    charlie,
    outsider,
  };
}

// Wait for the existing authenticated socket initialization.
function waitForEvent(socket: Socket, name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(name, received);
      socket.off("connect_error", failed);
      reject(new Error(`Timed out waiting for ${name}`));
    }, 3000);
    function received() {
      clearTimeout(timer);
      socket.off("connect_error", failed);
      resolve();
    }
    function failed(error: Error) {
      clearTimeout(timer);
      socket.off(name, received);
      reject(error);
    }
    socket.once(name, received);
    socket.once("connect_error", failed);
  });
}

async function eventually(check: () => boolean) {
  const deadline = Date.now() + 3000;
  while (!check()) {
    assert.ok(Date.now() < deadline, "Expected chat notification did not arrive.");
    await delay(20);
  }
}

async function json(response: Response, status: number) {
  assert.equal(response.status, status);
  return response.json();
}

// A notification is only an invalidation signal: no private payload.
function assertPayloadFree(...listeners: { events: unknown[][] }[]) {
  for (const listener of listeners) {
    for (const args of listener.events) assert.deepEqual(args, []);
  }
}

test("direct chat changes notify only authorized connected users and all their tabs", { skip: !enabled }, async (t) => {
  const f = await fixture(t);
  await f.acceptFriendship(f.ada.id, f.bea.id);
  const ada = await f.connect(f.ada.cookie);
  const bea = await f.connect(f.bea.cookie);
  const beaTab = await f.connect(f.bea.cookie);
  const outsider = await f.connect(f.outsider.cookie);

  const group = await json(await f.request("POST", "/chat/direct", f.ada.cookie, { friend_id: f.bea.id }), 200);
  const base = `/chat/conversations/${group.id}`;
  await eventually(() => [ada, bea, beaTab].every(x => x.events.length >= 1));

  const sent = await json(await f.request("POST", `${base}/messages`, f.ada.cookie, { content: "Private message" }), 201);
  await eventually(() => [ada, bea, beaTab].every(x => x.events.length >= 2));
  const history = await json(await f.request("GET", `${base}/messages`, f.bea.cookie), 200);
  assert.equal(history.messages[0].id, sent.id);
  await delay(150);
  assert.equal(outsider.events.length, 0);
  assertPayloadFree(ada, bea, beaTab);

  // Once blocked, rejected HTTP mutations must not publish a chat event.
  const counts = [ada, bea, beaTab].map(x => x.events.length);
  f.blocked.add(`${f.bea.id}:${f.ada.id}`);
  await json(await f.request("POST", `${base}/messages`, f.ada.cookie, { content: "Blocked" }), 403);
  await delay(150);
  assert.deepEqual([ada, bea, beaTab].map(x => x.events.length), counts);
  assert.equal(outsider.events.length, 0);
});

test("group invitations, settings and removal notify affected users without leaking later changes", { skip: !enabled }, async (t) => {
  const f = await fixture(t);
  await f.acceptFriendship(f.ada.id, f.bea.id);
  await f.acceptFriendship(f.ada.id, f.charlie.id);
  const ada = await f.connect(f.ada.cookie);
  const bea = await f.connect(f.bea.cookie);
  const charlie = await f.connect(f.charlie.cookie);
  const outsider = await f.connect(f.outsider.cookie);

  const group = await json(await f.request("POST", "/chat/groups", f.ada.cookie, { name: "Language Club", friend_ids: [f.bea.id] }), 201);
  const base = `/chat/conversations/${group.id}`;
  await eventually(() => ada.events.length >= 1 && bea.events.length >= 1);
  await delay(100);
  assert.equal(charlie.events.length, 0);

  await json(await f.request("POST", `${base}/members`, f.ada.cookie, { friend_id: f.charlie.id }), 201);
  await eventually(() => ada.events.length >= 2 && bea.events.length >= 2 && charlie.events.length >= 1);

  await json(await f.request("PATCH", `${base}/name`, f.ada.cookie, { name: "New Club" }), 200);
  await eventually(() => ada.events.length >= 3 && bea.events.length >= 3 && charlie.events.length >= 2);

  await json(await f.request("DELETE", `${base}/members/${f.charlie.id}`, f.ada.cookie), 200);
  await eventually(() => ada.events.length >= 4 && bea.events.length >= 4 && charlie.events.length >= 3);
  await delay(100);
  const removedCount = charlie.events.length;

  await json(await f.request("GET", `${base}/messages`, f.charlie.cookie), 404);
  await json(await f.request("POST", `${base}/messages`, f.charlie.cookie, { content: "Not allowed" }), 404);
  await json(await f.request("POST", `${base}/messages`, f.bea.cookie, { content: "Current members only" }), 201);
  await eventually(() => ada.events.length >= 5 && bea.events.length >= 5);
  await delay(150);
  assert.equal(charlie.events.length, removedCount);
  assert.equal(outsider.events.length, 0);
  assertPayloadFree(ada, bea, charlie);
});

test("chat notifications and HTTP routes remain disabled without the block checker", { skip: !enabled }, async (t) => {
  const f = await fixture(t, false);
  await f.acceptFriendship(f.ada.id, f.bea.id);
  const ada = await f.connect(f.ada.cookie);
  const bea = await f.connect(f.bea.cookie);
  const response = await f.request("POST", "/chat/direct", f.ada.cookie, { friend_id: f.bea.id });
  assert.equal(response.status, 404);
  await response.text();
  await delay(150);
  assert.equal(ada.events.length, 0);
  assert.equal(bea.events.length, 0);
});
