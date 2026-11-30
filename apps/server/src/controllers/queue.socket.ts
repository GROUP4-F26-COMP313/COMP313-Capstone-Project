import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import type { MatchDetails, QueueService, QueueState } from "../services/queue.service";
import type { SessionService } from "../services/session.service";
import { COOKIE_NAME, cookieValue } from "../utils/sessionCookie";
import type { CallService } from "../services/call.service";
import { CALL_RECOVERY_MS } from "../services/call.service";
import { attachCallSocket, forwardCallEvents } from "./call.socket";
import type { InviteService } from "../services/invite.service";

export function attachQueueSocket(server: HttpServer, sessionService: SessionService, queueService: QueueService, calls: CallService, invites?: InviteService) {
  const io = new Server(server, {
    addTrailingSlash: false,
    connectionStateRecovery: { maxDisconnectionDuration: CALL_RECOVERY_MS, skipMiddlewares: false },
    maxHttpBufferSize: 100_000,
    pingInterval: 5000,
    pingTimeout: 5000,
    // The browser connects through Next's same-origin /api rewrite.
    allowRequest(req, done) {
      const origin = req.headers.origin;
      const host = req.headers["x-forwarded-host"] ?? req.headers.host;
      try {
        done(null, !origin || new URL(origin).host === host);
      } catch {
        done(null, false);
      }
    },
  });

  io.use(async (socket, next) => {
    try {
      const token = cookieValue(socket.handshake.headers.cookie, COOKIE_NAME);
      const account = await sessionService.loadUser(token);
      if (!account || !token) return next(new Error("Sign in required."));
      socket.data.userId = account.user.id;
      socket.data.token = token;
      next();
    } catch {
      next(new Error("Queue connection could not be opened."));
    }
  });

  io.on("connection", socket => {
    const userId = socket.data.userId as string;
    queueService.connect(socket.id, userId, socket.data.token as string);
    socket.join(`user:${userId}`);
    attachCallSocket(socket, calls);
    calls.resume(userId, socket.id);
    socket.emit("queue.state", queueService.getState(userId));
    socket.on("disconnect", reason => {
      const temporary = reason === "transport close" || reason === "transport error" || reason === "ping timeout";
      const preserveMatch = temporary && calls.disconnect(userId, socket.id);
      queueService.disconnect(socket.id, preserveMatch);
    });
  });
  forwardCallEvents(io, calls);

  const sendState = (userId: string, state: QueueState) => io.to(`user:${userId}`).emit("queue.state", state);
  const sendRestriction = (userId: string, reason: { error_code: string; message: string }) => io.to(`user:${userId}`).emit("queue.restricted", reason);
  const sendMatch = (connectionId: string, match: MatchDetails) => io.to(connectionId).emit("match.ready", match);
  const endSession = (token: string) => {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.token === token) socket.disconnect(true);
    }
  };
  queueService.events.on("restricted", sendRestriction);
  queueService.events.on("state", sendState);
  queueService.events.on("match", sendMatch);
  queueService.events.on("logout", endSession);
  // Re-request invites: the prompt goes to the receiver's tabs, the outcome
  // only to the tab that sent the invite.
  const inviteReceived = (userId: string, payload: object) => io.to(`user:${userId}`).emit("invite.received", payload);
  const inviteClosed = (userId: string, payload: object) => io.to(`user:${userId}`).emit("invite.closed", payload);
  const inviteResult = (connectionId: string, payload: object) => io.to(connectionId).emit("invite.result", payload);
  invites?.events.on("received", inviteReceived);
  invites?.events.on("closed", inviteClosed);
  invites?.events.on("result", inviteResult);
  server.once("close", () => {
    invites?.events.off("received", inviteReceived);
    invites?.events.off("closed", inviteClosed);
    invites?.events.off("result", inviteResult);
    invites?.close();
    queueService.events.off("restricted", sendRestriction);
    queueService.events.off("state", sendState);
    queueService.events.off("match", sendMatch);
    queueService.events.off("logout", endSession);
  });
  return io;
}
