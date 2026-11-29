import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { ApplicationError } from "../errors";
import type { CallKind } from "../repositories/callSession.repository";
import type { MatchParticipant, MatchRecord, MatchRepository } from "../repositories/match.repository";
import type { QueueEntry, QueueRepository } from "../repositories/queue.repository";
import type { PartnerProfile } from "../repositories/queue.repository";
import type { AccountRecord } from "../types";
import { createMatchmakingService } from "./matchmaking.service";

export interface MatchDetails {
  id: string;
  connection_id: string;
  target_language: string;
  partner: PartnerProfile;
}

export type QueueState =
  | { status: "idle"; entry: null }
  | { status: "waiting"; entry: QueueEntry }
  | { status: "matched"; entry: null; match: MatchDetails };

// The public profile a partner sees, built the same way for queue and invite calls.
export function partnerProfile(account: AccountRecord): PartnerProfile {
  return {
    user_id: account.user.id,
    display_name: account.user.display_name,
    username: account.user.username ?? "",
    native_language: account.profile.native_language ?? "",
    proficient: account.profile.proficient.map(
      ({ language, claimed_cefr, verified }) => ({
        language,
        claimed_cefr,
        verified,
      }),
    ),
    targets: [...account.profile.targets],
  };
}

export function createQueueService(
  repository: QueueRepository,
  matches: MatchRepository,
  isBlocked: (first: string, second: string) => boolean = () => false,
) {
  const connections = new Map<string, { userId: string; token: string }>();
  const disconnected = new Set<string>();
  const events = new EventEmitter();
  const matchmaking = createMatchmakingService(repository, matches, isBlocked);

  function getState(userId: string): QueueState {
    const match = matches.get(userId);
    if (match) {
      const participant = match.participants.find(person => person.user_id === userId)!;
      const partner = match.participants.find(person => person.user_id !== userId)!;
      return {
        status: "matched",
        entry: null,
        match: {
          id: match.id,
          connection_id: participant.connection_id,
          target_language: participant.target_language,
          partner: partner.profile,
        },
      };
    }
    const entry = repository.get(userId);
    if (!entry) return { status: "idle", entry: null };
    return {
      status: "waiting",
      entry: {
        id: entry.id,
        user_id: entry.user_id,
        target_languages: [...entry.target_languages],
        joined_at: entry.joined_at,
        connection_id: entry.connection_id,
      },
    };
  }

  function isBusy(userId: string): boolean {
    return Boolean(repository.get(userId) || matches.get(userId));
  }

  function notify(userId: string) {
    events.emit("state", userId, getState(userId));
  }

  function disconnect(connectionId: string, preserveMatch = false) {
    const connection = connections.get(connectionId);
    if (preserveMatch) disconnected.add(connectionId);
    else {
      connections.delete(connectionId);
      disconnected.delete(connectionId);
    }
    if (connection && repository.remove(connection.userId, connectionId)) notify(connection.userId);
    if (connection && !preserveMatch) {
      const match = matches.get(connection.userId);
      if (match?.participants.some(person => person.connection_id === connectionId)) {
        endMatch(connection.userId);
      }
    }
  }

  function endMatch(userId: string, reason = "left") {
    const match = matches.remove(userId);
    if (match) {
      for (const person of match.participants) {
        if (disconnected.delete(person.connection_id)) connections.delete(person.connection_id);
      }
      events.emit("ended", match, reason, userId);
      for (const participant of match.participants) notify(participant.user_id);
    }
  }

  return {
    events,
    getState,
    connect(connectionId: string, userId: string, token: string) {
      connections.set(connectionId, { userId, token });
      disconnected.delete(connectionId);
    },
    disconnect,
    join(account: AccountRecord, connectionId: unknown, targetLanguages: unknown) {
      const userId = account.user.id;
      if (typeof connectionId !== "string" || disconnected.has(connectionId) || connections.get(connectionId)?.userId !== userId) {
        throw new ApplicationError("SOCKET_REQUIRED", "Connect to the queue before joining.");
      }
      if (!account.user.username || !account.profile.native_language) {
        throw new ApplicationError("PROFILE_REQUIRED", "Save a username and native language in your profile first.");
      }
      if (account.profile.banned_until && Date.parse(account.profile.banned_until) > Date.now()) {
        throw new ApplicationError("BANNED", "You cannot join the queue while your account is suspended.");
      }
      if (
        !Array.isArray(targetLanguages) ||
        targetLanguages.length === 0 ||
        targetLanguages.some(language => typeof language !== "string" || !account.profile.targets.includes(language)) ||
        new Set(targetLanguages).size !== targetLanguages.length
      ) {
        throw new ApplicationError("VALIDATION_ERROR", "Choose one or more of your saved target languages without duplicates.");
      }
      if (matches.get(userId)) throw new ApplicationError("BUSY", "You are already matched with a partner.");
      const added = repository.add({
        id: randomUUID(),
        user_id: userId,
        target_languages: [...targetLanguages],
        joined_at: new Date().toISOString(),
        connection_id: connectionId,
        profile: partnerProfile(account),
      });
      if (!added) throw new ApplicationError("BUSY", "You are already in the queue.");
      const createdMatches = matchmaking.match();
      for (const match of createdMatches) {
        events.emit("matched", match);
        for (const participant of match.participants) {
          notify(participant.user_id);
          const state = getState(participant.user_id);
          if (state.status === "matched") events.emit("match", participant.connection_id, state.match);
        }
      }
      if (!matches.get(userId)) notify(userId);
    },
    leave(userId: string, connectionId: unknown) {
      const entry = repository.get(userId);
      if (!entry) return;
      if (entry.connection_id !== connectionId) {
        throw new ApplicationError("QUEUE_OWNER_REQUIRED", "Leave the queue from the tab where you joined.");
      }
      repository.remove(userId, entry.connection_id);
      notify(userId);
    },
    endMatch(userId: string, connectionId: unknown, reason = "left") {
      const match = matches.get(userId);
      if (!match) return;
      const participant = match.participants.find(person => person.user_id === userId)!;
      if (participant.connection_id !== connectionId) {
        throw new ApplicationError("MATCH_OWNER_REQUIRED", "End the match from the tab where you joined.");
      }
      endMatch(userId, reason);
    },
    // Ends a live match between these two people, if there is one, as an
    // ordinary leave by userId. Used when a block is saved mid-call.
    endMatchBetween(userId: string, partnerId: string, reason = "left") {
      if (matches.hasActiveMatch(userId, partnerId)) endMatch(userId, reason);
    },
    // True when this tab is a live socket of this user.
    ownsConnection(userId: string, connectionId: unknown): boolean {
      return typeof connectionId === "string" &&
        !disconnected.has(connectionId) &&
        connections.get(connectionId)?.userId === userId;
    },
    // True when the user has at least one live socket.
    isOnline(userId: string): boolean {
      for (const [connectionId, connection] of connections) {
        if (connection.userId === userId && !disconnected.has(connectionId)) return true;
      }
      return false;
    },
    // Waiting in the queue or already in a call.
    isBusy,
    // In a call with a partner right now, not just waiting in the queue (19.4).
    inCall(userId: string): boolean {
      return Boolean(matches.get(userId));
    },
    // Starts a one-to-one call without the queue (FR-016). Both people must be
    // free. Emits the same events as a queue match, so history and the call
    // screen work unchanged.
    startDirect(first: MatchParticipant, second: MatchParticipant, kind: CallKind): MatchRecord | null {
      if (isBusy(first.user_id) || isBusy(second.user_id)) return null;
      const match = matches.add(first, second, kind);
      events.emit("matched", match);
      for (const participant of match.participants) {
        notify(participant.user_id);
        const state = getState(participant.user_id);
        if (state.status === "matched") events.emit("match", participant.connection_id, state.match);
      }
      return match;
    },
    logout(token: string) {
      events.emit("logout", token);
      for (const [connectionId, connection] of connections) {
        if (connection.token === token) disconnect(connectionId);
      }
    },
  };
}

export type QueueService = ReturnType<typeof createQueueService>;
