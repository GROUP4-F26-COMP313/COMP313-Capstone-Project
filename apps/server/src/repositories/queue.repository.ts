export interface QueueEntry {
  id: string;
  user_id: string;
  target_languages: string[];
  joined_at: string;
  connection_id: string;
}

export interface PartnerProfile {
  user_id?: string;
  reputation: number;
  display_name: string;
  username: string;
  native_language: string;
  proficient: {
    language: string;
    claimed_cefr: string;
    verified: boolean;
  }[];
  targets: string[];
}

export interface QueueCandidate extends QueueEntry {
  weight: number;
  profile: PartnerProfile;
}

export function createQueueRepository() {
  const entries = new Map<string, QueueCandidate>();

  return {
    get(userId: string): QueueCandidate | null {
      const entry = entries.get(userId);
      return entry ?? null;
    },
    list(): QueueCandidate[] {
      return [...entries.values()];
    },
    add(entry: QueueCandidate): boolean {
      if (entries.has(entry.user_id)) return false;
      entries.set(entry.user_id, entry);
      return true;
    },
    remove(userId: string, connectionId: string): boolean {
      if (entries.get(userId)?.connection_id !== connectionId) return false;
      return entries.delete(userId);
    },
  };
}

export type QueueRepository = ReturnType<typeof createQueueRepository>;
