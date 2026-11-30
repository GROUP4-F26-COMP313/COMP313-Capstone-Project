import type { NextFunction, Request, Response } from "express";
import type { InviteService } from "../services/invite.service";
import type { AccountRecord } from "../types";

export function createInviteController(invites: InviteService) {
  return {
    async send(req: Request, res: Response, next: NextFunction) {
      try {
        const account = res.locals.account as AccountRecord;
        const invite = await invites.send(account, req.body);
        res.set("Cache-Control", "no-store").status(201).json(invite);
      } catch (error) {
        next(error);
      }
    },
    async accept(req: Request, res: Response, next: NextFunction) {
      try {
        const account = res.locals.account as AccountRecord;
        const started = await invites.accept(account, String(req.params.id), req.body);
        res.set("Cache-Control", "no-store").status(200).json(started);
      } catch (error) {
        next(error);
      }
    },
    decline(req: Request, res: Response, next: NextFunction) {
      try {
        const account = res.locals.account as AccountRecord;
        invites.decline(account.user.id, String(req.params.id));
        res.set("Cache-Control", "no-store").status(204).end();
      } catch (error) {
        next(error);
      }
    },
  };
}
