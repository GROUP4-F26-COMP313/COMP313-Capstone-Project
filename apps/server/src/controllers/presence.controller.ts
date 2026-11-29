
import type {
  NextFunction,
  Request,
  Response,
} from "express";

import { ApplicationError } from "../errors";
import type { AccountRecord } from "../types";
import type {
  PresenceAccessService,
} from "../services/presenceAccess.service";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createPresenceController(
  access: PresenceAccessService,
) {
  return {
    async getStatus(
      req: Request,
      res: Response,
      next: NextFunction,
    ) {
      try {
        const account = res.locals.account as AccountRecord;
        const targetId = req.params.userId;

        if (
          typeof targetId !== "string" ||
          !UUID.test(targetId)
        ) {
          throw new ApplicationError(
            "VALIDATION_ERROR",
            "A valid user_id is required.",
          );
        }

        const status = await access.getStatus(
          account.user.id,
          targetId.toLowerCase(),
        );

        res.set("Cache-Control", "no-store");

        res.status(200).json({
          user_id: targetId.toLowerCase(),
          status,
        });
      } catch (error) {
        next(error);
      }
    },
  };
}
