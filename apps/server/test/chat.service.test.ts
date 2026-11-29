import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { ApplicationError } from "../src/errors";

import type {
  ChatRepository,
  ConversationRecord,
  ConversationMemberRecord,
  MessageRecord,
} from "../src/repositories/chat.repository";

import {
  DEFAULT_RETENTION_SECONDS,
} from "../src/repositories/chat.repository";

import {
  createMemoryFriendshipRepository,
} from "../src/repositories/friendship.repository";

import {
  createMemoryCallSessionRepository,
} from "../src/repositories/callSession.repository";

import {
  createFriendshipService,
} from "../src/services/friendship.service";

import {
  createChatService,
} from "../src/services/chat.service";

// ========================================
// Test Helpers
// ========================================

function code(expected: string) {
  return (error: unknown) =>
    error instanceof ApplicationError &&
    error.code === expected;
}

async function unexpected(): Promise<never> {
  throw new Error("Unexpected repository operation.");
}

// ========================================
// Test Fixture
// ========================================

function fixture() {
  const ada = randomUUID();
  const bea = randomUUID();
  const outsider = randomUUID();

  const conversationId = randomUUID();
  const now = new Date().toISOString();

  const conversation: ConversationRecord = {
    id: conversationId,
    type: "direct",
    name: null,
    avatar_url: null,
    created_by: ada,
    retention_seconds: DEFAULT_RETENTION_SECONDS,
    created_at: now,
    updated_at: now,
  };

  const members: ConversationMemberRecord[] =
    [ada, bea].map((userId) => ({
      conversation_id: conversationId,
      user_id: userId,
      role: "member",
      retention_seconds: DEFAULT_RETENTION_SECONDS,
      joined_at: now,
    }));

  const messages: MessageRecord[] = [];

  let openCalls = 0;

  // Mock only the repository operations used by
  // this first batch of tests.
  const chats: ChatRepository = {
    async getOrCreateDirectConversation() {
      openCalls++;
      return conversation;
    },

    async findConversation(id) {
      return id === conversationId
        ? conversation
        : null;
    },

    async findMember(id, userId) {
      if (id !== conversationId) return null;

      return members.find(
        (member) => member.user_id === userId,
      ) ?? null;
    },

    async listMembers(id) {
      return id === conversationId
        ? members
        : [];
    },

    async listConversations(userId) {
      return members.some(
        (member) => member.user_id === userId,
      )
        ? [conversation]
        : [];
    },

    async listMessages(id, userId) {
      if (
        id !== conversationId ||
        !members.some(
          (member) => member.user_id === userId,
        )
      ) {
        return [];
      }

      return [...messages];
    },

    async insertMessage(id, senderId, content) {
      if (
        id !== conversationId ||
        !members.some(
          (member) => member.user_id === senderId,
        )
      ) {
        return null;
      }

      const createdAt = new Date();

      const message: MessageRecord = {
        id: randomUUID(),
        conversation_id: id,
        sender_id: senderId,
        content,
        created_at: createdAt.toISOString(),
        expires_at: new Date(
          createdAt.getTime() +
            DEFAULT_RETENTION_SECONDS * 1000,
        ).toISOString(),
      };

      messages.push(message);

      return message;
    },

    createGroupConversation: unexpected,
    addGroupMember: unexpected,
    removeGroupMember: unexpected,
    leaveGroup: unexpected,
    promoteGroupMember: unexpected,
    updateGroupName: unexpected,
    updateGroupPicture: unexpected,
    updateRetention: unexpected,
    deleteExpiredMessages: unexpected,
  };

  // Use our actual friendship service.
  const friendshipRepository =
    createMemoryFriendshipRepository();

  const calls =
    createMemoryCallSessionRepository();

  const blocked = new Set<string>();

  const friendships = createFriendshipService(
    friendshipRepository,
    calls,
    async (first, second) =>
      blocked.has(`${first}:${second}`) ||
      blocked.has(`${second}:${first}`),
  );

  // "a:b" in `blocked` means a blocked b, as a blocks row would. A viewer's
  // hidden senders are everyone in a block with them, either direction.
  const service = createChatService(
    chats,
    friendships,
    undefined,
    async (viewerId) => new Set(
      [...blocked].flatMap((pair) => {
        const [blocker, blockedId] = pair.split(":");
        if (blocker === viewerId) return [blockedId];
        if (blockedId === viewerId) return [blocker];
        return [];
      }),
    ),
  );

  // Prepare an accepted friendship for testing.
  async function acceptFriendship() {
    const request =
      await friendshipRepository.createPending(
        ada,
        bea,
      );

    await friendshipRepository.acceptPending(
      request.id,
      bea,
    );
  }

  return {
    ada,
    bea,
    outsider,
    conversationId,
    conversation,
    messages,
    blocked,
    chats,
    friendships,
    friendshipRepository,
    service,
    acceptFriendship,
    getOpenCalls: () => openCalls,
  };
}


