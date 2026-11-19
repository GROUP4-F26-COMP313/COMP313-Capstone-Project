import type { NextFunction, Request, Response } from "express";
import { ApplicationError } from "../errors";
import type { createReviewService } from "../services/review.service";
import type { AccountRecord } from "../types";

export function createReviewController(reviews: ReturnType<typeof createReviewService>) {
  return {
    async submit(req: Request, res: Response, next: NextFunction) {
      try {
        const record = res.locals.account as AccountRecord;
        const sessionId = req.params.sessionId;
        if (typeof sessionId !== "string" || sessionId.length === 0) {
          throw new ApplicationError("NOT_FOUND", "Call session not found.");
        }
        const review = await reviews.submit(record.user.id, sessionId, req.body);
        res.status(201).json(review);
      } catch (error) {
        next(error);
      }
    },
  };
}
