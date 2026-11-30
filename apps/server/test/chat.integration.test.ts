import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { Pool } from "pg";

import { createApp } from "../src/app";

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

const SECRET = "chat-integration-test-secret";

const enabled =
  process.env.CHAT_API_TEST === "1";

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
      "Chat API tests require a local database.",
    );
  }

  const schema =
    `chat_api_test_${randomUUID().replace(/-/g, "")}`;

  const adminPool = new Pool({
    connectionString: databaseUrl,
  });

  const pool = new Pool({
    connectionString: databaseUrl,
    options: `-c search_path=${schema}`,
  });

  let schemaCreated = false;

  t.after(async () => {
    try {
      await pool.end();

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
    "014_conversations.sql",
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

  const app = createApp({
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

  const server = createServer(app);

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  t.after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) =>
        error ? reject(error) : resolve(),
      );
    });
  });

  const baseUrl =
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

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
    ada,
    bea,
    charlie,
    outsider,
  };
}

// ========================================
// Authentication
// ========================================

test(
  "all chat endpoints require an authenticated session",
  { skip: !enabled },
  async (t) => {
    const f = await fixture(t);

    const base =
      `/chat/conversations/${randomUUID()}`;

    const memberId = randomUUID();

    const routes = [
      ["GET", "/chat/conversations"],
      ["POST", "/chat/direct"],
      ["POST", "/chat/groups"],
      ["GET", base],
      ["GET", `${base}/messages`],
      ["POST", `${base}/messages`],
      ["POST", `${base}/members`],
      ["DELETE", `${base}/members/${memberId}`],
      ["PATCH", `${base}/members/${memberId}/promote`],
      ["PATCH", `${base}/name`],
      ["PATCH", `${base}/picture`],
      ["PATCH", `${base}/retention`],
    ];

    for (const [method, route] of routes) {
      const response = await f.request(
        method,
        route,
      );

      assert.equal(
        response.status,
        401,
        `${method} ${route} must require authentication`,
      );

      await response.json();
    }
  },
);

// ========================================
// Direct Messaging
// ========================================

test(
  "accepted friends can open chats and exchange messages through HTTP",
  { skip: !enabled },
  async (t) => {
    const f = await fixture(t);

    await f.acceptFriendship(
      f.ada.id,
      f.bea.id,
    );

    const opened = await f.request(
      "POST",
      "/chat/direct",
      f.ada.cookie,
      { friend_id: f.bea.id },
    );

    assert.equal(opened.status, 200);

    const conversation = await opened.json();

    assert.equal(conversation.type, "direct");

    const base =
      `/chat/conversations/${conversation.id}`;

    // The other participant opens the same conversation.
    const reopened = await f.request(
      "POST",
      "/chat/direct",
      f.bea.cookie,
      { friend_id: f.ada.id },
    );

    assert.equal(reopened.status, 200);

    assert.equal(
      (await reopened.json()).id,
      conversation.id,
    );

    const details = await f.request(
      "GET",
      base,
      f.ada.cookie,
    );

    assert.equal(details.status, 200);

    const data = await details.json();

    assert.equal(data.members.length, 2);
    assert.equal(
      data.current_member.user_id,
      f.ada.id,
    );

    // The sender must come from the session,
    // not from a client-supplied sender ID.
    const sent = await f.request(
      "POST",
      `${base}/messages`,
      f.ada.cookie,
      {
        content: "Hello Bea!",
        sender_id: f.outsider.id,
      },
    );

    assert.equal(sent.status, 201);

    const message = await sent.json();

    assert.equal(message.sender_id, f.ada.id);
    assert.equal(message.content, "Hello Bea!");

    const history = await f.request(
      "GET",
      `${base}/messages`,
      f.bea.cookie,
    );

    assert.equal(history.status, 200);

    const result = await history.json();

    assert.equal(result.messages.length, 1);
    assert.equal(result.messages[0].id, message.id);

    const listing = await f.request(
      "GET",
      "/chat/conversations",
      f.bea.cookie,
    );

    assert.equal(listing.status, 200);

    const listed = await listing.json();

    assert.equal(
      listed.current_user_id,
      f.bea.id,
    );

    assert.equal(listed.conversations.length, 1);

    assert.equal(
      listed.conversations[0].id,
      conversation.id,
    );
  },
);