// ========================================
// Direct Conversation Authorization
// ========================================

test(
  "accepted friends can open a direct conversation",
  async () => {
    const f = fixture();

    await f.acceptFriendship();

    const conversation =
      await f.service.openDirectConversation(
        f.ada,
        f.bea,
      );

    assert.equal(
      conversation.id,
      f.conversationId,
    );

    assert.equal(conversation.type, "direct");
    assert.equal(f.getOpenCalls(), 1);
  },
);

test(
  "non-friends and pending friendships cannot open direct chats",
  async () => {
    const f = fixture();

    await assert.rejects(
      f.service.openDirectConversation(
        f.ada,
        f.bea,
      ),
      code("UNAVAILABLE"),
    );

    await f.friendshipRepository.createPending(
      f.ada,
      f.bea,
    );

    await assert.rejects(
      f.service.openDirectConversation(
        f.ada,
        f.bea,
      ),
      code("UNAVAILABLE"),
    );

    assert.equal(f.getOpenCalls(), 0);
  },
);

test(
  "blocking in either direction prevents direct chat access",
  async () => {
    const f = fixture();

    await f.acceptFriendship();

    for (const pair of [
      `${f.ada}:${f.bea}`,
      `${f.bea}:${f.ada}`,
    ]) {
      f.blocked.add(pair);

      await assert.rejects(
        f.service.openDirectConversation(
          f.ada,
          f.bea,
        ),
        code("UNAVAILABLE"),
      );

      await assert.rejects(
        f.service.listDirectMessages(
          f.ada,
          f.conversationId,
        ),
        code("UNAVAILABLE"),
      );

      await assert.rejects(
        f.service.sendDirectMessage(
          f.ada,
          f.conversationId,
          "Blocked message",
        ),
        code("UNAVAILABLE"),
      );

      assert.deepEqual(
        await f.service.listConversations(f.ada),
        [],
      );

      f.blocked.delete(pair);
    }

    assert.equal(f.messages.length, 0);
    assert.equal(f.getOpenCalls(), 0);
  },
);

test(
  "removing a friendship revokes direct conversation access",
  async () => {
    const f = fixture();

    await f.acceptFriendship();

    await f.service.openDirectConversation(
      f.ada,
      f.bea,
    );

    assert.equal(
      (await f.service.listConversations(f.ada)).length,
      1,
    );

    await f.friendships.unfriend(
      f.ada,
      f.bea,
    );

    await assert.rejects(
      f.service.listDirectMessages(
        f.ada,
        f.conversationId,
      ),
      code("UNAVAILABLE"),
    );

    await assert.rejects(
      f.service.sendDirectMessage(
        f.ada,
        f.conversationId,
        "Message after unfriending",
      ),
      code("UNAVAILABLE"),
    );

    assert.deepEqual(
      await f.service.listConversations(f.ada),
      [],
    );

    assert.equal(f.messages.length, 0);
  },
);

test(
  "outsiders cannot access private conversations",
  async () => {
    const f = fixture();

    await f.acceptFriendship();

    await assert.rejects(
      f.service.listDirectMessages(
        f.outsider,
        f.conversationId,
      ),
      code("NOT_FOUND"),
    );

    await assert.rejects(
      f.service.sendDirectMessage(
        f.outsider,
        f.conversationId,
        "Unauthorized message",
      ),
      code("NOT_FOUND"),
    );

    assert.equal(f.messages.length, 0);
  },
);

// ========================================
// Input Validation
// ========================================

