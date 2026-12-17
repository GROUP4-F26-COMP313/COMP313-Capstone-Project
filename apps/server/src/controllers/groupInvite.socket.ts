import type { Server } from "socket.io";
import type { GroupInviteService } from "../services/groupInvite.service";
import type { GroupSignalOut, GroupSignalService } from "../services/groupSignal.service";

// Service event name -> Socket.IO event name. Every event goes to the user's
// room (`user:<id>`), the same room the one-to-one invites use.
export const GROUP_SOCKET_EVENTS = {
  received: "group.invite.received",
  closed: "group.invite.closed",
  result: "group.invite.result",
  ready: "group.ready",
  joined: "group.joined",
  left: "group.left",
  media: "group.media",
  ended: "group.ended",
} as const;

// For group call events responsible for FR-019 delivery using the existing Socket.IO server via user rooms to do what queue.socket.ts does for invites.
// Returns a function that detaches the listeners.
export function forwardGroupInviteEvents(io: Server, groups: GroupInviteService): () => void {
  const listeners = Object.entries(GROUP_SOCKET_EVENTS).map(([name, socketName]) => {
    const send = (userId: string, payload: object) => io.to(`user:${userId}`).emit(socketName, payload);
    groups.events.on(name, send);
    return [name, send] as const;
  });
  return () => {
    for (const [name, send] of listeners) groups.events.off(name, send);
    groups.close();
  };
}

// For group call signalling responsible for FR-019 using the signal service via the group.signal socket event to do the offer, answer and candidate relay.
// The sender is the signed-in socket's user, never a field in the message.
// Forwarded as group.signal to the target's room; refused messages get
// { ok: false } and go nowhere.
export function attachGroupSignal(io: Server, signals: GroupSignalService): () => void {
  const forward = (toUserId: string, out: GroupSignalOut) => io.to(`user:${toUserId}`).emit("group.signal", out);
  signals.events.on("signal", forward);
  io.on("connection", (socket) => {
    socket.on("group.signal", (data, acknowledge) => {
      try {
        signals.signal(socket.data.userId as string, data);
        if (typeof acknowledge === "function") acknowledge({ ok: true });
      } catch (error) {
        if (typeof acknowledge === "function") acknowledge({ ok: false, message: error instanceof Error ? error.message : "Group signal failed." });
      }
    });
  });
  return () => signals.events.off("signal", forward);
}
