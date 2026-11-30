import type { MatchRecord } from "../repositories/match.repository";
import type { CallSessionService } from "./callSession.service";
import type { CallService } from "./call.service";
import type { QueueService } from "./queue.service";

export function createCallHistoryService(queue: QueueService, calls: CallService, sessions: CallSessionService, records = new Map<string, Promise<string>>()) {

  function report(error: unknown) {
    console.error("Call history recording failed:", error instanceof Error ? error.message : "Unknown error");
  }

  function matched(match: MatchRecord) {
    const pending = sessions.start({
      kind: match.kind ?? "queue",
      participants: match.participants.map(person => ({ userId: person.user_id, queuedAt: person.joined_at })),
    }).then(session => session.id);
    records.set(match.id, pending);
    void pending.catch(report);
  }

  function connected(match: MatchRecord) {
    const pending = records.get(match.id);
    if (!pending) return;
    const updated = pending.then(async id => {
      try { await sessions.markConnected(id, "direct"); } catch (error) { report(error); }
      return id;
    });
    records.set(match.id, updated);
    void updated.catch(report);
  }

  function ended(match: MatchRecord) {
    const pending = records.get(match.id);
    records.delete(match.id);
    if (!pending) return;
    const at = new Date();
    void pending.then(async id => {
      for (const person of match.participants) await sessions.participantLeft(id, person.user_id, at);
      await sessions.end(id, at);
      for (const person of match.participants) {
        calls.events.emit("send", person.connection_id, "call.history.updated", {
        match_id: match.id,
        session_id: id,
      });
      }
    }).catch(report);
  }

  queue.events.on("matched", matched);
  queue.events.on("ended", ended);
  calls.events.on("connected", connected);
  return {
    close() {
      queue.events.off("matched", matched);
      queue.events.off("ended", ended);
      calls.events.off("connected", connected);
      records.clear();
    },
  };
}