test(
  "direct messaging validates IDs and message content",
  async () => {
    const f = fixture();

    await f.acceptFriendship();

    await assert.rejects(
      f.service.openDirectConversation(
        f.ada,
        f.ada,
      ),
      code("VALIDATION_ERROR"),
    );

    await assert.rejects(
      f.service.openDirectConversation(
        f.ada,
        "invalid-id",
      ),
      code("VALIDATION_ERROR"),
    );

    for (const content of [
      null,
      123,
      "",
      "   ",
      "x".repeat(4001),
    ]) {
      await assert.rejects(
        f.service.sendDirectMessage(
          f.ada,
          f.conversationId,
          content,
        ),
        code("VALIDATION_ERROR"),
      );
    }

    assert.equal(f.messages.length, 0);

    const message =
      await f.service.sendDirectMessage(
        f.ada,
        f.conversationId,
        "  Hello Bea!  ",
      );

    assert.equal(message.content, "Hello Bea!");
    assert.equal(message.sender_id, f.ada);
    assert.equal(f.messages.length, 1);

    const history =
      await f.service.listDirectMessages(
        f.bea,
        f.conversationId,
      );

    assert.equal(history.length, 1);
    assert.equal(history[0].id, message.id);
  },
);

// ========================================
// Group Test Fixture
// ========================================

async function groupFixture() {
  const f = fixture();

  f.conversation.type = "group";
  f.conversation.name = "Language Club";

  const members = await f.chats.listMembers(
    f.conversationId,
  );

  const owner = members.find(
    (member) => member.user_id === f.ada,
  );

  assert.ok(owner);

  owner.role = "admin";

  return {
    ...f,
    members,
  };
}

// ========================================
// Group Conversation Creation
// ========================================

test(
  "users can create groups with accepted friends",
  async () => {
    const f = fixture();

    await f.acceptFriendship();

    let calls = 0;

    f.chats.createGroupConversation = async (
      creatorId,
      name,
      friendIds,
    ) => {
      calls++;

      assert.equal(creatorId, f.ada);
      assert.equal(name, "Language Club");
      assert.deepEqual(friendIds, [f.bea]);

      return {
        ...f.conversation,
        type: "group",
        name,
      };
    };

    const group =
      await f.service.createGroupConversation(
        f.ada,
        "  Language Club  ",
        [f.bea, f.bea, f.ada],
      );

    assert.equal(group.type, "group");
    assert.equal(group.name, "Language Club");
    assert.equal(calls, 1);
  },
);

test(
  "group creation rejects invalid inputs and non-friends",
  async () => {
    const f = fixture();

    await f.acceptFriendship();

    await assert.rejects(
      f.service.createGroupConversation(
        f.ada,
        "",
        [f.bea],
      ),
      code("VALIDATION_ERROR"),
    );

    await assert.rejects(
      f.service.createGroupConversation(
        f.ada,
        "x".repeat(101),
        [f.bea],
      ),
      code("VALIDATION_ERROR"),
    );

    await assert.rejects(
      f.service.createGroupConversation(
        f.ada,
        "Language Club",
        [],
      ),
      code("VALIDATION_ERROR"),
    );

    await assert.rejects(
      f.service.createGroupConversation(
        f.ada,
        "Language Club",
        [f.bea, f.outsider],
      ),
      code("UNAVAILABLE"),
    );

    f.blocked.add(`${f.bea}:${f.ada}`);

    await assert.rejects(
      f.service.createGroupConversation(
        f.ada,
        "Language Club",
        [f.bea],
      ),
      code("UNAVAILABLE"),
    );
  },
);

// ========================================
// Group Messaging
// ========================================

test(
  "group members can send and retrieve messages",
  async () => {
    const f = await groupFixture();

    const message =
      await f.service.sendGroupMessage(
        f.bea,
        f.conversationId,
        "Hello everyone!",
      );

    assert.equal(message.sender_id, f.bea);
    assert.equal(message.content, "Hello everyone!");

    const history =
      await f.service.listGroupMessages(
        f.ada,
        f.conversationId,
      );

    assert.equal(history.length, 1);
    assert.equal(history[0].id, message.id);

    const conversations =
      await f.service.listConversations(f.bea);

    assert.equal(conversations.length, 1);
    assert.equal(conversations[0].type, "group");
  },
);

