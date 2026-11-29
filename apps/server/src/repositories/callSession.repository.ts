import { randomUUID } from "node:crypto";
import type { Pool, PoolClient, QueryResultRow } from "pg";

// Call session metadata for FR-009, stored in sql/005_call_sessions.sql.
// No field holds audio, video, or transcript text.

export type CallKind = "queue" | "friend" | "group" | "rerequest";
export type CallPath = "direct" | "relay";

export interface CallParticipantRecord {
  user_id: string;
  queued_at: string | null;
  left_at: string | null;
}

export interface CallSessionRecord {
  id: string;
  kind: CallKind;
  started_at: string;
  ended_at: string | null;
  path: CallPath | null;
  connected: boolean;
  early_dropoff: boolean;
  participants: CallParticipantRecord[];
}

export interface NewCallSessionInput {
  kind: CallKind;
  startedAt: string;
  participants: { userId: string; queuedAt: string | null }[];
}

// Every update is ignored once the session has ended, so a late or repeated
// call cannot overwrite the finished record.
export interface CallSessionRepository {
  create(input: NewCallSessionInput): Promise<CallSessionRecord>;
  find(id: string): Promise<CallSessionRecord | null>;
  // Ended sessions the user took part in, newest first.
  listEndedForUser(userId: string, limit: number): Promise<CallSessionRecord[]>;
  // True when both users took part in the same ended session.
  haveSharedEndedCall(userId: string, otherUserId: string): Promise<boolean>;
  // True when both users participated in a connected call, active or ended.
  haveSharedConnectedCall(userId: string, otherUserId: string): Promise<boolean>;
  markConnected(id: string, path: CallPath): Promise<void>;
  markLeft(id: string, userId: string, leftAt: string): Promise<void>;
  finish(id: string, endedAt: string, earlyDropoff: boolean): Promise<void>;
}

export function createMemoryCallSessionRepository(): CallSessionRepository {
  const sessions = new Map<string, CallSessionRecord>();

  // Same participant order as the Postgres query: queued_at, nulls last, then user_id.
  function copy(session: CallSessionRecord): CallSessionRecord {
    const participants = session.participants
      .map((row) => ({ ...row }))
      .sort(
        (left, right) =>
          (left.queued_at ?? "￿").localeCompare(right.queued_at ?? "￿") ||
          left.user_id.localeCompare(right.user_id),
      );
    return { ...session, participants };
  }

  function open(id: string): CallSessionRecord | null {
    const session = sessions.get(id);
    return session && session.ended_at === null ? session : null;
  }

  return {
    async create(input) {
      const session: CallSessionRecord = {
        id: randomUUID(),
        kind: input.kind,
        started_at: input.startedAt,
        ended_at: null,
        path: null,
        connected: false,
        early_dropoff: false,
        participants: input.participants.map((row) => ({
          user_id: row.userId,
          queued_at: row.queuedAt,
          left_at: null,
        })),
      };
      sessions.set(session.id, session);
      return copy(session);
    },
    async find(id) {
      const session = sessions.get(id);
      return session ? copy(session) : null;
    },
    async listEndedForUser(userId, limit) {
      return [...sessions.values()]
        .filter(
          (session) =>
            session.ended_at !== null &&
            session.participants.some((row) => row.user_id === userId),
        )
        .sort(
          (left, right) =>
            right.started_at.localeCompare(left.started_at) || left.id.localeCompare(right.id),
        )
        .slice(0, limit)
        .map(copy);
    },
    async haveSharedEndedCall(userId, otherUserId) {
      return [...sessions.values()].some(
        (session) =>
          session.ended_at !== null &&
          session.participants.some((row) => row.user_id === userId) &&
          session.participants.some((row) => row.user_id === otherUserId),
      );
    },
    async haveSharedConnectedCall(userId, otherUserId) {
      if (userId === otherUserId) return false;

      return [...sessions.values()].some(
        (session) =>
          session.connected &&
          session.participants.some((row) => row.user_id === userId) &&
          session.participants.some((row) => row.user_id === otherUserId),
      );
    },
    async markConnected(id, path) {
      const session = open(id);
      if (session) {
        session.connected = true;
        session.path = path;
      }
    },
    async markLeft(id, userId, leftAt) {
      const row = open(id)?.participants.find((item) => item.user_id === userId);
      if (row && row.left_at === null) {
        row.left_at = leftAt;
      }
    },
    async finish(id, endedAt, earlyDropoff) {
      const session = open(id);
      if (session) {
        session.ended_at = endedAt;
        session.early_dropoff = earlyDropoff;
      }
    },
  };
}

