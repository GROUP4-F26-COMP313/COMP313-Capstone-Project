import type { GroupSignalIn } from "./groupCall";

const MAX_WAITING_GROUPS = 2;
const MAX_WAITING_SIGNALS = 256;

// The invite panel owns this inbox before an accept request is sent. The call
// subscribes only once its media and mesh are ready, including in Strict Mode.
export function createGroupSignalInbox() {
  const pending = new Map<string, GroupSignalIn[]>();
  const listeners = new Map<string, (signal: GroupSignalIn) => void>();

  return {
    receive(signal: GroupSignalIn) {
      const listener = listeners.get(signal.group_id);
      if (listener) {
        listener(signal);
        return;
      }
      let queue = pending.get(signal.group_id);
      if (!queue) {
        if (pending.size >= MAX_WAITING_GROUPS) pending.delete(pending.keys().next().value!);
        queue = [];
        pending.set(signal.group_id, queue);
      }
      if (queue.length >= MAX_WAITING_SIGNALS) {
        // Keep the offer/answer when pruning an excessive candidate backlog.
        const candidate = queue.findIndex(item => item.payload.type === "candidate");
        queue.splice(candidate < 0 ? 0 : candidate, 1);
      }
      queue.push(signal);
    },
    subscribe(groupId: string, listener: (signal: GroupSignalIn) => void) {
      listeners.set(groupId, listener);
      const queue = pending.get(groupId) ?? [];
      pending.delete(groupId);
      for (const signal of queue) listener(signal);
      return () => {
        if (listeners.get(groupId) === listener) listeners.delete(groupId);
      };
    },
    clear(groupId: string) {
      pending.delete(groupId);
    },
    dispose() {
      pending.clear();
      listeners.clear();
    },
  };
}

export type GroupSignalInbox = ReturnType<typeof createGroupSignalInbox>;
