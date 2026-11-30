import { ApplicationError } from "../errors";

import type {
  ChatRepository,
  ConversationRecord,
  MessageRecord,
} from "../repositories/chat.repository";

import type { FriendshipService } from "./friendship.service";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MAX_MESSAGE_LENGTH = 4000;

// ========================================
// Validation Helpers
// ========================================

function parseId(value: unknown, field = "user_id"): string {
  if (typeof value !== "string" || !UUID.test(value)) {
    throw new ApplicationError(
      "VALIDATION_ERROR",
      `A valid ${field} is required.`,
    );
  }

  return value.toLowerCase();
}

function parseMessage(value: unknown): string {
  if (typeof value !== "string") {
    throw new ApplicationError(
      "VALIDATION_ERROR",
      "Message content is required.",
    );
  }

  const content = value.trim();

  if (!content || content.length > MAX_MESSAGE_LENGTH) {
    throw new ApplicationError(
      "VALIDATION_ERROR",
      "Message must contain between 1 and 4000 characters.",
    );
  }

  return content;
}

// ========================================
// Chat Service
// ========================================

export function createChatService(
  chats: ChatRepository,
  friendships: Pick<FriendshipService, "areFriends">,
  notifyChatChanged?: (userIds: readonly string[]) => void,
  // Everyone in a block with this viewer, in either direction. In group chats
  // the blocker does not see the blocked person's messages (18.9), and the
  // blocked person does not see the blocker's messages (18.6). Other members
  // see everything. See docs/proposal-deviations.md (2026-11-29).
  hiddenSenders: (viewerId: string) => Promise<ReadonlySet<string>> =
    async () => new Set(),
) {
  // Group history without messages from anyone in a block with the viewer.
  // Filtering (not deleting) means an unblock brings the messages back.
  async function visibleGroupMessages(
    conversationId: string,
    viewerId: string,
  ): Promise<MessageRecord[]> {
    const messages = await chats.listMessages(conversationId, viewerId);
    const hidden = await hiddenSenders(viewerId);

    if (hidden.size === 0) {
      return messages;
    }

    return messages.filter(
      (message) => !hidden.has(message.sender_id.toLowerCase()),
    );
  }

  // ========================================
  // Authorization Helpers
  // ========================================

  // Notify eligible members after a successful database operation.
  async function notifyConversationChanged(
    conversationId: string,
  ): Promise<void> {
    if (!notifyChatChanged) {
      return;
    }

    try {
      const conversation = await chats.findConversation(conversationId);

      if (!conversation) {
        return;
      }

      const members = await chats.listMembers(conversationId);

      // Recheck friendship before notifying direct-chat users.
      if (conversation.type === "direct") {
        if (members.length !== 2) {
          return;
        }

        const allowed = await friendships.areFriends(
          members[0].user_id,
          members[1].user_id,
        );

        if (!allowed) {
          return;
        }
      }

      notifyChatChanged(members.map((member) => member.user_id));
    } catch {
      // Notification failure must not turn a successful
      // database mutation into a failed HTTP request.
      console.warn("Chat change notification failed.");
    }
  }

  // Verify accepted friendship and blocking restrictions.
  async function requireFriendship(
    userId: string,
    friendId: string,
  ): Promise<void> {
    if (!(await friendships.areFriends(userId, friendId))) {
      throw new ApplicationError(
        "UNAVAILABLE",
        "This conversation is unavailable.",
      );
    }
  }

  // Verify access to a direct conversation.
  async function requireDirectConversation(
    conversationId: string,
    userId: string,
  ): Promise<ConversationRecord> {
    const conversation = await chats.findConversation(conversationId);

    const membership = await chats.findMember(conversationId, userId);

    if (!conversation || !membership || conversation.type !== "direct") {
      throw new ApplicationError("NOT_FOUND", "Conversation not found.");
    }

    const members = await chats.listMembers(conversationId);

    const partner = members.find((member) => member.user_id !== userId);

    if (members.length !== 2 || !partner) {
      throw new ApplicationError(
        "UNAVAILABLE",
        "This conversation is unavailable.",
      );
    }

    await requireFriendship(userId, partner.user_id);

    return conversation;
  }

  // Verify access to a group conversation.
  async function requireGroupConversation(
    conversationId: string,
    userId: string,
  ): Promise<ConversationRecord> {
    const conversation = await chats.findConversation(conversationId);

    const membership = await chats.findMember(conversationId, userId);

    if (!conversation || !membership || conversation.type !== "group") {
      throw new ApplicationError("NOT_FOUND", "Conversation not found.");
    }

    return conversation;
  }

  // Authorize access regardless of conversation type.
  async function requireConversationAccess(
    conversationId: string,
    userId: string,
  ): Promise<ConversationRecord> {
    const conversation = await chats.findConversation(conversationId);

    if (!conversation) {
      throw new ApplicationError("NOT_FOUND", "Conversation not found.");
    }

    if (conversation.type === "direct") {
      return requireDirectConversation(conversationId, userId);
    }

    return requireGroupConversation(conversationId, userId);
  }

  // Verify group administrator privileges.
  async function requireGroupAdmin(
    conversationId: string,
    userId: string,
  ): Promise<ConversationRecord> {
    const conversation = await requireGroupConversation(conversationId, userId);

    const membership = await chats.findMember(conversationId, userId);

    if (!membership || membership.role !== "admin") {
      throw new ApplicationError(
        "NOT_ADMIN",
        "Only group administrators can perform this action.",
      );
    }

    return conversation;
  }

  // ========================================
  // Public Service Methods
  // ========================================

  return {
    // ========================================
    // Conversation Listing
    // ========================================

    async listConversations(userId: string): Promise<ConversationRecord[]> {
      userId = parseId(userId);

      const conversations = await chats.listConversations(userId);

      const available: ConversationRecord[] = [];

      for (const conversation of conversations) {
        const membership = await chats.findMember(conversation.id, userId);

        if (!membership) {
          continue;
        }

        // Group access is based on current membership.
        if (conversation.type === "group") {
          available.push(conversation);
          continue;
        }

        // Direct chats require an available friendship.
        const members = await chats.listMembers(conversation.id);

        const partner = members.find((member) => member.user_id !== userId);

        if (members.length !== 2 || !partner) {
          continue;
        }

        const allowed = await friendships.areFriends(userId, partner.user_id);

        if (allowed) {
          available.push(conversation);
        }
      }

      return available;
    },

    // ========================================
    // Direct Conversations
    // ========================================

    // ========================================
    // Shared Conversation Operations
    // ========================================

    // Retrieve authorized conversation details.
    async getConversationDetails(userId: string, conversationId: string) {
      userId = parseId(userId);

      conversationId = parseId(conversationId, "conversation_id");

      const conversation = await requireConversationAccess(
        conversationId,
        userId,
      );

      const members = await chats.listMembers(conversationId);

      const currentMember = members.find((member) => member.user_id === userId);

      if (!currentMember) {
        throw new ApplicationError("NOT_FOUND", "Conversation not found.");
      }

      return {
        conversation,
        current_member: currentMember,
        members: members.map((member) => ({
          user_id: member.user_id,
          role: member.role,
          joined_at: member.joined_at,
        })),
      };
    },

    // Retrieve messages from either conversation type.
    async listMessages(
      userId: string,
      conversationId: string,
    ): Promise<MessageRecord[]> {
      userId = parseId(userId);

      conversationId = parseId(conversationId, "conversation_id");

      const conversation = await requireConversationAccess(
        conversationId,
        userId,
      );

      return conversation.type === "group"
        ? visibleGroupMessages(conversationId, userId)
        : chats.listMessages(conversationId, userId);
    },

    // Send a message to either conversation type.
    async sendMessage(
      userId: string,
      conversationId: string,
      content: unknown,
    ): Promise<MessageRecord> {
      userId = parseId(userId);

      conversationId = parseId(conversationId, "conversation_id");

      const messageContent = parseMessage(content);

      await requireConversationAccess(conversationId, userId);

      const message = await chats.insertMessage(
        conversationId,
        userId,
        messageContent,
      );

      if (!message) {
        throw new ApplicationError("NOT_FOUND", "Conversation not found.");
      }

      await notifyConversationChanged(conversationId);

      return message;
    },

    // Open or retrieve a direct chat between friends.
    async openDirectConversation(
      userId: string,
      friendId: string,
    ): Promise<ConversationRecord> {
      userId = parseId(userId);
      friendId = parseId(friendId, "friend_id");

      if (userId === friendId) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "You cannot start a conversation with yourself.",
        );
      }

      await requireFriendship(userId, friendId);

      const conversation = await chats.getOrCreateDirectConversation(
        userId,
        friendId,
      );

      await notifyConversationChanged(conversation.id);

      return conversation;
    },

    // Retrieve authorized direct message history.
    async listDirectMessages(
      userId: string,
      conversationId: string,
    ): Promise<MessageRecord[]> {
      userId = parseId(userId);

      conversationId = parseId(conversationId, "conversation_id");

      await requireDirectConversation(conversationId, userId);

      return chats.listMessages(conversationId, userId);
    },

    // Send a message to an authorized direct conversation.
    async sendDirectMessage(
      userId: string,
      conversationId: string,
      content: unknown,
    ): Promise<MessageRecord> {
      userId = parseId(userId);

      conversationId = parseId(conversationId, "conversation_id");

      const messageContent = parseMessage(content);

      await requireDirectConversation(conversationId, userId);

      const message = await chats.insertMessage(
        conversationId,
        userId,
        messageContent,
      );

      if (!message) {
        throw new ApplicationError("NOT_FOUND", "Conversation not found.");
      }

      await notifyConversationChanged(conversationId);

      return message;
    },

    // ========================================
    // Group Conversations
    // ========================================

    // ========================================
    // Group Administration
    // ========================================

    // Add an accepted friend to an existing group.
    async addGroupMember(
      userId: string,
      conversationId: string,
      friendId: unknown,
    ): Promise<boolean> {
      userId = parseId(userId);
      conversationId = parseId(conversationId, "conversation_id");

      const targetId = parseId(friendId, "friend_id");

      await requireGroupAdmin(conversationId, userId);

      if (userId === targetId) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "You are already a member of this group.",
        );
      }

      await requireFriendship(userId, targetId);

      const added = await chats.addGroupMember(
        conversationId,
        userId,
        targetId,
      );

      if (!added) {
        throw new ApplicationError(
          "CONFLICT",
          "Unable to add this member to the group.",
        );
      }

      await notifyConversationChanged(conversationId);

      return true;
    },

    // Remove another member from a group.
    async removeGroupMember(
      userId: string,
      conversationId: string,
      memberId: unknown,
    ): Promise<boolean> {
      userId = parseId(userId);
      conversationId = parseId(conversationId, "conversation_id");

      const targetId = parseId(memberId, "member_id");

      await requireGroupAdmin(conversationId, userId);

      if (userId === targetId) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "You cannot remove yourself using this action.",
        );
      }

      const removed = await chats.removeGroupMember(
        conversationId,
        userId,
        targetId,
      );

      if (!removed) {
        throw new ApplicationError(
          "CONFLICT",
          "Unable to remove this group member.",
        );
      }

      // Notify remaining group members.
      await notifyConversationChanged(conversationId);

      // Notify the removed member separately so their clients refresh.
      try {
        notifyChatChanged?.([targetId]);
      } catch {
        console.warn("Removed member notification failed.");
      }

      return true;
    },

    // Leave a group (22.9). Any member can; admins hand over as described in
    // the repository. Someone who isn't a member gets "not found".
    async leaveGroup(
      userId: string,
      conversationId: string,
    ): Promise<boolean> {
      userId = parseId(userId);
      conversationId = parseId(conversationId, "conversation_id");

      await requireGroupConversation(conversationId, userId);

      const result = await chats.leaveGroup(conversationId, userId);

      if (!result) {
        throw new ApplicationError("NOT_FOUND", "Conversation not found.");
      }

      // The rest of the group sees the new member list; a deleted group has
      // no one left to tell.
      if (!result.deleted) {
        await notifyConversationChanged(conversationId);
      }

      // The leaver's own clients drop the group from their list.
      try {
        notifyChatChanged?.([userId]);
      } catch {
        console.warn("Left member notification failed.");
      }

      return true;
    },

    // Promote an existing group member to administrator.
    async promoteGroupMember(
      userId: string,
      conversationId: string,
      memberId: unknown,
    ): Promise<boolean> {
      userId = parseId(userId);
      conversationId = parseId(conversationId, "conversation_id");

      const targetId = parseId(memberId, "member_id");

      await requireGroupAdmin(conversationId, userId);

      const promoted = await chats.promoteGroupMember(
        conversationId,
        userId,
        targetId,
      );

      if (!promoted) {
        throw new ApplicationError(
          "CONFLICT",
          "Unable to promote this group member.",
        );
      }

      await notifyConversationChanged(conversationId);

      return true;
    },

    // ========================================
    // Group Customization
    // ========================================

    // Rename an existing group conversation.
    async updateGroupName(
      userId: string,
      conversationId: string,
      name: unknown,
    ): Promise<boolean> {
      userId = parseId(userId);
      conversationId = parseId(conversationId, "conversation_id");

      await requireGroupAdmin(conversationId, userId);

      if (typeof name !== "string") {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "Group name is required.",
        );
      }

      const groupName = name.trim();

      if (!groupName || groupName.length > 100) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "Group name must contain between 1 and 100 characters.",
        );
      }

      const updated = await chats.updateGroupName(
        conversationId,
        userId,
        groupName,
      );

      if (!updated) {
        throw new ApplicationError(
          "CONFLICT",
          "Unable to update the group name.",
        );
      }

      await notifyConversationChanged(conversationId);

      return true;
    },

    // Update the profile picture of a group.
    async updateGroupPicture(
      userId: string,
      conversationId: string,
      avatarUrl: unknown,
    ): Promise<boolean> {
      userId = parseId(userId);
      conversationId = parseId(conversationId, "conversation_id");

      await requireGroupAdmin(conversationId, userId);

      if (typeof avatarUrl !== "string") {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "A group picture URL is required.",
        );
      }

      const picture = avatarUrl.trim();

      if (!picture || picture.length > 2048) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "Invalid group picture URL.",
        );
      }

      let url: URL;

      try {
        url = new URL(picture);
      } catch {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "A valid image URL is required.",
        );
      }

      if (url.protocol !== "https:" || url.username || url.password) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "Group pictures must use a valid HTTPS URL.",
        );
      }

      const updated = await chats.updateGroupPicture(
        conversationId,
        userId,
        picture,
      );

      if (!updated) {
        throw new ApplicationError(
          "CONFLICT",
          "Unable to update the group picture.",
        );
      }

      await notifyConversationChanged(conversationId);

      return true;
    },

    // ========================================
    // Ephemeral Messaging
    // ========================================

    // Update message retention preferences.
    async updateRetention(
      userId: string,
      conversationId: string,
      retentionSeconds: unknown,
    ): Promise<boolean> {
      userId = parseId(userId);

      conversationId = parseId(conversationId, "conversation_id");

      const allowedRetention = [
        3600, // 1 hour
        86400, // 24 hours
        604800, // 7 days
        2592000, // 30 days
      ];

      if (
        typeof retentionSeconds !== "number" ||
        !allowedRetention.includes(retentionSeconds)
      ) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "Invalid message retention duration.",
        );
      }

      const conversation = await chats.findConversation(conversationId);

      if (!conversation) {
        throw new ApplicationError("NOT_FOUND", "Conversation not found.");
      }

      // Direct chats use personal retention preferences.
      if (conversation.type === "direct") {
        await requireDirectConversation(conversationId, userId);
      } else {
        // Group retention is controlled by administrators.
        await requireGroupAdmin(conversationId, userId);
      }

      const updated = await chats.updateRetention(
        conversationId,
        userId,
        retentionSeconds,
      );

      if (!updated) {
        throw new ApplicationError(
          "CONFLICT",
          "Unable to update message retention.",
        );
      }

      await notifyConversationChanged(conversationId);

      return true;
    },

    // Internal operation for scheduled message cleanup.
    // Do not expose this method as a public API endpoint.
    async cleanupExpiredMessages(): Promise<number> {
      return chats.deleteExpiredMessages();
    },

    // Create a group with accepted friends.
    async createGroupConversation(
      userId: string,
      name: unknown,
      friendIds: unknown,
    ): Promise<ConversationRecord> {
      userId = parseId(userId);

      if (typeof name !== "string") {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "Group name is required.",
        );
      }

      const groupName = name.trim();

      if (!groupName || groupName.length > 100) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "Group name must contain between 1 and 100 characters.",
        );
      }

      if (!Array.isArray(friendIds)) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "A list of friends is required.",
        );
      }

      const members = [
        ...new Set(friendIds.map((id) => parseId(id, "friend_id"))),
      ].filter((id) => id !== userId);

      if (members.length === 0) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          "Invite at least one friend.",
        );
      }

      // Every invited user must be an accepted friend.
      for (const friendId of members) {
        await requireFriendship(userId, friendId);
      }

      const conversation = await chats.createGroupConversation(
        userId,
        groupName,
        members,
      );

      await notifyConversationChanged(conversation.id);

      return conversation;
    },

    // Retrieve authorized group message history.
    async listGroupMessages(
      userId: string,
      conversationId: string,
    ): Promise<MessageRecord[]> {
      userId = parseId(userId);

      conversationId = parseId(conversationId, "conversation_id");

      await requireGroupConversation(conversationId, userId);

      return visibleGroupMessages(conversationId, userId);
    },

    // Send a message to a group conversation.
    async sendGroupMessage(
      userId: string,
      conversationId: string,
      content: unknown,
    ): Promise<MessageRecord> {
      userId = parseId(userId);

      conversationId = parseId(conversationId, "conversation_id");

      const messageContent = parseMessage(content);

      await requireGroupConversation(conversationId, userId);

      const message = await chats.insertMessage(
        conversationId,
        userId,
        messageContent,
      );

      if (!message) {
        throw new ApplicationError("NOT_FOUND", "Conversation not found.");
      }

      await notifyConversationChanged(conversationId);

      return message;
    },
  };
}

export type ChatService = ReturnType<typeof createChatService>;
