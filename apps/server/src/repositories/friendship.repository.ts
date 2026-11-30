import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { ApplicationError } from "../errors";

export type FriendshipStatus = "pending" | "accepted";

export interface FriendshipRecord {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: FriendshipStatus;
  created_at: string;
  accepted_at: string | null;
}

export interface FriendshipRepository {
  createPending(
    requesterId: string,
    addresseeId: string,
  ): Promise<FriendshipRecord>;

  findBetween(
    userId: string,
    otherUserId: string,
  ): Promise<FriendshipRecord | null>;

  findById(id: string): Promise<FriendshipRecord | null>;

  listIncoming(userId: string): Promise<FriendshipRecord[]>;

  listFriends(userId: string): Promise<FriendshipRecord[]>;

  acceptPending(
    id: string,
    addresseeId: string,
  ): Promise<FriendshipRecord | null>;

  declinePending(
    id: string,
    addresseeId: string,
  ): Promise<boolean>;

  removeAccepted(
    userId: string,
    otherUserId: string,
  ): Promise<boolean>;

  // Removes a pending request or an accepted friendship,
  // whichever direction it was sent in.
  removeBetween(
    userId: string,
    otherUserId: string,
  ): Promise<boolean>;
}

function duplicate(): ApplicationError {
  return new ApplicationError(
    "CONFLICT",
    "A friend request or friendship already exists.",
  );
}

function distinctUsers(first: string, second: string): void {
  if (first === second) {
    throw new ApplicationError(
      "VALIDATION_ERROR",
      "You cannot add yourself as a friend.",
    );
  }
}

// In-memory repository for development and testing.

export function createMemoryFriendshipRepository(): FriendshipRepository {
  const friendships = new Map<string, FriendshipRecord>();

  const key = (first: string, second: string) =>
    [first.toLowerCase(), second.toLowerCase()].sort().join(":");

  return {
    async createPending(requesterId, addresseeId) {
      requesterId = requesterId.toLowerCase();
      addresseeId = addresseeId.toLowerCase();

      distinctUsers(requesterId, addresseeId);

      const pair = key(requesterId, addresseeId);

      if (friendships.has(pair)) throw duplicate();

      const row: FriendshipRecord = {
        id: randomUUID(),
        requester_id: requesterId,
        addressee_id: addresseeId,
        status: "pending",
        created_at: new Date().toISOString(),
        accepted_at: null,
      };

      friendships.set(pair, row);

      return { ...row };
    },

    async findBetween(userId, otherUserId) {
      const row = friendships.get(key(userId, otherUserId));

      return row ? { ...row } : null;
    },

    async findById(id) {
      const row = [...friendships.values()].find(
        (item) => item.id === id.toLowerCase(),
      );

      return row ? { ...row } : null;
    },

    async listIncoming(userId) {
      userId = userId.toLowerCase();

      return [...friendships.values()]
        .filter(
          (row) =>
            row.addressee_id === userId &&
            row.status === "pending",
        )
        .sort((a, b) =>
          b.created_at.localeCompare(a.created_at),
        )
        .map((row) => ({ ...row }));
    },

    async listFriends(userId) {
      userId = userId.toLowerCase();

      return [...friendships.values()]
        .filter(
          (row) =>
            row.status === "accepted" &&
            (row.requester_id === userId ||
              row.addressee_id === userId),
        )
        .sort((a, b) =>
          (b.accepted_at ?? "").localeCompare(
            a.accepted_at ?? "",
          ),
        )
        .map((row) => ({ ...row }));
    },

    async acceptPending(id, addresseeId) {
      id = id.toLowerCase();
      addresseeId = addresseeId.toLowerCase();

      const row = [...friendships.values()].find(
        (item) =>
          item.id === id &&
          item.addressee_id === addresseeId &&
          item.status === "pending",
      );

      if (!row) return null;

      row.status = "accepted";
      row.accepted_at = new Date().toISOString();

      return { ...row };
    },

    async declinePending(id, addresseeId) {
      id = id.toLowerCase();
      addresseeId = addresseeId.toLowerCase();

      for (const [pair, row] of friendships) {
        if (
          row.id === id &&
          row.addressee_id === addresseeId &&
          row.status === "pending"
        ) {
          friendships.delete(pair);
          return true;
        }
      }

      return false;
    },

    async removeAccepted(userId, otherUserId) {
      const pair = key(userId, otherUserId);
      const row = friendships.get(pair);

      if (!row || row.status !== "accepted") {
        return false;
      }

      return friendships.delete(pair);
    },

    async removeBetween(userId, otherUserId) {
      return friendships.delete(key(userId, otherUserId));
    },
  };
}

