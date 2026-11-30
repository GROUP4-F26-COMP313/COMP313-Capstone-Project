import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

export interface BlockRecord {
  id: string;
  blocker_id: string;
  blocked_id: string;
  created_at: string;
}

export interface BlockRepository {
  // A second block in the same direction returns the existing row.
  create(blockerId: string, blockedId: string): Promise<BlockRecord>;
  listPairs(): Promise<Array<[string, string]>>;
  // Only the rows this user created, newest first.
  listForBlocker(blockerId: string): Promise<BlockRecord[]>;
  // The rows where this user is the one blocked. Server use only; never shown
  // to that user.
  listForBlocked(blockedId: string): Promise<BlockRecord[]>;
  exists(blockerId: string, blockedId: string): Promise<boolean>;
  // Removes only the row in this direction. False when there was none.
  remove(blockerId: string, blockedId: string): Promise<boolean>;
}

// The queue matcher is synchronous. This set is the list it reads.
// Either direction is the same pair.
export interface BlockDirectory {
  remember(blockerId: string, blockedId: string): void;
  isBlocked(first: string, second: string): boolean;
  forget(first: string, second: string): void;
}

export function createBlockDirectory(): BlockDirectory {
  const pairs = new Set<string>();
  return {
    remember(blockerId, blockedId) {
      pairs.add(pairKey(blockerId, blockedId));
    },
    isBlocked(first, second) {
      return pairs.has(pairKey(first, second));
    },
    forget(first, second) {
      pairs.delete(pairKey(first, second));
    },
  };
}

function pairKey(first: string, second: string) {
  const [left, right] = [first.toLowerCase(), second.toLowerCase()].sort();
  return `${left}:${right}`;
}

export function createMemoryBlockRepository(): BlockRepository {
  const rows = new Map<string, BlockRecord>();

  return {
    async create(blockerId, blockedId) {
      blockerId = blockerId.toLowerCase();
      blockedId = blockedId.toLowerCase();
      const key = `${blockerId}:${blockedId}`;
      const existing = rows.get(key);
      if (existing) return { ...existing };
      const row: BlockRecord = {
        id: randomUUID(),
        blocker_id: blockerId,
        blocked_id: blockedId,
        created_at: new Date().toISOString(),
      };
      rows.set(key, row);
      return { ...row };
    },
    async listPairs() {
      return [...rows.values()].map((row) => [row.blocker_id, row.blocked_id]);
    },
    async listForBlocker(blockerId) {
      blockerId = blockerId.toLowerCase();
      return [...rows.values()]
        .filter((row) => row.blocker_id === blockerId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((row) => ({ ...row }));
    },
    async listForBlocked(blockedId) {
      blockedId = blockedId.toLowerCase();
      return [...rows.values()]
        .filter((row) => row.blocked_id === blockedId)
        .map((row) => ({ ...row }));
    },
    async exists(blockerId, blockedId) {
      return rows.has(`${blockerId.toLowerCase()}:${blockedId.toLowerCase()}`);
    },
    async remove(blockerId, blockedId) {
      return rows.delete(`${blockerId.toLowerCase()}:${blockedId.toLowerCase()}`);
    },
  };
}

interface BlockRow {
  id: string;
  blocker_id: string;
  blocked_id: string;
  created_at: Date | string;
}

function record(row: BlockRow): BlockRecord {
  return {
    id: row.id,
    blocker_id: row.blocker_id,
    blocked_id: row.blocked_id,
    created_at: new Date(row.created_at).toISOString(),
  };
}

export function createPostgresBlockRepository(pool: Pool): BlockRepository {
  return {
    async create(blockerId, blockedId) {
      blockerId = blockerId.toLowerCase();
      blockedId = blockedId.toLowerCase();
      const inserted = await pool.query<BlockRow>(
        `INSERT INTO blocks (id, blocker_id, blocked_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (blocker_id, blocked_id) DO NOTHING
         RETURNING id, blocker_id, blocked_id, created_at`,
        [randomUUID(), blockerId, blockedId],
      );
      if (inserted.rows[0]) return record(inserted.rows[0]);
      const existing = await pool.query<BlockRow>(
        `SELECT id, blocker_id, blocked_id, created_at
         FROM blocks
         WHERE blocker_id = $1 AND blocked_id = $2`,
        [blockerId, blockedId],
      );
      return record(existing.rows[0]);
    },
    async listPairs() {
      const result = await pool.query<{ blocker_id: string; blocked_id: string }>(
        `SELECT blocker_id, blocked_id FROM blocks`,
      );
      return result.rows.map((row) => [row.blocker_id, row.blocked_id]);
    },
    async listForBlocker(blockerId) {
      const result = await pool.query<BlockRow>(
        `SELECT id, blocker_id, blocked_id, created_at
         FROM blocks
         WHERE blocker_id = $1
         ORDER BY created_at DESC`,
        [blockerId.toLowerCase()],
      );
      return result.rows.map(record);
    },
    async listForBlocked(blockedId) {
      const result = await pool.query<BlockRow>(
        `SELECT id, blocker_id, blocked_id, created_at
         FROM blocks
         WHERE blocked_id = $1`,
        [blockedId.toLowerCase()],
      );
      return result.rows.map(record);
    },
    async exists(blockerId, blockedId) {
      const result = await pool.query(
        `SELECT 1 FROM blocks WHERE blocker_id = $1 AND blocked_id = $2`,
        [blockerId.toLowerCase(), blockedId.toLowerCase()],
      );
      return (result.rowCount ?? 0) > 0;
    },
    async remove(blockerId, blockedId) {
      const result = await pool.query(
        `DELETE FROM blocks WHERE blocker_id = $1 AND blocked_id = $2`,
        [blockerId.toLowerCase(), blockedId.toLowerCase()],
      );
      return (result.rowCount ?? 0) > 0;
    },
  };
}