interface SessionRow extends QueryResultRow {
  id: string;
  kind: CallKind;
  started_at: Date | string;
  ended_at: Date | string | null;
  path: CallPath | null;
  connected: boolean;
  early_dropoff: boolean;
}

interface ParticipantRow extends QueryResultRow {
  user_id: string;
  queued_at: Date | string | null;
  left_at: Date | string | null;
}

export function createPostgresCallSessionRepository(pool: Pool): CallSessionRepository {
  return {
    async create(input) {
      const id = randomUUID();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          "INSERT INTO call_sessions (id, kind, started_at) VALUES ($1, $2, $3)",
          [id, input.kind, input.startedAt],
        );
        for (const row of input.participants) {
          await client.query(
            `INSERT INTO call_participants (session_id, user_id, queued_at)
             VALUES ($1, $2, $3)`,
            [id, row.userId, row.queuedAt],
          );
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      const created = await findSession(pool, id);
      if (!created) {
        throw new Error("Call session was not stored.");
      }
      return created;
    },
    async find(id) {
      return findSession(pool, id);
    },
    async listEndedForUser(userId, limit) {
      const ids = await pool.query<{ id: string }>(
        `SELECT s.id
         FROM call_sessions s
         JOIN call_participants p ON p.session_id = s.id
         WHERE p.user_id = $1 AND s.ended_at IS NOT NULL
         ORDER BY s.started_at DESC, s.id
         LIMIT $2`,
        [userId, limit],
      );
      const sessions: CallSessionRecord[] = [];
      for (const row of ids.rows) {
        const session = await findSession(pool, row.id);
        if (session) {
          sessions.push(session);
        }
      }
      return sessions;
    },
    async haveSharedEndedCall(userId, otherUserId) {
      const result = await pool.query(
        `SELECT 1
         FROM call_sessions s
         JOIN call_participants mine ON mine.session_id = s.id AND mine.user_id = $1
         JOIN call_participants theirs ON theirs.session_id = s.id AND theirs.user_id = $2
         WHERE s.ended_at IS NOT NULL
         LIMIT 1`,
        [userId, otherUserId],
      );
      return result.rows.length > 0;
    },
    async haveSharedConnectedCall(userId, otherUserId) {
      if (userId === otherUserId) return false;

      const result = await pool.query(
        `SELECT 1
         FROM call_sessions s
         JOIN call_participants mine ON mine.session_id = s.id AND mine.user_id = $1
         JOIN call_participants theirs ON theirs.session_id = s.id AND theirs.user_id = $2
         WHERE s.connected = TRUE
         LIMIT 1`,
        [userId, otherUserId],
      );
      return result.rows.length > 0;
    },
    async markConnected(id, path) {
      await pool.query(
        `UPDATE call_sessions SET connected = TRUE, path = $2
         WHERE id = $1 AND ended_at IS NULL`,
        [id, path],
      );
    },
    async markLeft(id, userId, leftAt) {
      await pool.query(
        `UPDATE call_participants SET left_at = $3
         WHERE session_id = $1 AND user_id = $2 AND left_at IS NULL
           AND EXISTS (SELECT 1 FROM call_sessions WHERE id = $1 AND ended_at IS NULL)`,
        [id, userId, leftAt],
      );
    },
    async finish(id, endedAt, earlyDropoff) {
      await pool.query(
        `UPDATE call_sessions SET ended_at = $2, early_dropoff = $3
         WHERE id = $1 AND ended_at IS NULL`,
        [id, endedAt, earlyDropoff],
      );
    },
  };
}

async function findSession(
  db: Pool | PoolClient,
  id: string,
): Promise<CallSessionRecord | null> {
  const session = await db.query<SessionRow>(
    `SELECT id, kind, started_at, ended_at, path, connected, early_dropoff
     FROM call_sessions WHERE id = $1`,
    [id],
  );
  const row = session.rows[0];
  if (!row) {
    return null;
  }
  const participants = await db.query<ParticipantRow>(
    `SELECT user_id, queued_at, left_at
     FROM call_participants WHERE session_id = $1
     ORDER BY queued_at NULLS LAST, user_id`,
    [id],
  );
  return {
    id: row.id,
    kind: row.kind,
    started_at: isoString(row.started_at),
    ended_at: row.ended_at === null ? null : isoString(row.ended_at),
    path: row.path,
    connected: row.connected,
    early_dropoff: row.early_dropoff,
    participants: participants.rows.map((item) => ({
      user_id: item.user_id,
      queued_at: item.queued_at === null ? null : isoString(item.queued_at),
      left_at: item.left_at === null ? null : isoString(item.left_at),
    })),
  };
}

function isoString(value: Date | string): string {
  return new Date(value).toISOString();
}
