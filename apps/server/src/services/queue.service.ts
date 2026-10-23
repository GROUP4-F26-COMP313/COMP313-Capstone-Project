import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { ApplicationError } from "../errors";
import type { QueueEntry, QueueRepository } from "../repositories/queue.repository";
import type { AccountRecord } from "../types";

export type QueueState = { status: "idle"; entry: null } | { status: "waiting"; entry: QueueEntry };

export function createQueueService(repository: QueueRepository) {
  const connections = new Map<string, { userId: string; token: string }>();
  const events = new EventEmitter();

  function getState(userId: string): QueueState {
    const entry = repository.get(userId);
    return entry ? { status: "waiting", entry } : { status: "idle", entry: null };
  }

  function notify(userId: string) {
    events.emit("state", userId, getState(userId));
  }

  function disconnect(connectionId: string) {
    const connection = connections.get(connectionId);
    connections.delete(connectionId);
    if (connection && repository.remove(connection.userId, connectionId)) notify(connection.userId);
  }

  return {
    events,
    getState,
    connect(connectionId: string, userId: string, token: string) {
      connections.set(connectionId, { userId, token });
    },
    disconnect,
    join(account: AccountRecord, connectionId: unknown, targetLanguage: unknown) {
      const userId = account.user.id;
      if (typeof connectionId !== "string" || connections.get(connectionId)?.userId !== userId) {
        throw new ApplicationError("SOCKET_REQUIRED", "Connect to the queue before joining.");
      }
      if (!account.user.username || !account.profile.native_language) {
        throw new ApplicationError("PROFILE_REQUIRED", "Save a username and native language in your profile first.");
      }
      if (account.profile.banned_until && Date.parse(account.profile.banned_until) > Date.now()) {
        throw new ApplicationError("BANNED", "You cannot join the queue while your account is suspended.");
      }
      if (typeof targetLanguage !== "string" || !account.profile.targets.includes(targetLanguage)) {
        throw new ApplicationError("VALIDATION_ERROR", "Choose one of your saved target languages.");
      }
      const added = repository.add({
        id: randomUUID(),
        user_id: userId,
        target_language: targetLanguage,
        joined_at: new Date().toISOString(),
        connection_id: connectionId,
      });
      if (!added) throw new ApplicationError("BUSY", "You are already in the queue.");
      notify(userId);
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
    logout(token: string) {
      for (const [connectionId, connection] of connections) {
        if (connection.token === token) disconnect(connectionId);
      }
      events.emit("logout", token);
    },
  };
}

export type QueueService = ReturnType<typeof createQueueService>;
