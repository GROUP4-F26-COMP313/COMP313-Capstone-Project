import type { NextFunction, Request, Response } from "express";
import { ApplicationError } from "../errors";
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

    // The feedback screen reads one ended call and the other participant.
    // A call that has not ended is not returned, so the screen stays closed.
    async feedback(req: Request, res: Response, next: NextFunction) {
      try {
        const record = res.locals.account as AccountRecord;
        const sessionId = req.params.id;
        const item = typeof sessionId === "string" && sessionId.length > 0
          ? await callSessionService.feedback(record.user.id, sessionId)
          : null;
        if (!item) {
          throw new ApplicationError("NOT_FOUND", "That ended call is not available.");
        }
        res.status(200).json({ call: feedbackCall(item) });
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
    partners: partners.map(publicPartner),
  };
}

// One ended call for the person who just left it. The partner is the other
// participant, with the same public fields as a history row.
function feedbackCall({ session, partners }: CallHistoryItem) {
  const entry = historyEntry({ session, partners });
  const partner = entry.partners[0];
  const subject = partners[0];
  if (!entry.ended_at || !partner || !subject || entry.partners.length !== 1) {
    throw new ApplicationError("NOT_FOUND", "That ended call is not available.");
  }
  return {
    id: entry.id,
    kind: entry.kind,
    started_at: entry.started_at,
    ended_at: entry.ended_at,
    duration_seconds: entry.duration_seconds,
    connected: entry.connected,
    path: entry.path,
    partner: { id: subject.user.id, ...partner },
  };
}

function publicPartner(partner: AccountRecord) {
  return {
    display_name: partner.user.display_name,
    native_language: partner.profile.native_language,
    proficient: partner.profile.proficient.map((row) => row.language),
    targets: partner.profile.targets,
  };
}
