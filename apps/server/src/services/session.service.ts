import type { AccountRepository } from "../types";
import { readSession, signSession } from "../utils/sessionCookie";

const REVOKED_FOR_MS = 24 * 60 * 60 * 1000;

export function createSessionService(repository: AccountRepository, sessionSecret: string) {
  const revokedUntil = new Map<string, number>();
  return {
    sign(userId: string, googleSubject: string | null) {
      return signSession(userId, googleSubject, sessionSecret);
    },
    loadUser(token: string | null) {
      return loadUser(token, repository, sessionSecret, revokedUntil);
    },
    revokeToken(token: string) {
      revokeSessionToken(revokedUntil, token);
    },
  };
}

export type SessionService = ReturnType<typeof createSessionService>;

function currentSession(
  token: string | null,
  sessionSecret: string,
  revokedUntil: Map<string, number>,
) {
  if (!token || isSessionRevoked(revokedUntil, token)) {
    return null;
  }
  return readSession(token, sessionSecret);
}

async function loadUser(
  token: string | null,
  repository: AccountRepository,
  sessionSecret: string,
  revokedUntil: Map<string, number>,
) {
  const session = currentSession(token, sessionSecret, revokedUntil);
  if (!session) {
    return null;
  }
  const record = await repository.getByUserId(session.userId);
  // Logout may revoke the session while the account lookup is in flight.
  if (!record || !currentSession(token, sessionSecret, revokedUntil)) {
    return null;
  }
  if (session.googleSubject !== null && session.googleSubject !== record.user.google_subject) {
    return null;
  }
  return record;
}

function revokeSessionToken(revokedUntil: Map<string, number>, token: string, now = Date.now()): void {
  revokedUntil.set(token, now + REVOKED_FOR_MS);
  if (revokedUntil.size <= 500) {
    return;
  }
  for (const [key, until] of revokedUntil) {
    if (until <= now) {
      revokedUntil.delete(key);
    }
  }
}

function isSessionRevoked(revokedUntil: Map<string, number>, token: string, now = Date.now()): boolean {
  const until = revokedUntil.get(token);
  if (until === undefined) {
    return false;
  }
  if (until <= now) {
    revokedUntil.delete(token);
    return false;
  }
  return true;
}