// PostgreSQL row conversion.

interface FriendshipRow
  extends Omit<FriendshipRecord, "created_at" | "accepted_at"> {
  created_at: Date | string;
  accepted_at: Date | string | null;
}

const columns =
  "id, requester_id, addressee_id, status, created_at, accepted_at";

function record(row: FriendshipRow): FriendshipRecord {
  return {
    ...row,
    created_at: new Date(row.created_at).toISOString(),
    accepted_at:
      row.accepted_at === null
        ? null
        : new Date(row.accepted_at).toISOString(),
  };
}

// PostgreSQL repository for the application.

export function createPostgresFriendshipRepository(
  pool: Pool,
): FriendshipRepository {
  return {
    async createPending(requesterId, addresseeId) {
      requesterId = requesterId.toLowerCase();
      addresseeId = addresseeId.toLowerCase();

      distinctUsers(requesterId, addresseeId);

      // The unique pair index in 012_friendships.sql
      // prevents concurrent and reversed requests.

      const result = await pool.query<FriendshipRow>(
        `INSERT INTO friendships
           (id, requester_id, addressee_id, status)
         VALUES ($1, $2, $3, 'pending')
         ON CONFLICT DO NOTHING
         RETURNING ${columns}`,
        [randomUUID(), requesterId, addresseeId],
      );

      if (!result.rows[0]) throw duplicate();

      return record(result.rows[0]);
    },

    async findBetween(userId, otherUserId) {
      const result = await pool.query<FriendshipRow>(
        `SELECT ${columns}
         FROM friendships
         WHERE LEAST(requester_id, addressee_id)
           = LEAST($1::uuid, $2::uuid)
           AND GREATEST(requester_id, addressee_id)
           = GREATEST($1::uuid, $2::uuid)`,
        [userId, otherUserId],
      );

      return result.rows[0]
        ? record(result.rows[0])
        : null;
    },

    async findById(id) {
      const result = await pool.query<FriendshipRow>(
        `SELECT ${columns}
         FROM friendships
         WHERE id = $1`,
        [id],
      );

      return result.rows[0]
        ? record(result.rows[0])
        : null;
    },

    async listIncoming(userId) {
      const result = await pool.query<FriendshipRow>(
        `SELECT ${columns}
         FROM friendships
         WHERE addressee_id = $1
           AND status = 'pending'
         ORDER BY created_at DESC`,
        [userId],
      );

      return result.rows.map(record);
    },

    async listFriends(userId) {
      const result = await pool.query<FriendshipRow>(
        `SELECT ${columns}
         FROM friendships
         WHERE status = 'accepted'
           AND (
             requester_id = $1
             OR addressee_id = $1
           )
         ORDER BY accepted_at DESC`,
        [userId],
      );

      return result.rows.map(record);
    },

    async acceptPending(id, addresseeId) {
      const result = await pool.query<FriendshipRow>(
        `UPDATE friendships
         SET status = 'accepted',
             accepted_at = NOW()
         WHERE id = $1
           AND addressee_id = $2
           AND status = 'pending'
         RETURNING ${columns}`,
        [id, addresseeId],
      );

      return result.rows[0]
        ? record(result.rows[0])
        : null;
    },

    async declinePending(id, addresseeId) {
      const result = await pool.query(
        `DELETE FROM friendships
         WHERE id = $1
           AND addressee_id = $2
           AND status = 'pending'`,
        [id, addresseeId],
      );

      return (result.rowCount ?? 0) > 0;
    },

    async removeAccepted(userId, otherUserId) {
      const result = await pool.query(
        `DELETE FROM friendships
         WHERE status = 'accepted'
           AND (
             (requester_id = $1 AND addressee_id = $2)
             OR
             (requester_id = $2 AND addressee_id = $1)
           )`,
        [userId, otherUserId],
      );

      return (result.rowCount ?? 0) > 0;
    },

    async removeBetween(userId, otherUserId) {
      const result = await pool.query(
        `DELETE FROM friendships
         WHERE (requester_id = $1 AND addressee_id = $2)
            OR (requester_id = $2 AND addressee_id = $1)`,
        [userId.toLowerCase(), otherUserId.toLowerCase()],
      );

      return (result.rowCount ?? 0) > 0;
    },
  };
}
