import type { NextFunction, Request, Response } from "express";
import type { GroupInviteService } from "../services/groupInvite.service";
import type { AccountRecord } from "../types";

// For group call invites responsible for the HTTP side of FR-019 using GroupInviteService via Express handlers to do send, answer, leave and media.
// Errors go to handleError, so VALIDATION_ERROR is 422 and UNAVAILABLE is 403.
export function createGroupInviteController(groups: GroupInviteService) {
  const account = (res: Response) => res.locals.account as AccountRecord;

  return {
    async send(req: Request, res: Response, next: NextFunction) {
      try {
        const sent = await groups.send(account(res), req.body);
        res.set("Cache-Control", "no-store").status(201).json(sent);
      } catch (error) {
        next(error);
      }
    },
    accept(req: Request, res: Response, next: NextFunction) {
      try {
        const group = groups.accept(account(res).user.id, String(req.params.inviteId));
        res.set("Cache-Control", "no-store").status(200).json(group);
      } catch (error) {
        next(error);
      }
    },
    decline(req: Request, res: Response, next: NextFunction) {
      try {
        groups.decline(account(res).user.id, String(req.params.inviteId));
        res.set("Cache-Control", "no-store").status(204).end();
      } catch (error) {
        next(error);
      }
    },
    get(req: Request, res: Response, next: NextFunction) {
      try {
        const group = groups.get(account(res).user.id, String(req.params.groupId));
        res.set("Cache-Control", "no-store").status(200).json(group);
      } catch (error) {
        next(error);
      }
    },
    leave(req: Request, res: Response, next: NextFunction) {
      try {
        const group = groups.leave(account(res).user.id, String(req.params.groupId));
        res.set("Cache-Control", "no-store").status(200).json(group);
      } catch (error) {
        next(error);
      }
    },
    media(req: Request, res: Response, next: NextFunction) {
      try {
        const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
        const group = groups.setMedia(account(res).user.id, String(req.params.groupId), {
          muted: body.muted,
          camera_off: body.camera_off,
        });
        res.set("Cache-Control", "no-store").status(200).json(group);
      } catch (error) {
        next(error);
      }
    },
  };
}
