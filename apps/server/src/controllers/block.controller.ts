import type { NextFunction, Request, Response } from "express";
import { ApplicationError } from "../errors";
import type { createBlockService } from "../services/block.service";
import type { AccountRecord } from "../types";

export function createBlockController(blocks: ReturnType<typeof createBlockService>) {
  return {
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
  };
}
