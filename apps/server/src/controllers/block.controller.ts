import type { NextFunction, Request, Response } from "express";
import { ApplicationError } from "../errors";
import type { createBlockService } from "../services/block.service";
import type { AccountRecord } from "../types";

export function createBlockController(blocks: ReturnType<typeof createBlockService>) {
  return {
    async list(_req: Request, res: Response, next: NextFunction) {
      try {
        const record = res.locals.account as AccountRecord | undefined;
        if (!record) throw new ApplicationError("UNAUTHENTICATED", "Sign in required.");
        const blocked = await blocks.list(record.user.id);
        res.set("Cache-Control", "no-store").status(200).json({ blocks: blocked });
      } catch (error) {
        next(error);
      }
    },
    async block(req: Request, res: Response, next: NextFunction) {
      try {
        const record = res.locals.account as AccountRecord | undefined;
        if (!record) throw new ApplicationError("UNAUTHENTICATED", "Sign in required.");
        const saved = await blocks.block(record.user.id, req.body);
        res.set("Cache-Control", "no-store").status(201).json(saved);
      } catch (error) {
        next(error);
      }
    },
    async unblock(req: Request, res: Response, next: NextFunction) {
      try {
        const record = res.locals.account as AccountRecord | undefined;
        if (!record) throw new ApplicationError("UNAUTHENTICATED", "Sign in required.");
        await blocks.unblock(record.user.id, req.params.userId);
        res.set("Cache-Control", "no-store").status(204).end();
      } catch (error) {
        next(error);
      }
    },
  };
}
