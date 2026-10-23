export interface QueueEntry {
  id: string;
  user_id: string;
  target_language: string;
  joined_at: string;
  connection_id: string;
}

export function createQueueRepository() {
  const entries = new Map<string, QueueEntry>();

  return {
    get(userId: string): QueueEntry | null {
      const entry = entries.get(userId);
      return entry ? { ...entry } : null;
    },
    add(entry: QueueEntry): boolean {
      if (entries.has(entry.user_id)) return false;
      entries.set(entry.user_id, { ...entry });
      return true;
    },
    remove(userId: string, connectionId: string): boolean {
      if (entries.get(userId)?.connection_id !== connectionId) return false;
      return entries.delete(userId);
    },
  };
}

export type QueueRepository = ReturnType<typeof createQueueRepository>;