test(
  "outsiders cannot access group messages",
  async () => {
    const f = await groupFixture();

    await assert.rejects(
      f.service.sendGroupMessage(
        f.outsider,
        f.conversationId,
        "Unauthorized message",
      ),
      code("NOT_FOUND"),
    );

    await assert.rejects(
      f.service.listGroupMessages(
        f.outsider,
        f.conversationId,
      ),
      code("NOT_FOUND"),
    );

    assert.equal(f.messages.length, 0);

    assert.deepEqual(
      await f.service.listConversations(f.outsider),
      [],
    );
  },
);

// ========================================
// Group Administration
// ========================================

test(
  "only administrators can invite accepted friends",
  async () => {
    const f = await groupFixture();

    // Regular members cannot invite users.
    await assert.rejects(
      f.service.addGroupMember(
        f.bea,
        f.conversationId,
        f.outsider,
      ),
      code("NOT_ADMIN"),
    );

    // Administrators cannot invite non-friends.
    await assert.rejects(
      f.service.addGroupMember(
        f.ada,
        f.conversationId,
        f.outsider,
      ),
      code("UNAVAILABLE"),
    );

    // Establish an accepted friendship.
    const request =
      await f.friendshipRepository.createPending(
        f.ada,
        f.outsider,
      );

    await f.friendshipRepository.acceptPending(
      request.id,
      f.outsider,
    );

    let calls = 0;

    f.chats.addGroupMember = async (
      conversationId,
      adminId,
      memberId,
    ) => {
      calls++;

      assert.equal(conversationId, f.conversationId);
      assert.equal(adminId, f.ada);
      assert.equal(memberId, f.outsider);

      return true;
    };

    assert.equal(
      await f.service.addGroupMember(
        f.ada,
        f.conversationId,
        f.outsider,
      ),
      true,
    );

    assert.equal(calls, 1);
  },
);

test(
  "administrators can remove members and revoke their access",
  async () => {
    const f = await groupFixture();

    await assert.rejects(
      f.service.removeGroupMember(
        f.bea,
        f.conversationId,
        f.ada,
      ),
      code("NOT_ADMIN"),
    );

    await assert.rejects(
      f.service.removeGroupMember(
        f.ada,
        f.conversationId,
        f.ada,
      ),
      code("VALIDATION_ERROR"),
    );

    f.chats.removeGroupMember = async (
      conversationId,
      adminId,
      memberId,
    ) => {
      assert.equal(conversationId, f.conversationId);
      assert.equal(adminId, f.ada);
      assert.equal(memberId, f.bea);

      const index = f.members.findIndex(
        (member) => member.user_id === memberId,
      );

      if (index === -1) return false;

      f.members.splice(index, 1);

      return true;
    };

    assert.equal(
      await f.service.removeGroupMember(
        f.ada,
        f.conversationId,
        f.bea,
      ),
      true,
    );

    await assert.rejects(
      f.service.sendGroupMessage(
        f.bea,
        f.conversationId,
        "Can I still send messages?",
      ),
      code("NOT_FOUND"),
    );

    await assert.rejects(
      f.service.listGroupMessages(
        f.bea,
        f.conversationId,
      ),
      code("NOT_FOUND"),
    );

    assert.deepEqual(
      await f.service.listConversations(f.bea),
      [],
    );
  },
);

test(
  "administrators can promote existing group members",
  async () => {
    const f = await groupFixture();

    await assert.rejects(
      f.service.promoteGroupMember(
        f.bea,
        f.conversationId,
        f.ada,
      ),
      code("NOT_ADMIN"),
    );

    f.chats.promoteGroupMember = async (
      conversationId,
      adminId,
      memberId,
    ) => {
      assert.equal(conversationId, f.conversationId);
      assert.equal(adminId, f.ada);

      const member = f.members.find(
        (item) => item.user_id === memberId,
      );

      if (!member || member.role === "admin") {
        return false;
      }

      member.role = "admin";

      return true;
    };

    await assert.rejects(
      f.service.promoteGroupMember(
        f.ada,
        f.conversationId,
        f.outsider,
      ),
      code("CONFLICT"),
    );

    assert.equal(
      await f.service.promoteGroupMember(
        f.ada,
        f.conversationId,
        f.bea,
      ),
      true,
    );

    const promoted = await f.chats.findMember(
      f.conversationId,
      f.bea,
    );

    assert.equal(promoted?.role, "admin");

    // A promoted member now passes admin authorization.
    f.chats.updateGroupName = async (
      conversationId,
      adminId,
      name,
    ) => {
      assert.equal(conversationId, f.conversationId);
      assert.equal(adminId, f.bea);

      f.conversation.name = name;

      return true;
    };

    assert.equal(
      await f.service.updateGroupName(
        f.bea,
        f.conversationId,
        "New Language Club",
      ),
      true,
    );
  },
);

