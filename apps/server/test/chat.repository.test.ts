import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { Pool } from "pg";

import {
  createPostgresChatRepository,
  DEFAULT_RETENTION_SECONDS,
} from "../src/repositories/chat.repository";

const enabled =
  process.env.CHAT_REPOSITORY_TEST === "1";

async function fixture(t: TestContext) {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required.");
  }

  // Protect against accidentally testing a remote database.
  const hostname = new URL(databaseUrl).hostname;

  if (!["localhost", "127.0.0.1", "[::1]"].includes(hostname)) {
    throw new Error(
      "Chat repository tests require a local database.",
    );
  }

  const schema =
    `chat_test_${randomUUID().replace(/-/g, "")}`;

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

  await adminPool.query(`CREATE SCHEMA "${schema}"`);
  schemaCreated = true;

  // Apply only the migrations needed by these tests.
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

  const repository = createPostgresChatRepository(pool);

  async function user(name: string) {
    const id = randomUUID();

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
        id,
        `${name.toLowerCase()}@example.com`,
        name,
        name,
      ],
    );

    return id;
  }

  const ada = await user("Ada");
  const bea = await user("Bea");
  const charlie = await user("Charlie");
  const outsider = await user("Outsider");

  return {
    pool,
    repository,
    ada,
    bea,
    charlie,
    outsider,
  };
}

// ========================================
// Direct Conversations
// ========================================

test(
  "direct conversations contain exactly two members",
  { skip: !enabled },
  async (t) => {
    const { repository, ada, bea } = await fixture(t);

    const conversation =
      await repository.getOrCreateDirectConversation(
        ada,
        bea,
      );

    assert.equal(conversation.type, "direct");

    assert.equal(
      conversation.retention_seconds,
      DEFAULT_RETENTION_SECONDS,
    );

    const members = await repository.listMembers(
      conversation.id,
    );

    assert.equal(members.length, 2);

    assert.deepEqual(
      members.map((member) => member.user_id).sort(),
      [ada, bea].sort(),
    );

    assert.ok(
      members.every((member) => member.role === "member"),
    );
  },
);

test(
  "concurrent direct conversation requests reuse the same chat",
  { skip: !enabled },
  async (t) => {
    const { repository, ada, bea } = await fixture(t);

    const [first, second] = await Promise.all([
      repository.getOrCreateDirectConversation(ada, bea),
      repository.getOrCreateDirectConversation(bea, ada),
    ]);

    assert.equal(first.id, second.id);

    const conversations =
      await repository.listConversations(ada);

    assert.equal(conversations.length, 1);
  },
);

// ========================================
// Group Conversations
// ========================================

test(
  "group creator becomes admin and invited users become members",
  { skip: !enabled },
  async (t) => {
    const { repository, ada, bea, charlie } = await fixture(t);

    const group = await repository.createGroupConversation(
      ada,
      "Language Club",
      [bea, charlie, bea],
    );

    assert.equal(group.type, "group");
    assert.equal(group.name, "Language Club");
    assert.equal(group.created_by, ada);

    const members = await repository.listMembers(group.id);

    assert.equal(members.length, 3);

    const owner = await repository.findMember(group.id, ada);
    const invited = await repository.findMember(group.id, bea);

    assert.equal(owner?.role, "admin");
    assert.equal(invited?.role, "member");
  },
);

// ========================================
// Messaging
// ========================================

test(
  "members can send and retrieve messages in chronological order",
  { skip: !enabled },
  async (t) => {
    const { repository, ada, bea } = await fixture(t);

    const conversation =
      await repository.getOrCreateDirectConversation(ada, bea);

    const first = await repository.insertMessage(
      conversation.id,
      ada,
      "Hello Bea!",
    );

    const second = await repository.insertMessage(
      conversation.id,
      bea,
      "Hello Ada!",
    );

    assert.ok(first);
    assert.ok(second);

    const messages = await repository.listMessages(
      conversation.id,
      ada,
    );

    assert.equal(messages.length, 2);

    assert.deepEqual(
      messages.map((message) => message.content),
      ["Hello Bea!", "Hello Ada!"],
    );

    assert.equal(messages[0].sender_id, ada);
    assert.equal(messages[1].sender_id, bea);
  },
);