test(
  "private chat endpoints reject non-friends, outsiders and blocked users",
  { skip: !enabled },
  async (t) => {
    const f = await fixture(t);

    const rejected = await f.request(
      "POST",
      "/chat/direct",
      f.ada.cookie,
      { friend_id: f.bea.id },
    );

    assert.equal(rejected.status, 403);

    assert.equal(
      (await rejected.json()).error_code,
      "UNAVAILABLE",
    );

    await f.acceptFriendship(
      f.ada.id,
      f.bea.id,
    );

    const opened = await f.request(
      "POST",
      "/chat/direct",
      f.ada.cookie,
      { friend_id: f.bea.id },
    );

    assert.equal(opened.status, 200);

    const conversation = await opened.json();

    const base =
      `/chat/conversations/${conversation.id}`;

    const outsider = await f.request(
      "GET",
      `${base}/messages`,
      f.outsider.cookie,
    );

    assert.equal(outsider.status, 404);

    await outsider.json();

    f.blocked.add(
      `${f.bea.id}:${f.ada.id}`,
    );

    const blocked = await f.request(
      "POST",
      `${base}/messages`,
      f.ada.cookie,
      { content: "Blocked message" },
    );

    assert.equal(blocked.status, 403);

    assert.equal(
      (await blocked.json()).error_code,
      "UNAVAILABLE",
    );

    assert.deepEqual(
      await f.chats.listMessages(
        conversation.id,
        f.ada.id,
      ),
      [],
    );
  },
);

// ========================================
// Blocking Dependency
// ========================================

test(
  "chat routes remain disabled without the blocking dependency",
  { skip: !enabled },
  async (t) => {
    const f = await fixture(t, false);

    await f.acceptFriendship(
      f.ada.id,
      f.bea.id,
    );

    const response = await f.request(
      "POST",
      "/chat/direct",
      f.ada.cookie,
      { friend_id: f.bea.id },
    );

    assert.equal(response.status, 404);

    await response.text();

    assert.deepEqual(
      await f.chats.listConversations(f.ada.id),
      [],
    );
  },
);

// ========================================
// Group Creation and Messaging
// ========================================

test(
  "accepted friends can create and use group chats through HTTP",
  { skip: !enabled },
  async (t) => {
    const f = await fixture(t);

    await f.acceptFriendship(f.ada.id, f.bea.id);
    await f.acceptFriendship(f.ada.id, f.charlie.id);

    // Non-friends cannot be invited.
    const rejected = await f.request(
      "POST",
      "/chat/groups",
      f.ada.cookie,
      {
        name: "Language Club",
        friend_ids: [f.bea.id, f.outsider.id],
      },
    );

    assert.equal(rejected.status, 403);

    const created = await f.request(
      "POST",
      "/chat/groups",
      f.ada.cookie,
      {
        name: "Language Club",
        friend_ids: [f.bea.id, f.charlie.id],
      },
    );

    assert.equal(created.status, 201);

    const group = await created.json();
    assert.equal(group.type, "group");
    assert.equal(group.name, "Language Club");

    const base = `/chat/conversations/${group.id}`;

    const details = await f.request(
      "GET",
      base,
      f.ada.cookie,
    );

    assert.equal(details.status, 200);

    const data = await details.json();

    assert.equal(data.members.length, 3);
    assert.equal(data.current_member.role, "admin");

    const sent = await f.request(
      "POST",
      `${base}/messages`,
      f.bea.cookie,
      { content: "Hello everyone!" },
    );

    assert.equal(sent.status, 201);

    const message = await sent.json();
    assert.equal(message.sender_id, f.bea.id);

    const history = await f.request(
      "GET",
      `${base}/messages`,
      f.charlie.cookie,
    );

    assert.equal(history.status, 200);

    const result = await history.json();

    assert.equal(result.messages.length, 1);
    assert.equal(result.messages[0].id, message.id);

    const outsider = await f.request(
      "GET",
      base,
      f.outsider.cookie,
    );

    assert.equal(outsider.status, 404);
  },
);

