import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

export type ConversationType = "direct" | "group";

export type ConversationRole = "admin" | "member";

export const DEFAULT_RETENTION_SECONDS = 604800;

// ========================================
// Data Models
// ========================================

export interface ConversationRecord {
  id: string;
  type: ConversationType;
  name: string | null;
  avatar_url: string | null;
  created_by: string;
  retention_seconds: number;
  created_at: string;
  updated_at: string;
}

export interface ConversationMemberRecord {
  conversation_id: string;
  user_id: string;
  role: ConversationRole;
  retention_seconds: number;
  joined_at: string;
}

export interface MessageRecord {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  expires_at: string;
}

// What leaving changed: the group is deleted when its last member leaves, and
// the earliest-joined member becomes admin when the only admin leaves.
export interface LeaveGroupResult {
  deleted: boolean;
  promoted: string | null;
}

// ========================================
// Repository Contract
// ========================================

export interface ChatRepository {
  findConversation(
    conversationId: string,
  ): Promise<ConversationRecord | null>;

  findMember(
    conversationId: string,
    userId: string,
  ): Promise<ConversationMemberRecord | null>;

  listConversations(
    userId: string,
  ): Promise<ConversationRecord[]>;

  listMembers(
    conversationId: string,
  ): Promise<ConversationMemberRecord[]>;

  listMessages(
    conversationId: string,
    userId: string,
  ): Promise<MessageRecord[]>;

  getOrCreateDirectConversation(
    userId: string,
    friendId: string,
  ): Promise<ConversationRecord>;

  createGroupConversation(
    creatorId: string,
    name: string,
    friendIds: string[],
  ): Promise<ConversationRecord>;

    insertMessage(
    conversationId: string,
    senderId: string,
    content: string,
  ): Promise<MessageRecord | null>;

  removeGroupMember(
    conversationId: string,
    adminId: string,
    memberId: string,
  ): Promise<boolean>;

  // A member leaves a group on their own (22.9). Null when they weren't in it.
  leaveGroup(
    conversationId: string,
    userId: string,
  ): Promise<LeaveGroupResult | null>;

  addGroupMember(
    conversationId: string,
    adminId: string,
    memberId: string,
  ): Promise<boolean>;

  promoteGroupMember(
    conversationId: string,
    adminId: string,
    memberId: string,
  ): Promise<boolean>;

    updateGroupName(
    conversationId: string,
    adminId: string,
    name: string,
  ): Promise<boolean>;

    updateGroupPicture(
    conversationId: string,
    adminId: string,
    avatarUrl: string,
  ): Promise<boolean>;

    updateRetention(
    conversationId: string,
    userId: string,
    retentionSeconds: number,
  ): Promise<boolean>;

  deleteExpiredMessages(): Promise<number>;
}

// ========================================
// PostgreSQL Row Types
// ========================================

interface ConversationRow
  extends Omit<ConversationRecord, "created_at" | "updated_at"> {
  created_at: Date | string;
  updated_at: Date | string;
}

interface ConversationMemberRow
  extends Omit<ConversationMemberRecord, "joined_at"> {
  joined_at: Date | string;
}

interface MessageRow
  extends Omit<MessageRecord, "created_at" | "expires_at"> {
  created_at: Date | string;
  expires_at: Date | string;
}

// ========================================
// Row Conversion Helpers
// ========================================