// ========================================
// Group Customization
// ========================================

test(
  "group name changes require admin privileges and valid input",
  async () => {
    const f = await groupFixture();

    await assert.rejects(
      f.service.updateGroupName(
        f.bea,
        f.conversationId,
        "New Name",
      ),
      code("NOT_ADMIN"),
    );

    await assert.rejects(
      f.service.updateGroupName(
        f.outsider,
        f.conversationId,
        "New Name",
      ),
      code("NOT_FOUND"),
    );

    for (const name of [
      null,
      123,
      "",
      "   ",
      "x".repeat(101),
    ]) {
      await assert.rejects(
        f.service.updateGroupName(
          f.ada,
          f.conversationId,
          name,
        ),
        code("VALIDATION_ERROR"),
      );
    }

    f.chats.updateGroupName = async (
      conversationId,
      adminId,
      name,
    ) => {
      assert.equal(conversationId, f.conversationId);
      assert.equal(adminId, f.ada);

      f.conversation.name = name;

      return true;
    };

    assert.equal(
      await f.service.updateGroupName(
        f.ada,
        f.conversationId,
        "  New Language Club  ",
      ),
      true,
    );

    assert.equal(
      f.conversation.name,
      "New Language Club",
    );
  },
);

test(
  "group picture changes require admin privileges and valid HTTPS URLs",
  async () => {
    const f = await groupFixture();

    const picture =
      "https://example.com/group-picture.png";

    await assert.rejects(
      f.service.updateGroupPicture(
        f.bea,
        f.conversationId,
        picture,
      ),
      code("NOT_ADMIN"),
    );

    await assert.rejects(
      f.service.updateGroupPicture(
        f.outsider,
        f.conversationId,
        picture,
      ),
      code("NOT_FOUND"),
    );

    for (const invalid of [
      null,
      123,
      "",
      "not-a-url",
      "http://example.com/image.png",
      "javascript:alert(1)",
      "https://user:password@example.com/image.png",
      "https://example.com/" + "x".repeat(2048),
    ]) {
      await assert.rejects(
        f.service.updateGroupPicture(
          f.ada,
          f.conversationId,
          invalid,
        ),
        code("VALIDATION_ERROR"),
      );
    }

    f.chats.updateGroupPicture = async (
      conversationId,
      adminId,
      avatarUrl,
    ) => {
      assert.equal(conversationId, f.conversationId);
      assert.equal(adminId, f.ada);

      f.conversation.avatar_url = avatarUrl;

      return true;
    };

    assert.equal(
      await f.service.updateGroupPicture(
        f.ada,
        f.conversationId,
        picture,
      ),
      true,
    );

    assert.equal(
      f.conversation.avatar_url,
      picture,
    );
  },
);

// ========================================
// Retention Management
// ========================================

test(
  "direct chat retention requires an available friendship",
  async () => {
    const f = fixture();

    await f.acceptFriendship();

    let calls = 0;

    f.chats.updateRetention = async (
      conversationId,
      userId,
      retentionSeconds,
    ) => {
      calls++;

      assert.equal(conversationId, f.conversationId);
      assert.equal(userId, f.ada);
      assert.equal(retentionSeconds, 3600);

      return true;
    };

    assert.equal(
      await f.service.updateRetention(
        f.ada,
        f.conversationId,
        3600,
      ),
      true,
    );

    await assert.rejects(
      f.service.updateRetention(
        f.outsider,
        f.conversationId,
        3600,
      ),
      code("NOT_FOUND"),
    );

    f.blocked.add(`${f.bea}:${f.ada}`);

    await assert.rejects(
      f.service.updateRetention(
        f.ada,
        f.conversationId,
        3600,
      ),
      code("UNAVAILABLE"),
    );

    assert.equal(calls, 1);
  },
);

