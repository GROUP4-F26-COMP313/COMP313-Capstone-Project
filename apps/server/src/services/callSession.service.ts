import { ApplicationError } from "../errors";
import type {
  CallKind,
  CallPath,
  CallSessionRecord,
  CallSessionRepository,
} from "../repositories/callSession.repository";
import type { AccountRecord, AccountRepository } from "../types";

// Records call session metadata (FR-009). This is not the login session in
// session.service.ts.
//
// The call code drives it in this order:
//   start          when the call screen opens for the matched users (FR-005, FR-007)
//   markConnected  when media flows, with the path in use; again if the path changes
//   participantLeft when one person's socket drops before the call ends
//   end            on hang-up or when the last socket closes (FR-008)
//
// The browser can read one ended call for the feedback screen. It still cannot
// write its own call history.

// BR-013: early drop-off means a socket duration under 5 seconds.
export const EARLY_DROPOFF_MS = 5_000;

// domain.md: a queue session has exactly two participants, a group at most 5.
const PARTICIPANT_LIMITS: Record<CallKind, { min: number; max: number }> = {
  queue: { min: 2, max: 2 },
  friend: { min: 2, max: 2 },
  group: { min: 2, max: 5 },
  // FR-016: a re-request is a one-to-one call.
  rerequest: { min: 2, max: 2 },
};

const CALL_PATHS: readonly CallPath[] = ["direct", "relay"];

// GET /sessions returns at most this many of the caller's most recent calls.
export const HISTORY_LIMIT = 50;

export interface CallHistoryItem {
  session: CallSessionRecord;
  partners: AccountRecord[];
}

export interface StartCallInput {
  kind: CallKind;
  participants: { userId: string; queuedAt?: string | null }[];
}

export function createCallSessionService(
  calls: CallSessionRepository,
  accounts: AccountRepository,
) {
  async function load(sessionId: string): Promise<CallSessionRecord> {
    const session = await calls.find(sessionId);
    if (!session) {
      throw new ApplicationError("NOT_FOUND", "Call session not found.");
    }
    return session;
  }

  return {
    find(sessionId: string): Promise<CallSessionRecord | null> {
      return calls.find(sessionId);
    },

    // The call the feedback screen opens. Only an ended call the caller took
    // part in, and only when there is exactly one other participant. A call
    // that is missing, still in progress, or not theirs returns null so the
    // screen does not open. Nothing is stored.
    async feedback(userId: string, sessionId: string): Promise<CallHistoryItem | null> {
      const session = await calls.find(sessionId);
      if (!session?.ended_at || !session.participants.some((row) => row.user_id === userId)) {
        return null;
      }
      const partners = await others(accounts, session, userId);
      if (partners.length !== 1) return null;
      return { session, partners };
    },

    // The caller's own ended calls (NFR-013: never another user's history).
    // Calls that never connected are included; the client labels them.
    async history(userId: string): Promise<CallHistoryItem[]> {
      const sessions = await calls.listEndedForUser(userId, HISTORY_LIMIT);
      const items: CallHistoryItem[] = [];
      for (const session of sessions) {
        items.push({ session, partners: await others(accounts, session, userId) });
      }
      return items;
    },

    async start(input: StartCallInput, at: Date = new Date()): Promise<CallSessionRecord> {
      const limits = PARTICIPANT_LIMITS[input.kind];
      if (!limits) {
        throw new ApplicationError("VALIDATION_ERROR", "Unknown call kind.");
      }
      const count = input.participants.length;
      if (count < limits.min || count > limits.max) {
        throw new ApplicationError(
          "VALIDATION_ERROR",
          limits.min === limits.max
            ? `A ${input.kind} call has exactly ${limits.min} participants.`
            : `A ${input.kind} call has ${limits.min} to ${limits.max} participants.`,
        );
      }
      const userIds = new Set(input.participants.map((row) => row.userId));
      if (userIds.size !== count) {
        throw new ApplicationError("VALIDATION_ERROR", "A participant can join a call only once.");
      }
      const startedAt = timestamp(at);
      const participants = [];
      for (const row of input.participants) {
        if (!(await accounts.getByUserId(row.userId))) {
          throw new ApplicationError("USER_NOT_FOUND", "A call participant does not exist.");
        }
        const queuedAt = row.queuedAt ?? null;
        if (queuedAt !== null && !(Date.parse(queuedAt) <= Date.parse(startedAt))) {
          throw new ApplicationError(
            "VALIDATION_ERROR",
            "Queue join time must be a time before the call started.",
          );
        }
        participants.push({
          userId: row.userId,
          queuedAt: queuedAt === null ? null : new Date(queuedAt).toISOString(),
        });
      }
      return calls.create({ kind: input.kind, startedAt, participants });
    },

    async markConnected(sessionId: string, path: CallPath): Promise<CallSessionRecord> {
      if (!CALL_PATHS.includes(path)) {
        throw new ApplicationError("VALIDATION_ERROR", "Call path must be direct or relay.");
      }
      await load(sessionId);
      await calls.markConnected(sessionId, path);
      return load(sessionId);
    },

    async participantLeft(
      sessionId: string,
      userId: string,
      at: Date = new Date(),
    ): Promise<CallSessionRecord> {
      const session = await load(sessionId);
      if (!session.participants.some((row) => row.user_id === userId)) {
        throw new ApplicationError("NOT_FOUND", "That user is not in this call.");
      }
      await calls.markLeft(sessionId, userId, notBeforeStart(session, at));
      return load(sessionId);
    },

    // Ending an ended session returns it unchanged, so a second hang-up or a
    // late disconnect cannot overwrite the first result.
    async end(sessionId: string, at: Date = new Date()): Promise<CallSessionRecord> {
      const session = await load(sessionId);
      if (session.ended_at !== null) {
        return session;
      }
      const endedAt = notBeforeStart(session, at);
      const duration = Date.parse(endedAt) - Date.parse(session.started_at);
      await calls.finish(sessionId, endedAt, duration < EARLY_DROPOFF_MS);
      return load(sessionId);
    },
  };
}

export type CallSessionService = ReturnType<typeof createCallSessionService>;

async function others(
  accounts: AccountRepository,
  session: CallSessionRecord,
  userId: string,
): Promise<AccountRecord[]> {
  const partners: AccountRecord[] = [];
  for (const row of session.participants) {
    if (row.user_id === userId) continue;
    const partner = await accounts.getByUserId(row.user_id);
    if (partner) partners.push(partner);
  }
  return partners;
}

// Whether that participant was still in the call when it ended (FR-009).
export function stayedUntilEnd(session: CallSessionRecord, userId: string): boolean | null {
  const row = session.participants.find((item) => item.user_id === userId);
  if (!row || session.ended_at === null) {
    return null;
  }
  return row.left_at === null || Date.parse(row.left_at) >= Date.parse(session.ended_at);
}

function timestamp(at: Date): string {
  if (!(at instanceof Date) || Number.isNaN(at.getTime())) {
    throw new ApplicationError("VALIDATION_ERROR", "A valid time is required.");
  }
  return at.toISOString();
}

function notBeforeStart(session: CallSessionRecord, at: Date): string {
  const value = timestamp(at);
  if (Date.parse(value) < Date.parse(session.started_at)) {
    throw new ApplicationError("VALIDATION_ERROR", "That time is before the call started.");
  }
  return value;
}
