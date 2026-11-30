
import type { Server } from "socket.io";
import type { SessionService } from "../services/session.service";
import type { PresenceService } from "../services/presence.service";
import {
  COOKIE_NAME,
  cookieValue,
} from "../utils/sessionCookie";

export function attachPresenceSocket(
  io: Server,
  sessionService: SessionService,
  presence: PresenceService,
) {
  const namespace = io.of("/presence");

  namespace.use(async (socket, next) => {
    try {
      const token = cookieValue(
        socket.handshake.headers.cookie,
        COOKIE_NAME,
      );

      const account = await sessionService.loadUser(token);

      if (!account || !token) {
        return next(new Error("Sign in required."));
      }

      socket.data.userId = account.user.id;
      socket.data.token = token;

      next();
    } catch {
      next(new Error("Presence connection could not be opened."));
    }
  });

  namespace.on("connection", (socket) => {
    const userId = socket.data.userId as string;

    presence.connect(userId, socket.id);

    socket.on("disconnect", () => {
      presence.disconnect(socket.id);
    });
  });

  function logout(token: string) {
    for (const socket of namespace.sockets.values()) {
      if (socket.data.token === token) {
        socket.disconnect();
      }
    }
  }

  return { logout };
}
