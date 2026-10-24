import type { NextFunction, Request, Response } from "express";
import type { GuidelinesService } from "../services/guidelines.service";
import type { AccountRecord } from "../types";

export function createGuidelinesController(service: GuidelinesService) {
  return {
    async accept(req: Request, res: Response, next: NextFunction) {
      try {
        const record = res.locals.account as AccountRecord;
        await service.accept(record.user.id, req.body);
        res.status(204).end();
      } catch (error) {
        next(error);
      }
    },
  };
}