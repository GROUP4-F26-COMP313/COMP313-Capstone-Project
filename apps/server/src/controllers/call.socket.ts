import type { Server, Socket } from "socket.io";
import type { CallService } from "../services/call.service";

export function attachCallSocket(socket: Socket, calls: CallService) {
  const userId = socket.data.userId as string;
  const handlers = {
    "call.ready": calls.ready,
    "call.signal": calls.signal,
    "call.media": calls.media,
    "call.connection": calls.connection,
    "call.hangup": calls.hangup,
  };
  for (const [name, handle] of Object.entries(handlers)) {
    socket.on(name, (payload, acknowledge) => {
      try {
        handle(userId, socket.id, payload);
        if (typeof acknowledge === "function") acknowledge({ ok: true });
      } catch (error) {
        if (typeof acknowledge === "function") acknowledge({ ok: false, message: error instanceof Error ? error.message : "Call action failed." });
      }
    });
  }
}

export function forwardCallEvents(io: Server, calls: CallService) {
  const send = (connectionId: string, name: string, payload: object) => io.to(connectionId).emit(name, payload);
  calls.events.on("send", send);
  io.engine.once("close", () => {
    calls.events.off("send", send);
    calls.close();
  });
}
