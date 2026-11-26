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
  createPending(requesterId: string, addresseeId: string): Promise<FriendshipRecord>;
  findBetween(userId: string, otherUserId: string): Promise<FriendshipRecord | null>;
}

function duplicate(): ApplicationError {
  return new ApplicationError("CONFLICT", "A friend request or friendship already exists.");
}

function distinctUsers(first: string, second: string): void {
  if (first === second) {
    throw new ApplicationError("VALIDATION_ERROR", "You cannot add yourself as a friend.");
  }
}

export function createMemoryFriendshipRepository(): FriendshipRepository {
  const friendships = new Map<string, FriendshipRecord>();
  const key = (first: string, second: string) => [first, second].sort().join(":");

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
      const row = friendships.get(key(userId.toLowerCase(), otherUserId.toLowerCase()));
      return row ? { ...row } : null;
    },
  };
}

interface FriendshipRow extends Omit<FriendshipRecord, "created_at" | "accepted_at"> {
  created_at: Date | string;
  accepted_at: Date | string | null;
}

const columns = "id, requester_id, addressee_id, status, created_at, accepted_at";

function record(row: FriendshipRow): FriendshipRecord {
  return {
    ...row,
    created_at: new Date(row.created_at).toISOString(),
    accepted_at: row.accepted_at === null ? null : new Date(row.accepted_at).toISOString(),
  };
}

export function createPostgresFriendshipRepository(pool: Pool): FriendshipRepository {
  return {
    async createPending(requesterId, addresseeId) {
      requesterId = requesterId.toLowerCase();
      addresseeId = addresseeId.toLowerCase();
      distinctUsers(requesterId, addresseeId);
      // The unique pair index in 011_friendships.sql prevents concurrent
      // requests, including requests sent in opposite directions.
      const result = await pool.query<FriendshipRow>(
        `INSERT INTO friendships (id, requester_id, addressee_id, status)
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
        `SELECT ${columns} FROM friendships
         WHERE LEAST(requester_id, addressee_id) = LEAST($1::uuid, $2::uuid)
           AND GREATEST(requester_id, addressee_id) = GREATEST($1::uuid, $2::uuid)`,
        [userId, otherUserId],
      );
      return result.rows[0] ? record(result.rows[0]) : null;
    },
  };
}