test(
  "only group administrators can change shared retention",
  async () => {
    const f = await groupFixture();

    await assert.rejects(
      f.service.updateRetention(
        f.bea,
        f.conversationId,
        86400,
      ),
      code("NOT_ADMIN"),
    );

    await assert.rejects(
      f.service.updateRetention(
        f.outsider,
        f.conversationId,
        86400,
      ),
      code("NOT_FOUND"),
    );

    for (const invalid of [
      null,
      "86400",
      0,
      -1,
      123,
      Infinity,
      NaN,
    ]) {
      await assert.rejects(
        f.service.updateRetention(
          f.ada,
          f.conversationId,
          invalid,
        ),
        code("VALIDATION_ERROR"),
      );
    }

    f.chats.updateRetention = async (
      conversationId,
      userId,
      retentionSeconds,
    ) => {
      assert.equal(conversationId, f.conversationId);
      assert.equal(userId, f.ada);

      f.conversation.retention_seconds =
        retentionSeconds;

      return true;
    };

    for (const duration of [
      3600,
      86400,
      604800,
      2592000,
    ]) {
      assert.equal(
        await f.service.updateRetention(
          f.ada,
          f.conversationId,
          duration,
        ),
        true,
      );

      assert.equal(
        f.conversation.retention_seconds,
        duration,
      );
    }
  },
);

// ========================================
// Repository Failure Handling
// ========================================

test(
  "failed group mutations produce conflict errors",
  async () => {
    const f = await groupFixture();

    f.chats.updateGroupName = async () => false;
    f.chats.updateGroupPicture = async () => false;
    f.chats.updateRetention = async () => false;
    f.chats.removeGroupMember = async () => false;
    f.chats.promoteGroupMember = async () => false;

    await assert.rejects(
      f.service.updateGroupName(
        f.ada,
        f.conversationId,
        "New Name",
      ),
      code("CONFLICT"),
    );

    await assert.rejects(
      f.service.updateGroupPicture(
        f.ada,
        f.conversationId,
        "https://example.com/image.png",
      ),
      code("CONFLICT"),
    );

    await assert.rejects(
      f.service.updateRetention(
        f.ada,
        f.conversationId,
        3600,
      ),
      code("CONFLICT"),
    );

    await assert.rejects(
      f.service.removeGroupMember(
        f.ada,
        f.conversationId,
        f.bea,
      ),
      code("CONFLICT"),
    );

    await assert.rejects(
      f.service.promoteGroupMember(
        f.ada,
        f.conversationId,
        f.bea,
      ),
      code("CONFLICT"),
    );
  },
);

// ========================================
// Expired Message Cleanup
// ========================================

test(
  "internal cleanup delegates expired message deletion to the repository",
  async () => {
    const f = fixture();

    let calls = 0;

    f.chats.deleteExpiredMessages = async () => {
      calls++;

      return calls === 1 ? 3 : 0;
    };

    assert.equal(
      await f.service.cleanupExpiredMessages(),
      3,
    );

    assert.equal(
      await f.service.cleanupExpiredMessages(),
      0,
    );

    assert.equal(calls, 2);
  },
);
test(
  "neither side of a block can send or read direct messages, and the error never names a block",
  async () => {
    const f = fixture();

    await f.acceptFriendship();

    for (const [blocker, blocked] of [
      [f.ada, f.bea],
      [f.bea, f.ada],
    ]) {
      f.blocked.add(`${blocker}:${blocked}`);

      for (const sender of [f.ada, f.bea]) {
        for (const attempt of [
          () => f.service.sendDirectMessage(sender, f.conversationId, "Hello?"),
          () => f.service.sendMessage(sender, f.conversationId, "Hello?"),
          () => f.service.listDirectMessages(sender, f.conversationId),
          () => f.service.listMessages(sender, f.conversationId),
        ]) {
          await assert.rejects(attempt(), (error: unknown) =>
            error instanceof ApplicationError &&
            error.code === "UNAVAILABLE" &&
            !/block/i.test(error.message),
          );
        }
      }

      f.blocked.delete(`${blocker}:${blocked}`);
    }

    assert.equal(f.messages.length, 0);
  },
);

// ========================================
// Blocked Senders In Groups (18.9 and 18.6)
// ========================================

