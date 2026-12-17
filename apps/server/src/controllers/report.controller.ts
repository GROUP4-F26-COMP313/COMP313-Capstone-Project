import type { NextFunction, Request, Response } from "express";
import { ApplicationError } from "../errors";
import type { createReportService } from "../services/report.service";
import type { AccountRecord } from "../types";

export function createReportController(reports: ReturnType<typeof createReportService>) {
  return {
    async ownHistory(req: Request, res: Response, next: NextFunction) {
      try {
        const record = requireAccount(res);
        res.set("Cache-Control", "no-store").status(200).json(await reports.ownHistory(record.user.id, req.query.cursor));
      } catch (error) {
        next(error);
      }
    },
    async list(_req: Request, res: Response, next: NextFunction) {
      try {
        requireAdmin(res);
        res.set("Cache-Control", "no-store").status(200).json({ reports: await reports.list() });
      } catch (error) {
        next(error);
      }
    },
    async get(req: Request, res: Response, next: NextFunction) {
      try {
        requireAdmin(res);
        const report = await reports.get(paramId(req));
        res.set("Cache-Control", "no-store").status(200).json({ report });
      } catch (error) {
        next(error);
      }
    },
    async video(req: Request, res: Response, next: NextFunction) {
      try {
        requireAdmin(res);
        res.set("Cache-Control", "no-store").status(200).json(await reports.video(paramId(req)));
      } catch (error) {
        next(error);
      }
    },
    async retry(req: Request, res: Response, next: NextFunction) {
      try {
        requireAdmin(res);
        const report = await reports.retryTranscript(paramId(req));
        res.set("Cache-Control", "no-store").status(200).json({ report });
      } catch (error) {
        next(error);
      }
    },
    async confirm(req: Request, res: Response, next: NextFunction) {
      try {
        requireAdmin(res);
        const report = await reports.confirm(paramId(req));
        res.set("Cache-Control", "no-store").status(200).json({ report });
      } catch (error) {
        next(error);
      }
    },
    async abusive(req: Request, res: Response, next: NextFunction) {
      try {
        requireAdmin(res);
        const report = await reports.markAbusive(paramId(req));
        res.set("Cache-Control", "no-store").status(200).json({ report });
      } catch (error) {
        next(error);
      }
    },
    async file(req: Request, res: Response, next: NextFunction) {
      try {
        const record = res.locals.account as AccountRecord | undefined;
        if (!record) throw new ApplicationError("UNAUTHENTICATED", "Sign in required.");
        const report = await reports.file(record.user.id, paramSessionId(req), req.body);
        res.set("Cache-Control", "no-store").status(201).json(report);
      } catch (error) {
        next(error);
      }
    },
    async listNotices(_req: Request, res: Response, next: NextFunction) {
      try {
        const record = requireAccount(res);
        const notices = await reports.listNotices(record.user.id);
        res.set("Cache-Control", "no-store").status(200).json({ notices });
      } catch (error) {
        next(error);
      }
    },
    async acknowledgeNotice(req: Request, res: Response, next: NextFunction) {
      try {
        const record = requireAccount(res);
        await reports.acknowledgeNotice(record.user.id, paramId(req));
        res.set("Cache-Control", "no-store").status(204).end();
      } catch (error) {
        next(error);
      }
    },
    async dismiss(req: Request, res: Response, next: NextFunction) {
      try {
        requireAdmin(res);
        const report = await reports.dismiss(paramId(req), req.body);
        res.set("Cache-Control", "no-store").status(200).json({ report });
      } catch (error) {
        next(error);
      }
    },
  };
}

function requireAccount(res: Response) {
  const record = res.locals.account as AccountRecord | undefined;
  if (!record) throw new ApplicationError("UNAUTHENTICATED", "Sign in required.");
  return record;
}

function requireAdmin(res: Response) {
  const record = requireAccount(res);
  if (record.user.role !== "admin") {
    throw new ApplicationError("NOT_ADMIN", "Administrator access required.");
  }
}

function paramSessionId(req: Request) {
  const id = req.params.sessionId;
  if (typeof id !== "string" || id.length === 0) {
    throw new ApplicationError("NOT_FOUND", "Call session not found.");
  }
  return id;
}

function paramId(req: Request) {
  const id = req.params.id;
  if (typeof id !== "string" || id.length === 0) {
    throw new ApplicationError("NOT_FOUND", "Report not found.");
  }
  return id;
}
