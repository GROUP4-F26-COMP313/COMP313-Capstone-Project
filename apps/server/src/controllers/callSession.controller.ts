import type { NextFunction, Request, Response } from "express";
import type { CallHistoryItem, CallSessionService } from "../services/callSession.service";
import type { AccountRecord } from "../types";

export function createCallSessionController(callSessionService: CallSessionService) {
  return {
    async history(_req: Request, res: Response, next: NextFunction) {
      try {
        const record = res.locals.account as AccountRecord;
        const items = await callSessionService.history(record.user.id);
        res.status(200).json({ sessions: items.map(historyEntry) });
      } catch (error) {
        next(error);
      }
    },
  };
}

// The user-facing view of a call. Wait time, leave times, and early drop-off
// stay out; they are admin metadata. Partner fields are public profile fields
// only, with proficient languages as tags (no CEFR or checkmark; that is the
// partner card's job).
function historyEntry({ session, partners }: CallHistoryItem) {
  const ended = session.ended_at ?? session.started_at;
  return {
    id: session.id,
    kind: session.kind,
    started_at: session.started_at,
    ended_at: session.ended_at,
    duration_seconds: Math.round((Date.parse(ended) - Date.parse(session.started_at)) / 1000),
    connected: session.connected,
    path: session.path,
    partners: partners.map((partner) => ({
      display_name: partner.user.display_name,
      native_language: partner.profile.native_language,
      proficient: partner.profile.proficient.map((row) => row.language),
      targets: partner.profile.targets,
    })),
  };
}
