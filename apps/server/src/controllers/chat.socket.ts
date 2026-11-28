import type { Server } from "socket.io";

export const CHAT_CHANGED_EVENT = "chat.changed";

type ChatChangeListener = (
  userIds: readonly string[],
) => void;

// ========================================
// Chat Notification Infrastructure
// ========================================

export function createChatNotifications() {
  const listeners = new Set<ChatChangeListener>();

  return {
    // Notify connected clients belonging to affected users.
    notify(userIds: readonly string[]): void {
      const recipients = [...new Set(userIds)];

      if (recipients.length === 0) {
        return;
      }

      for (const listener of listeners) {
        listener(recipients);
      }
    },

    // Subscribe to chat changes and return a cleanup function.
    subscribe(listener: ChatChangeListener): () => void {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type ChatNotifications = ReturnType<
  typeof createChatNotifications
>;

// ========================================
// Socket.IO Integration
// ========================================

export function attachChatSocket(
  io: Server,
  notifications: ChatNotifications,
): () => void {
  return notifications.subscribe((userIds) => {
    const recipients = new Set(userIds);

    for (const socket of io.sockets.sockets.values()) {
      const userId = socket.data.userId;

      if (
        socket.connected &&
        typeof userId === "string" &&
        recipients.has(userId)
      ) {
        // Send an invalidation signal only.
        // Never include private message content.
        // Volatile events are not retained for recovery.
        socket.volatile.emit(CHAT_CHANGED_EVENT);
      }
    }
  });
}