test(
  "outsiders cannot send or retrieve conversation messages",
  { skip: !enabled },
  async (t) => {
    const { repository, ada, bea, outsider } = await fixture(t);

    const conversation =
      await repository.getOrCreateDirectConversation(ada, bea);

    await repository.insertMessage(
      conversation.id,
      ada,
      "Private message",
    );

    const unauthorized = await repository.insertMessage(
      conversation.id,
      outsider,
      "Unauthorized message",
    );

    assert.equal(unauthorized, null);

    const messages = await repository.listMessages(
      conversation.id,
      outsider,
    );

    assert.equal(messages.length, 0);
  },
);

// ========================================
// Group Membership
// ========================================

test(
  "only group administrators can add members",
  { skip: !enabled },
  async (t) => {
    const { repository, ada, bea, charlie, outsider } =
      await fixture(t);

    const group = await repository.createGroupConversation(
      ada,
      "Study Group",
      [bea],
    );

    assert.equal(
      await repository.addGroupMember(group.id, bea, charlie),
      false,
    );

    assert.equal(
      await repository.addGroupMember(group.id, outsider, charlie),
      false,
    );

    assert.equal(
      await repository.addGroupMember(group.id, ada, charlie),
      true,
    );

    assert.equal(
      await repository.addGroupMember(group.id, ada, charlie),
      false,
    );

    const members = await repository.listMembers(group.id);

    assert.equal(members.length, 3);
  },
);

test(
  "removed members lose access to group messages",
  { skip: !enabled },
  async (t) => {
    const { repository, ada, bea, charlie } = await fixture(t);

    const group = await repository.createGroupConversation(
      ada,
      "Private Group",
      [bea, charlie],
    );

    await repository.insertMessage(
      group.id,
      ada,
      "Welcome everyone!",
    );

    assert.equal(
      await repository.removeGroupMember(group.id, bea, charlie),
      false,
    );

    assert.equal(
      await repository.removeGroupMember(group.id, ada, charlie),
      true,
    );

    assert.equal(
      await repository.findMember(group.id, charlie),
      null,
    );

    assert.equal(
      await repository.insertMessage(
        group.id,
        charlie,
        "Can I still send messages?",
      ),
      null,
    );

    assert.deepEqual(
      await repository.listMessages(group.id, charlie),
      [],
    );
  },
);

// ========================================
// Group Administration
// ========================================

test(
  "only administrators can promote existing group members",
  { skip: !enabled },
  async (t) => {
    const { repository, ada, bea, charlie, outsider } =
      await fixture(t);

    const group = await repository.createGroupConversation(
      ada,
      "Language Club",
      [bea, charlie],
    );

    assert.equal(
      await repository.promoteGroupMember(group.id, bea, charlie),
      false,
    );

    assert.equal(
      await repository.promoteGroupMember(group.id, ada, outsider),
      false,
    );

    assert.equal(
      await repository.promoteGroupMember(group.id, ada, bea),
      true,
    );

    const promoted = await repository.findMember(group.id, bea);

    assert.equal(promoted?.role, "admin");

    // The newly promoted administrator has equal privileges.
    assert.equal(
      await repository.promoteGroupMember(group.id, bea, charlie),
      true,
    );

    assert.equal(
      (await repository.findMember(group.id, charlie))?.role,
      "admin",
    );
  },
);

test(
  "only group administrators can update the group name",
  { skip: !enabled },
  async (t) => {
    const { repository, ada, bea, outsider } = await fixture(t);

    const group = await repository.createGroupConversation(
      ada,
      "Original Name",
      [bea],
    );

    assert.equal(
      await repository.updateGroupName(group.id, bea, "Wrong Name"),
      false,
    );

    assert.equal(
      await repository.updateGroupName(group.id, outsider, "Wrong Name"),
      false,
    );

    assert.equal(
      await repository.updateGroupName(group.id, ada, ""),
      false,
    );

    assert.equal(
      await repository.updateGroupName(group.id, ada, "x".repeat(101)),
      false,
    );

    assert.equal(
      await repository.updateGroupName(group.id, ada, "New Name"),
      true,
    );

    const updated = await repository.findConversation(group.id);

    assert.equal(updated?.name, "New Name");

    const memberConversations =
      await repository.listConversations(bea);

    assert.equal(
      memberConversations.find((chat) => chat.id === group.id)?.name,
      "New Name",
    );
  },
);