test(
  "in a group, neither side of a block sees the other's messages, and other members see everything",
  async () => {
    const f = await groupFixture();
    const cora = randomUUID();

    f.members.push({
      conversation_id: f.conversationId,
      user_id: cora,
      role: "member",
      retention_seconds: DEFAULT_RETENTION_SECONDS,
      joined_at: new Date().toISOString(),
    });

    const beaBefore = await f.service.sendGroupMessage(f.bea, f.conversationId, "Bea, before the block");
    const adaBefore = await f.service.sendGroupMessage(f.ada, f.conversationId, "Ada, before the block");
    const coras = await f.service.sendGroupMessage(cora, f.conversationId, "Cora here");

    // Ada blocks Bea.
    f.blocked.add(`${f.ada}:${f.bea}`);

    const beaAfter = await f.service.sendGroupMessage(f.bea, f.conversationId, "Bea, after the block");
    const adaAfter = await f.service.sendGroupMessage(f.ada, f.conversationId, "Ada, after the block");

    const ids = (messages: { id: string }[]) => messages.map((message) => message.id);
    const everything = [beaBefore.id, adaBefore.id, coras.id, beaAfter.id, adaAfter.id];

    // 18.9: Ada, the blocker, sees none of Bea's messages, old or new, on either route.
    for (const history of [
      await f.service.listGroupMessages(f.ada, f.conversationId),
      await f.service.listMessages(f.ada, f.conversationId),
    ]) {
      assert.deepEqual(ids(history), [adaBefore.id, coras.id, adaAfter.id]);
    }

    // 18.6: Bea, the blocked person, sees none of Ada's messages, old or new.
    for (const history of [
      await f.service.listGroupMessages(f.bea, f.conversationId),
      await f.service.listMessages(f.bea, f.conversationId),
    ]) {
      assert.deepEqual(ids(history), [beaBefore.id, coras.id, beaAfter.id]);
    }

    // Cora is not part of the block and sees everything.
    assert.deepEqual(ids(await f.service.listGroupMessages(cora, f.conversationId)), everything);

    // Unblocking brings every message back for both of them; nothing was deleted.
    f.blocked.delete(`${f.ada}:${f.bea}`);

    for (const viewer of [f.ada, f.bea]) {
      assert.deepEqual(ids(await f.service.listGroupMessages(viewer, f.conversationId)), everything);
    }
  },
);

test(
  "any member can leave a group and loses access; outsiders and direct chats can't use leave",
  async () => {
    const f = await groupFixture();
    const left: string[] = [];

    f.chats.leaveGroup = async (conversationId, userId) => {
      assert.equal(conversationId, f.conversationId);
      const index = f.members.findIndex((member) => member.user_id === userId);
      if (index === -1) return null;
      f.members.splice(index, 1);
      left.push(userId);
      return { deleted: false, promoted: null };
    };

    // Not a member, or not a valid id: no leave.
    await assert.rejects(f.service.leaveGroup(f.outsider, f.conversationId), code("NOT_FOUND"));
    await assert.rejects(f.service.leaveGroup(f.bea, "not-a-uuid"), code("VALIDATION_ERROR"));

    // Bea is a plain member and can leave on her own.
    assert.equal(await f.service.leaveGroup(f.bea, f.conversationId), true);
    assert.deepEqual(left, [f.bea]);

    await assert.rejects(
      f.service.sendGroupMessage(f.bea, f.conversationId, "Still here?"),
      code("NOT_FOUND"),
    );
    await assert.rejects(f.service.listGroupMessages(f.bea, f.conversationId), code("NOT_FOUND"));
    assert.deepEqual(await f.service.listConversations(f.bea), []);

    // Leaving twice is "not found", not a second leave.
    await assert.rejects(f.service.leaveGroup(f.bea, f.conversationId), code("NOT_FOUND"));

    // Ada is the admin and can leave too; the handover happens in the repository.
    assert.equal(await f.service.leaveGroup(f.ada, f.conversationId), true);
    assert.deepEqual(left, [f.bea, f.ada]);

    // A direct conversation is not a group.
    const direct = fixture();
    await assert.rejects(direct.service.leaveGroup(direct.ada, direct.conversationId), code("NOT_FOUND"));
  },
);
