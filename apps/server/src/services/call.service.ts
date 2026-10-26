import { EventEmitter } from "node:events";
import type { MatchRecord, MatchRepository } from "../repositories/match.repository";
import type { QueueService } from "./queue.service";

export const CALL_RECOVERY_MS = 15_000;
type Media = { audio: boolean; video: boolean; sharing?: boolean };
type Call = {
  ready: Set<string>;
  media: Map<string, Media>;
  started: boolean;
  connected: boolean;
  recovery: Map<string, { timer: NodeJS.Timeout; signaling: boolean }>;
};

export function createCallService(matches: MatchRepository, queue: QueueService) {
  const events = new EventEmitter();
  const calls = new Map<string, Call>();

  function participant(userId: string, connectionId: string, matchId: unknown) {
    const match = matches.get(userId);
    if (!match || match.id !== matchId || !match.participants.some(person => person.user_id === userId && person.connection_id === connectionId)) {
      throw new Error("This call belongs to another match or tab.");
    }
    return match;
  }

  function getCall(match: MatchRecord) {
    let call = calls.get(match.id);
    if (!call) {
      call = { ready: new Set(), media: new Map(), started: false, connected: false, recovery: new Map() };
      calls.set(match.id, call);
    }
    return call;
  }

  function send(connectionId: string, name: string, payload: object) {
    events.emit("send", connectionId, name, payload);
  }

  function clearRecovery(call: Call, userId: string) {
    clearTimeout(call.recovery.get(userId)?.timer);
    call.recovery.delete(userId);
  }

  function recovering(match: MatchRecord, userId: string, signaling: boolean) {
    const call = getCall(match);
    if (!call.recovery.has(userId)) {
      const owner = match.participants.find(person => person.user_id === userId)!;
      const timer = setTimeout(() => queue.endMatch(userId, owner.connection_id, "connection-lost"), CALL_RECOVERY_MS);
      timer.unref();
      call.recovery.set(userId, { timer, signaling });
    }
    for (const person of match.participants) send(person.connection_id, "call.reconnecting", { match_id: match.id });
  }

  function ended(match: MatchRecord, reason: string, endedBy: string) {
    const call = calls.get(match.id);
    if (call) for (const userId of call.recovery.keys()) clearRecovery(call, userId);
    calls.delete(match.id);
    for (const person of match.participants) {
      send(person.connection_id, "call.ended", { match_id: match.id, reason, ended_by: endedBy });
    }
  }

  queue.events.on("ended", ended);

  return {
    events,
    ready(userId: string, connectionId: string, data: { match_id?: unknown }) {
      const match = participant(userId, connectionId, data?.match_id);
      const call = getCall(match);
      call.ready.add(userId);
      if (call.ready.size !== 2 || call.started) return;
      call.started = true;
      for (const [index, person] of match.participants.entries()) {
        const partner = match.participants[1 - index];
        send(person.connection_id, "call.start", {
          match_id: match.id,
          initiator: index === 0,
          media: call.media.get(partner.user_id) ?? { audio: false, video: false },
        });
      }
    },
    signal(userId: string, connectionId: string, data: { match_id?: unknown; description?: unknown; candidate?: unknown }) {
      const match = participant(userId, connectionId, data?.match_id);
      if (!calls.get(match.id)?.started) throw new Error("The call is not ready yet.");
      const description = data.description as { type?: unknown; sdp?: unknown } | undefined;
      const candidate = data.candidate as { candidate?: unknown; sdpMid?: unknown; sdpMLineIndex?: unknown; usernameFragment?: unknown } | undefined;
      let payload: object;
      if (description && ["offer", "answer"].includes(description.type as string) && typeof description.sdp === "string" && description.sdp.length < 65_536) {
        payload = { description: { type: description.type, sdp: description.sdp } };
      } else if (candidate && typeof candidate.candidate === "string" && candidate.candidate.length < 4096 &&
        (candidate.sdpMid == null || typeof candidate.sdpMid === "string") &&
        (candidate.sdpMLineIndex == null || (Number.isInteger(candidate.sdpMLineIndex) && Number(candidate.sdpMLineIndex) >= 0)) &&
        (candidate.usernameFragment == null || typeof candidate.usernameFragment === "string")) {
        payload = { candidate: { candidate: candidate.candidate, sdpMid: candidate.sdpMid ?? null, sdpMLineIndex: candidate.sdpMLineIndex ?? null, usernameFragment: candidate.usernameFragment ?? null } };
      } else {
        throw new Error("Invalid connection setup message.");
      }
      const partner = match.participants.find(person => person.user_id !== userId)!;
      send(partner.connection_id, "call.signal", { match_id: match.id, ...payload });
    },
    media(userId: string, connectionId: string, data: { match_id?: unknown; audio?: unknown; video?: unknown; sharing?: unknown }) {
      const match = participant(userId, connectionId, data?.match_id);
      if (typeof data.audio !== "boolean" || typeof data.video !== "boolean" || (data.sharing !== undefined && typeof data.sharing !== "boolean")) throw new Error("Invalid media state.");
      const media: Media = { audio: data.audio, video: data.video, ...(data.sharing !== undefined ? { sharing: data.sharing as boolean } : {}) };
      getCall(match).media.set(userId, media);
      const partner = match.participants.find(person => person.user_id !== userId)!;
      send(partner.connection_id, "call.media", { match_id: match.id, ...media });
    },
    connection(userId: string, connectionId: string, data: { match_id?: unknown; connected?: unknown }) {
      const match = participant(userId, connectionId, data?.match_id);
      if (typeof data.connected !== "boolean") throw new Error("Invalid connection state.");
      const call = getCall(match);
      if (data.connected) {
        if (!call.connected) {
          call.connected = true;
          events.emit("connected", match);
        }
        clearRecovery(call, userId);
        if (!call.recovery.size) for (const person of match.participants) send(person.connection_id, "call.recovered", { match_id: match.id });
      } else recovering(match, userId, false);
    },
    hangup(userId: string, connectionId: string, data: { match_id?: unknown; reason?: unknown }) {
      participant(userId, connectionId, data?.match_id);
      queue.endMatch(userId, connectionId, data.reason === "connection-lost" ? "connection-lost" : "left");
    },
    disconnect(userId: string, connectionId: string) {
      const match = matches.get(userId);
      if (!match?.participants.some(person => person.connection_id === connectionId)) return false;
      recovering(match, userId, true);
      return true;
    },
    resume(userId: string, connectionId: string) {
      const match = matches.get(userId);
      if (!match?.participants.some(person => person.connection_id === connectionId)) return;
      const call = calls.get(match.id);
      if (call?.recovery.get(userId)?.signaling) clearRecovery(call, userId);
      if (call && !call.recovery.size) for (const person of match.participants) send(person.connection_id, "call.recovered", { match_id: match.id });
    },
    close() {
      for (const call of calls.values()) for (const userId of call.recovery.keys()) clearRecovery(call, userId);
      calls.clear();
      queue.events.off("ended", ended);
    },
  };
}

export type CallService = ReturnType<typeof createCallService>;