function conversationRecord(
  row: ConversationRow,
): ConversationRecord {
  return {
    ...row,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

function memberRecord(
  row: ConversationMemberRow,
): ConversationMemberRecord {
  return {
    ...row,
    joined_at: new Date(row.joined_at).toISOString(),
  };
}

function messageRecord(
  row: MessageRow,
): MessageRecord {
  return {
    ...row,
    created_at: new Date(row.created_at).toISOString(),
    expires_at: new Date(row.expires_at).toISOString(),
  };
}

// ========================================
// PostgreSQL Chat Repository
// ========================================

export function createPostgresChatRepository(
  pool: Pool,
): ChatRepository {
  return {

    // Create or retrieve a direct conversation.
    async getOrCreateDirectConversation(userId, friendId) {
      const firstId = userId.toLowerCase();
      const secondId = friendId.toLowerCase();

      if (firstId === secondId) {
        throw new Error(
          "Cannot create a direct conversation with yourself.",
        );
      }

      const pair = [firstId, secondId].sort();
      const lockKey = `direct-chat:${pair.join(":")}`;

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        // Prevent concurrent requests from creating
        // duplicate direct conversations.
        await client.query(
          `SELECT pg_advisory_xact_lock(
             hashtextextended($1::text, 0)
           )`,
          [lockKey],
        );

        const existing = await client.query<ConversationRow>(
          `SELECT c.*
           FROM conversations c
           JOIN conversation_members a
             ON a.conversation_id = c.id
           JOIN conversation_members b
             ON b.conversation_id = c.id
           WHERE c.type = 'direct'
             AND a.user_id = $1
             AND b.user_id = $2
           ORDER BY c.created_at, c.id
           LIMIT 1`,
          [firstId, secondId],
        );

        if (existing.rows[0]) {
          await client.query("COMMIT");
          return conversationRecord(existing.rows[0]);
        }

        const conversationId = randomUUID();

        const created = await client.query<ConversationRow>(
          `INSERT INTO conversations (
             id,
             type,
             created_by
           )
           VALUES ($1, 'direct', $2)
           RETURNING *`,
          [conversationId, firstId],
        );

        await client.query(
          `INSERT INTO conversation_members (
             conversation_id,
             user_id,
             role
           )
           VALUES
             ($1, $2, 'member'),
             ($1, $3, 'member')`,
          [conversationId, firstId, secondId],
        );

        const conversation = conversationRecord(
          created.rows[0],
        );

        await client.query("COMMIT");

        return conversation;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

        // Create a group conversation.
    async createGroupConversation(
      creatorId,
      name,
      friendIds,
    ) {
      const ownerId = creatorId.toLowerCase();
      const conversationId = randomUUID();
      const groupName = name.trim();

      // Remove duplicate members and exclude the creator.
      const members = [
        ...new Set(friendIds.map((id) => id.toLowerCase())),
      ].filter((id) => id !== ownerId);

      if (!groupName || groupName.length > 100) {
        throw new Error(
          "Group name must contain between 1 and 100 characters.",
        );
      }

      if (members.length === 0) {
        throw new Error(
          "A group must have at least one invited member.",
        );
      }

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        const created = await client.query<ConversationRow>(
          `INSERT INTO conversations (
             id,
             type,
             name,
             created_by
           )
           VALUES ($1, 'group', $2, $3)
           RETURNING *`,
          [conversationId, groupName, ownerId],
        );

        // The creator becomes a group administrator.
        await client.query(
          `INSERT INTO conversation_members (
             conversation_id,
             user_id,
             role
           )
           VALUES ($1, $2, 'admin')`,
          [conversationId, ownerId],
        );

        // Add the invited users as regular members.
        await client.query(
          `INSERT INTO conversation_members (
             conversation_id,
             user_id,
             role
           )
           SELECT $1::uuid, member_id, 'member'
           FROM unnest($2::uuid[]) AS members(member_id)`,
          [conversationId, members],
        );

        const conversation = conversationRecord(
          created.rows[0],
        );

        await client.query("COMMIT");

        return conversation;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },



    // Retrieve a conversation by its ID.
    async findConversation(conversationId) {
      const result = await pool.query<ConversationRow>(
        `SELECT *
         FROM conversations
         WHERE id = $1`,
        [conversationId],
      );

      return result.rows[0]
        ? conversationRecord(result.rows[0])
        : null;
    },

    // Retrieve a conversation member.
    async findMember(conversationId, userId) {
      const result = await pool.query<ConversationMemberRow>(
        `SELECT *
         FROM conversation_members
         WHERE conversation_id = $1
           AND user_id = $2`,
        [conversationId, userId],
      );

      return result.rows[0]
        ? memberRecord(result.rows[0])
        : null;
    },

    // Retrieve all conversations belonging to a user.
    async listConversations(userId) {
      const result = await pool.query<ConversationRow>(
        `SELECT c.*
         FROM conversations c
         JOIN conversation_members cm
           ON cm.conversation_id = c.id
         WHERE cm.user_id = $1
         ORDER BY c.updated_at DESC, c.id`,
        [userId],
      );

      return result.rows.map(conversationRecord);
    },

    // Retrieve all members of a conversation.
    async listMembers(conversationId) {
      const result = await pool.query<ConversationMemberRow>(
        `SELECT *
         FROM conversation_members
         WHERE conversation_id = $1
         ORDER BY joined_at ASC, user_id ASC`,
        [conversationId],
      );

      return result.rows.map(memberRecord);
    },

    // Retrieve unexpired messages for a current member.
    async listMessages(conversationId, userId) {
      const result = await pool.query<MessageRow>(
        `SELECT m.*
         FROM messages m
         JOIN conversation_members cm
           ON cm.conversation_id = m.conversation_id
         WHERE m.conversation_id = $1
           AND cm.user_id = $2
           AND m.expires_at > NOW()
         ORDER BY m.created_at ASC, m.id ASC`,
        [conversationId, userId],
      );

      return result.rows.map(messageRecord);
    },

        // Insert a message from a current conversation member.
    async insertMessage(conversationId, senderId, content) {
      const messageId = randomUUID();
      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        // Serialize conversation changes.
        const conversation = await client.query(
          `SELECT id
           FROM conversations
           WHERE id = $1
           FOR UPDATE`,
          [conversationId],
        );

        if (conversation.rows.length === 0) {
          await client.query("ROLLBACK");
          return null;
        }

        const result = await client.query<MessageRow>(
          `INSERT INTO messages (
             id,
             conversation_id,
             sender_id,
             content,
             created_at,
             expires_at
           )
           SELECT
             $1::uuid,
             c.id,
             cm.user_id,
             $4::text,
             statement_timestamp(),
             statement_timestamp() +
               (
                 CASE
                   WHEN c.type = 'group'
                     THEN c.retention_seconds
                   ELSE cm.retention_seconds
                 END * INTERVAL '1 second'
               )
           FROM conversations c
           JOIN conversation_members cm
             ON cm.conversation_id = c.id
           WHERE c.id = $2
             AND cm.user_id = $3
           RETURNING *`,
          [messageId, conversationId, senderId, content],
        );

        // Reject messages from non-members.
        if (!result.rows[0]) {
          await client.query("ROLLBACK");
          return null;
        }

        // Move the conversation up in the chat list.
        await client.query(
          `UPDATE conversations
           SET updated_at = GREATEST(
             updated_at,
             statement_timestamp()
           )
           WHERE id = $1`,
          [conversationId],
        );

        const message = messageRecord(result.rows[0]);

        await client.query("COMMIT");

        return message;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

        // Remove a member from a group conversation.
    async removeGroupMember(
      conversationId,
      adminId,
      memberId,
    ) {
      if (adminId.toLowerCase() === memberId.toLowerCase()) {
        return false;
      }

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        // Lock the group to coordinate membership changes
        // with concurrent message insertion.
        const group = await client.query(
          `SELECT id
           FROM conversations
           WHERE id = $1
             AND type = 'group'
           FOR UPDATE`,
          [conversationId],
        );

        if (!group.rows[0]) {
          await client.query("ROLLBACK");
          return false;
        }

        // Only an existing group admin can remove a member.
        const result = await client.query(
          `DELETE FROM conversation_members AS target
           WHERE target.conversation_id = $1
             AND target.user_id = $3
             AND EXISTS (
               SELECT 1
               FROM conversation_members AS admin
               WHERE admin.conversation_id = $1
                 AND admin.user_id = $2
                 AND admin.role = 'admin'
             )`,
          [conversationId, adminId, memberId],
        );

        await client.query("COMMIT");

        return (result.rowCount ?? 0) > 0;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    // A member leaves a group. The last member out deletes the group (its
    // messages go with it); if no admin is left, the earliest-joined member
    // becomes admin so someone can still manage it.
    async leaveGroup(conversationId, userId) {
      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        // Lock the group so two people leaving at once can't both skip the
        // admin handover.
        const group = await client.query(
          `SELECT id
           FROM conversations
           WHERE id = $1
             AND type = 'group'
           FOR UPDATE`,
          [conversationId],
        );

        if (!group.rows[0]) {
          await client.query("ROLLBACK");
          return null;
        }

        const left = await client.query(
          `DELETE FROM conversation_members
           WHERE conversation_id = $1
             AND user_id = $2`,
          [conversationId, userId],
        );

        if ((left.rowCount ?? 0) === 0) {
          await client.query("ROLLBACK");
          return null;
        }

        const remaining = await client.query<{ user_id: string; role: ConversationRole }>(
          `SELECT user_id, role
           FROM conversation_members
           WHERE conversation_id = $1
           ORDER BY joined_at ASC, user_id ASC`,
          [conversationId],
        );

        let deleted = false;
        let promoted: string | null = null;

        if (remaining.rows.length === 0) {
          await client.query(
            `DELETE FROM conversations WHERE id = $1`,
            [conversationId],
          );
          deleted = true;
        } else if (!remaining.rows.some((row) => row.role === "admin")) {
          promoted = remaining.rows[0].user_id;
          await client.query(
            `UPDATE conversation_members
             SET role = 'admin'
             WHERE conversation_id = $1
               AND user_id = $2`,
            [conversationId, promoted],
          );
        }

        if (!deleted) {
          await client.query(
            `UPDATE conversations SET updated_at = NOW() WHERE id = $1`,
            [conversationId],
          );
        }

        await client.query("COMMIT");

        return { deleted, promoted };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

        // Add a member to an existing group conversation.
    async addGroupMember(
      conversationId,
      adminId,
      memberId,
    ) {
      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        // Lock the group before changing membership.
        const group = await client.query(
          `SELECT id
           FROM conversations
           WHERE id = $1
             AND type = 'group'
           FOR UPDATE`,
          [conversationId],
        );

        if (!group.rows[0]) {
          await client.query("ROLLBACK");
          return false;
        }

        // Only existing group administrators can add members.
        const result = await client.query(
          `INSERT INTO conversation_members (
             conversation_id,
             user_id,
             role
           )
           SELECT $1::uuid, $3::uuid, 'member'
           WHERE EXISTS (
             SELECT 1
             FROM conversation_members
             WHERE conversation_id = $1
               AND user_id = $2
               AND role = 'admin'
           )
           ON CONFLICT (conversation_id, user_id)
           DO NOTHING`,
          [conversationId, adminId, memberId],
        );

        await client.query("COMMIT");

        return (result.rowCount ?? 0) > 0;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

        // Promote an existing group member to administrator.
    async promoteGroupMember(
      conversationId,
      adminId,
      memberId,
    ) {
      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        // Lock the group before modifying member roles.
        const group = await client.query(
          `SELECT id
           FROM conversations
           WHERE id = $1
             AND type = 'group'
           FOR UPDATE`,
          [conversationId],
        );

        if (!group.rows[0]) {
          await client.query("ROLLBACK");
          return false;
        }

        // Only an existing administrator can promote members.
        const result = await client.query(
          `UPDATE conversation_members AS target
           SET role = 'admin'
           WHERE target.conversation_id = $1
             AND target.user_id = $3
             AND target.role = 'member'
             AND EXISTS (
               SELECT 1
               FROM conversation_members AS admin
               WHERE admin.conversation_id = $1
                 AND admin.user_id = $2
                 AND admin.role = 'admin'
             )`,
          [conversationId, adminId, memberId],
        );

        await client.query("COMMIT");

        return (result.rowCount ?? 0) > 0;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

        // Update the name of a group conversation.
    async updateGroupName(
      conversationId,
      adminId,
      name,
    ) {
      const groupName = name.trim();

      if (!groupName || groupName.length > 100) {
        return false;
      }

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        // Lock the group before updating its settings.
        const group = await client.query(
          `SELECT id
           FROM conversations
           WHERE id = $1
             AND type = 'group'
           FOR UPDATE`,
          [conversationId],
        );

        if (!group.rows[0]) {
          await client.query("ROLLBACK");
          return false;
        }

        // Only group administrators can rename the group.
        const result = await client.query(
          `UPDATE conversations
           SET name = $3,
               updated_at = statement_timestamp()
           WHERE id = $1
             AND type = 'group'
             AND EXISTS (
               SELECT 1
               FROM conversation_members
               WHERE conversation_id = $1
                 AND user_id = $2
                 AND role = 'admin'
             )`,
          [conversationId, adminId, groupName],
        );

        await client.query("COMMIT");

        return (result.rowCount ?? 0) > 0;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

        // Update the profile picture of a group conversation.
    async updateGroupPicture(
      conversationId,
      adminId,
      avatarUrl,
    ) {
      const picture = avatarUrl.trim();

      if (!picture || picture.length > 2048) {
        return false;
      }

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        // Lock the group before updating its picture.
        const group = await client.query(
          `SELECT id
           FROM conversations
           WHERE id = $1
             AND type = 'group'
           FOR UPDATE`,
          [conversationId],
        );

        if (!group.rows[0]) {
          await client.query("ROLLBACK");
          return false;
        }

        // Only group administrators can update the picture.
        const result = await client.query(
          `UPDATE conversations
           SET avatar_url = $3,
               updated_at = statement_timestamp()
           WHERE id = $1
             AND type = 'group'
             AND EXISTS (
               SELECT 1
               FROM conversation_members
               WHERE conversation_id = $1
                 AND user_id = $2
                 AND role = 'admin'
             )`,
          [conversationId, adminId, picture],
        );

        await client.query("COMMIT");

        return (result.rowCount ?? 0) > 0;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

        // Update message retention preferences.
    async updateRetention(
      conversationId,
      userId,
      retentionSeconds,
    ) {
      const allowedRetention = [
        3600,     // 1 hour
        86400,    // 24 hours
        604800,   // 7 days
        2592000,  // 30 days
      ];

      if (!allowedRetention.includes(retentionSeconds)) {
        return false;
      }

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        // Lock the conversation before changing retention.
        const conversation = await client.query<{
          type: ConversationType;
        }>(
          `SELECT type
           FROM conversations
           WHERE id = $1
           FOR UPDATE`,
          [conversationId],
        );

        const current = conversation.rows[0];

        if (!current) {
          await client.query("ROLLBACK");
          return false;
        }

        if (current.type === "direct") {
          // Users control the lifetime of their own messages.
          const result = await client.query(
            `UPDATE conversation_members
             SET retention_seconds = $3
             WHERE conversation_id = $1
               AND user_id = $2`,
            [conversationId, userId, retentionSeconds],
          );

          await client.query("COMMIT");

          return (result.rowCount ?? 0) > 0;
        }

        // Only group administrators can change shared retention.
        const result = await client.query(
          `UPDATE conversations
           SET retention_seconds = $3,
               updated_at = statement_timestamp()
           WHERE id = $1
             AND type = 'group'
             AND EXISTS (
               SELECT 1
               FROM conversation_members
               WHERE conversation_id = $1
                 AND user_id = $2
                 AND role = 'admin'
             )`,
          [conversationId, userId, retentionSeconds],
        );

        await client.query("COMMIT");

        return (result.rowCount ?? 0) > 0;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    // Delete expired messages.
    async deleteExpiredMessages() {
      const result = await pool.query(
        `DELETE FROM messages
         WHERE expires_at <= NOW()`,
      );

      return result.rowCount ?? 0;
    },
  };
}