test(
  "only group administrators can update the group picture",
  { skip: !enabled },
  async (t) => {
    const { repository, ada, bea, outsider } = await fixture(t);

    const group = await repository.createGroupConversation(
      ada,
      "Study Group",
      [bea],
    );

    const picture = "https://example.com/group-picture.png";

    assert.equal(
      await repository.updateGroupPicture(group.id, bea, picture),
      false,
    );

    assert.equal(
      await repository.updateGroupPicture(group.id, outsider, picture),
      false,
    );

    assert.equal(
      await repository.updateGroupPicture(group.id, ada, ""),
      false,
    );

    assert.equal(
      await repository.updateGroupPicture(group.id, ada, picture),
      true,
    );

    const updated = await repository.findConversation(group.id);

    assert.equal(updated?.avatar_url, picture);

    const memberConversations =
      await repository.listConversations(bea);

    assert.equal(
      memberConversations.find((chat) => chat.id === group.id)?.avatar_url,
      picture,
    );
  },
);

// ========================================
// Ephemeral Messaging
// ========================================

test(
  "messages expire after seven days by default",
  { skip: !enabled },
  async (t) => {
    const { repository, ada, bea } = await fixture(t);

    const conversation =
      await repository.getOrCreateDirectConversation(ada, bea);

    const message = await repository.insertMessage(
      conversation.id,
      ada,
      "Default retention message",
    );

    assert.ok(message);

    const lifetime =
      Date.parse(message.expires_at) -
      Date.parse(message.created_at);

    assert.equal(
      lifetime,
      DEFAULT_RETENTION_SECONDS * 1000,
    );
  },
);

test(
  "retention settings respect conversation type and permissions",
  { skip: !enabled },
  async (t) => {
    const { repository, ada, bea, outsider } = await fixture(t);

    const direct =
      await repository.getOrCreateDirectConversation(ada, bea);

    const original = await repository.insertMessage(
      direct.id,
      ada,
      "Original message",
    );

    assert.ok(original);

    // Ada chooses a one-hour lifetime.
    assert.equal(
      await repository.updateRetention(direct.id, ada, 3600),
      true,
    );

    assert.equal(
      await repository.updateRetention(direct.id, outsider, 3600),
      false,
    );

    assert.equal(
      await repository.updateRetention(direct.id, ada, 123),
      false,
    );

    const adaMessage = await repository.insertMessage(
      direct.id,
      ada,
      "Expires in one hour",
    );

    const beaMessage = await repository.insertMessage(
      direct.id,
      bea,
      "Still expires in seven days",
    );

    assert.ok(adaMessage);
    assert.ok(beaMessage);

    assert.equal(
      Date.parse(adaMessage.expires_at) -
        Date.parse(adaMessage.created_at),
      3600 * 1000,
    );

    assert.equal(
      Date.parse(beaMessage.expires_at) -
        Date.parse(beaMessage.created_at),
      DEFAULT_RETENTION_SECONDS * 1000,
    );

    // Existing messages retain their original expiration.
    const history = await repository.listMessages(direct.id, ada);

    assert.equal(
      history.find((message) => message.id === original.id)?.expires_at,
      original.expires_at,
    );

    // Group retention is controlled by administrators.
    const group = await repository.createGroupConversation(
      ada,
      "Retention Test Group",
      [bea],
    );

    assert.equal(
      await repository.updateRetention(group.id, bea, 86400),
      false,
    );

    assert.equal(
      await repository.updateRetention(group.id, outsider, 86400),
      false,
    );

    assert.equal(
      await repository.updateRetention(group.id, ada, 86400),
      true,
    );

    const groupMessage = await repository.insertMessage(
      group.id,
      bea,
      "Expires in 24 hours",
    );

    assert.ok(groupMessage);

    assert.equal(
      Date.parse(groupMessage.expires_at) -
        Date.parse(groupMessage.created_at),
      86400 * 1000,
    );
  },
);