// ========================================
// Group Administration
// ========================================

test(
  "group administration endpoints enforce permissions",
  { skip: !enabled },
  async (t) => {
    const f = await fixture(t);

    await f.acceptFriendship(f.ada.id, f.bea.id);
    await f.acceptFriendship(f.ada.id, f.charlie.id);

    const created = await f.request(
      "POST",
      "/chat/groups",
      f.ada.cookie,
      {
        name: "Study Group",
        friend_ids: [f.bea.id],
      },
    );

    assert.equal(created.status, 201);

    const group = await created.json();
    const base = `/chat/conversations/${group.id}`;

    // Regular members cannot invite others.
    const unauthorized = await f.request(
      "POST",
      `${base}/members`,
      f.bea.cookie,
      { friend_id: f.charlie.id },
    );

    assert.equal(unauthorized.status, 403);

    // Administrators can add accepted friends.
    const added = await f.request(
      "POST",
      `${base}/members`,
      f.ada.cookie,
      { friend_id: f.charlie.id },
    );

    assert.equal(added.status, 201);

    // Duplicate invitations are rejected.
    const duplicate = await f.request(
      "POST",
      `${base}/members`,
      f.ada.cookie,
      { friend_id: f.charlie.id },
    );

    assert.equal(duplicate.status, 409);

    // Regular members cannot promote themselves.
    const deniedPromotion = await f.request(
      "PATCH",
      `${base}/members/${f.bea.id}/promote`,
      f.bea.cookie,
    );

    assert.equal(deniedPromotion.status, 403);

    const promoted = await f.request(
      "PATCH",
      `${base}/members/${f.bea.id}/promote`,
      f.ada.cookie,
    );

    assert.equal(promoted.status, 200);

    const details = await f.request(
      "GET",
      base,
      f.bea.cookie,
    );

    assert.equal(details.status, 200);

    assert.equal(
      (await details.json()).current_member.role,
      "admin",
    );

    // Newly promoted admins have equal privileges.
    const removed = await f.request(
      "DELETE",
      `${base}/members/${f.charlie.id}`,
      f.bea.cookie,
    );

    assert.equal(removed.status, 200);

    // Removed members can no longer access the chat.
    const history = await f.request(
      "GET",
      `${base}/messages`,
      f.charlie.cookie,
    );

    assert.equal(history.status, 404);

    const sent = await f.request(
      "POST",
      `${base}/messages`,
      f.charlie.cookie,
      { content: "Unauthorized message" },
    );

    assert.equal(sent.status, 404);

    const listing = await f.request(
      "GET",
      "/chat/conversations",
      f.charlie.cookie,
    );

    assert.equal(listing.status, 200);

    assert.deepEqual(
      (await listing.json()).conversations,
      [],
    );
  },
);

// ========================================
// Group Customization
// ========================================

