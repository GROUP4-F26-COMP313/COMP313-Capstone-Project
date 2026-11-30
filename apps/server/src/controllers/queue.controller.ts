import type { NextFunction, Request, Response } from "express";
import type { QueueService } from "../services/queue.service";
import type { AccountRecord } from "../types";
import { COOKIE_NAME, cookieValue } from "../utils/sessionCookie";

export function createQueueController(queueService: QueueService) {
  return {
    get(_req: Request, res: Response) {
      const account = res.locals.account as AccountRecord;
      res.setHeader("Cache-Control", "no-store");
      res.json(queueService.getState(account.user.id));
    },
    async join(req: Request, res: Response, next: NextFunction) {
      try {
        await queueService.join(res.locals.account as AccountRecord, req.body?.connection_id, req.body?.target_languages);
        res.status(204).end();
      } catch (error) {
        next(error);
      }
    },
    endMatch(req: Request, res: Response, next: NextFunction) {
      try {
        const account = res.locals.account as AccountRecord;
        queueService.endMatch(account.user.id, req.body?.connection_id);
        res.status(204).end();
      } catch (error) {
        next(error);
      }
    },
    leave(req: Request, res: Response, next: NextFunction) {
      try {
        const account = res.locals.account as AccountRecord;
        queueService.leave(account.user.id, req.body?.connection_id);
        res.status(204).end();
      } catch (error) {
        next(error);
      }
    },
    logout(req: Request, _res: Response, next: NextFunction) {
      const token = cookieValue(req.get("cookie"), COOKIE_NAME);
      if (token) queueService.logout(token);
      next();
    },
  };
}