test(
  "expired messages are hidden and permanently deleted",
  { skip: !enabled },
  async (t) => {
    const { pool, repository, ada, bea } = await fixture(t);

    const conversation =
      await repository.getOrCreateDirectConversation(ada, bea);

    const expired = await repository.insertMessage(
      conversation.id,
      ada,
      "Expired message",
    );

    const active = await repository.insertMessage(
      conversation.id,
      bea,
      "Active message",
    );

    assert.ok(expired);
    assert.ok(active);

    // Simulate an expired message without waiting seven days.
    await pool.query(
      `UPDATE messages
       SET created_at = NOW() - INTERVAL '8 days',
           expires_at = NOW() - INTERVAL '1 day'
       WHERE id = $1`,
      [expired.id],
    );

    // Expired messages must already be hidden before cleanup.
    const history = await repository.listMessages(
      conversation.id,
      ada,
    );

    assert.deepEqual(
      history.map((message) => message.id),
      [active.id],
    );

    const deleted = await repository.deleteExpiredMessages();

    assert.equal(deleted, 1);

    // Confirm physical deletion from the active database.
    const remaining = await pool.query(
      `SELECT id FROM messages WHERE id = $1`,
      [expired.id],
    );

    assert.equal(remaining.rows.length, 0);

    const activeHistory = await repository.listMessages(
      conversation.id,
      bea,
    );

    assert.equal(activeHistory.length, 1);
    assert.equal(activeHistory[0].id, active.id);

    // Running cleanup again should be safe.
    assert.equal(
      await repository.deleteExpiredMessages(),
      0,
    );
  },
);
test(
  "leaving a group hands admin to the earliest member and the last one out deletes it",
  { skip: !enabled },
  async (t) => {
    const { pool, repository, ada, bea, charlie, outsider } = await fixture(t);

    const group = await repository.createGroupConversation(ada, "Leavers", [bea, charlie]);

    // Bea joined before Charlie, so she is next in line for admin.
    await pool.query(
      `UPDATE conversation_members
       SET joined_at = NOW() - ($3::int * INTERVAL '1 minute')
       WHERE conversation_id = $1 AND user_id = $2`,
      [group.id, bea, 2],
    );
    await pool.query(
      `UPDATE conversation_members
       SET joined_at = NOW() - ($3::int * INTERVAL '1 minute')
       WHERE conversation_id = $1 AND user_id = $2`,
      [group.id, charlie, 1],
    );

    await repository.insertMessage(group.id, ada, "Bye!");

    // Someone who isn't in the group can't leave it.
    assert.equal(await repository.leaveGroup(group.id, outsider), null);

    // The only admin leaves: Bea is promoted.
    assert.deepEqual(await repository.leaveGroup(group.id, ada), { deleted: false, promoted: bea });
    assert.equal(await repository.findMember(group.id, ada), null);
    assert.equal((await repository.findMember(group.id, bea))?.role, "admin");
    assert.deepEqual(await repository.listMessages(group.id, ada), []);
    assert.equal(await repository.insertMessage(group.id, ada, "Back?"), null);

    // A member leaves while an admin remains: nothing else changes.
    assert.deepEqual(await repository.leaveGroup(group.id, charlie), { deleted: false, promoted: null });
    assert.equal(await repository.leaveGroup(group.id, charlie), null);

    // The last member leaves: the group and its messages are gone.
    assert.deepEqual(await repository.leaveGroup(group.id, bea), { deleted: true, promoted: null });
    assert.equal(await repository.findConversation(group.id), null);
    const leftover = await pool.query(`SELECT 1 FROM messages WHERE conversation_id = $1`, [group.id]);
    assert.equal(leftover.rowCount, 0);
  },
);
