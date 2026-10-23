import { randomUUID } from "node:crypto";
import type { QueueCandidate } from "./queue.repository";

export interface MatchParticipant extends QueueCandidate {
  target_language: string;
}

export interface MatchRecord {
  id: string;
  participants: [MatchParticipant, MatchParticipant];
}

export function createMatchRepository() {
  const matches = new Map<string, MatchRecord>();

  return {
    get(userId: string): MatchRecord | null {
      return matches.get(userId) ?? null;
    },
    hasActiveMatch(userId: string, partnerId: string): boolean {
      return userId !== partnerId && matches.get(userId)?.participants.some(person => person.user_id === partnerId) === true;
    },
    add(first: MatchParticipant, second: MatchParticipant): MatchRecord {
      const match: MatchRecord = { id: randomUUID(), participants: [first, second] };
      matches.set(first.user_id, match);
      matches.set(second.user_id, match);
      return match;
    },
    remove(userId: string): MatchRecord | null {
      const match = matches.get(userId);
      if (!match) return null;
      for (const participant of match.participants) matches.delete(participant.user_id);
      return match;
    },
  };
}

export type MatchRepository = ReturnType<typeof createMatchRepository>;