test(
  "group administrators can update group names and pictures",
  { skip: !enabled },
  async (t) => {
    const f = await fixture(t);

    await f.acceptFriendship(f.ada.id, f.bea.id);

    const created = await f.request(
      "POST",
      "/chat/groups",
      f.ada.cookie,
      {
        name: "Original Name",
        friend_ids: [f.bea.id],
      },
    );

    assert.equal(created.status, 201);

    const group = await created.json();
    const base = `/chat/conversations/${group.id}`;

    const picture =
      "https://example.com/group-picture.png";

    const deniedName = await f.request(
      "PATCH",
      `${base}/name`,
      f.bea.cookie,
      { name: "Unauthorized Name" },
    );

    assert.equal(deniedName.status, 403);

    const deniedPicture = await f.request(
      "PATCH",
      `${base}/picture`,
      f.bea.cookie,
      { avatar_url: picture },
    );

    assert.equal(deniedPicture.status, 403);

    const invalidName = await f.request(
      "PATCH",
      `${base}/name`,
      f.ada.cookie,
      { name: "" },
    );

    assert.equal(invalidName.status, 422);

    const invalidPicture = await f.request(
      "PATCH",
      `${base}/picture`,
      f.ada.cookie,
      { avatar_url: "javascript:alert(1)" },
    );

    assert.equal(invalidPicture.status, 422);

    const renamed = await f.request(
      "PATCH",
      `${base}/name`,
      f.ada.cookie,
      { name: "New Language Club" },
    );

    assert.equal(renamed.status, 200);

    const updatedPicture = await f.request(
      "PATCH",
      `${base}/picture`,
      f.ada.cookie,
      { avatar_url: picture },
    );

    assert.equal(updatedPicture.status, 200);

    // Other members see the updated metadata.
    const details = await f.request(
      "GET",
      base,
      f.bea.cookie,
    );

    assert.equal(details.status, 200);

    const data = await details.json();

    assert.equal(
      data.conversation.name,
      "New Language Club",
    );

    assert.equal(
      data.conversation.avatar_url,
      picture,
    );
  },
);

// ========================================
// Ephemeral Messaging
// ========================================

test(
  "retention settings and expired message filtering work through HTTP",
  { skip: !enabled },
  async (t) => {
    const f = await fixture(t);

    await f.acceptFriendship(f.ada.id, f.bea.id);

    const created = await f.request(
      "POST",
      "/chat/groups",
      f.ada.cookie,
      {
        name: "Ephemeral Group",
        friend_ids: [f.bea.id],
      },
    );

    assert.equal(created.status, 201);

    const group = await created.json();
    const base = `/chat/conversations/${group.id}`;

    assert.equal(group.retention_seconds, 604800);

    const denied = await f.request(
      "PATCH",
      `${base}/retention`,
      f.bea.cookie,
      { retention_seconds: 3600 },
    );

    assert.equal(denied.status, 403);

    const invalid = await f.request(
      "PATCH",
      `${base}/retention`,
      f.ada.cookie,
      { retention_seconds: 123 },
    );

    assert.equal(invalid.status, 422);

    const updated = await f.request(
      "PATCH",
      `${base}/retention`,
      f.ada.cookie,
      { retention_seconds: 3600 },
    );

    assert.equal(updated.status, 200);

    const sent = await f.request(
      "POST",
      `${base}/messages`,
      f.bea.cookie,
      { content: "This message expires in one hour." },
    );

    assert.equal(sent.status, 201);

    const message = await sent.json();

    assert.equal(
      Date.parse(message.expires_at) -
        Date.parse(message.created_at),
      3600 * 1000,
    );

    // Simulate expiration inside the isolated test schema.
    await f.pool.query(
      `UPDATE messages
       SET created_at = NOW() - INTERVAL '2 hours',
           expires_at = NOW() - INTERVAL '1 hour'
       WHERE id = $1`,
      [message.id],
    );

    const history = await f.request(
      "GET",
      `${base}/messages`,
      f.ada.cookie,
    );

    assert.equal(history.status, 200);

    assert.deepEqual(
      (await history.json()).messages,
      [],
    );

    // Cleanup removes expired records.
    assert.equal(
      await f.chats.deleteExpiredMessages(),
      1,
    );

    const remaining = await f.pool.query(
      `SELECT id FROM messages WHERE id = $1`,
      [message.id],
    );

    assert.equal(remaining.rows.length, 0);
  },
);
