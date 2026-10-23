import type { NextFunction, Request, Response } from "express";
import type { AuthService } from "../services/auth.service";
import type { SessionService } from "../services/session.service";
import type { AccountRecord } from "../types";
import { sessionBody } from "../utils/accountResponse";
import {
  COOKIE_NAME,
  clearSessionCookieHeader,
  cookieValue,
  sessionCookieHeader,
} from "../utils/sessionCookie";

export function createAuthController(authService: AuthService, sessionService: SessionService) {
  return {
    async signup(req: Request, res: Response, next: NextFunction) {
      try {
        const record = await authService.signup(req.body);
        respondWithSession(res, record, sessionService, null);
      } catch (error) {
        next(error);
      }
    },
    async login(req: Request, res: Response, next: NextFunction) {
      try {
        const record = await authService.login(req.body);
        respondWithSession(res, record, sessionService, null);
      } catch (error) {
        next(error);
      }
    },
    async google(req: Request, res: Response, next: NextFunction) {
      try {
        const { record, googleSubject } = await authService.google(req.body);
        respondWithSession(res, record, sessionService, googleSubject);
      } catch (error) {
        next(error);
      }
    },
    async setUsername(req: Request, res: Response, next: NextFunction) {
      try {
        const record = res.locals.account as AccountRecord;
        const saved = await authService.setUsername(record.user.id, req.body);
        res.status(200).json(sessionBody(saved));
      } catch (error) {
        next(error);
      }
    },
    logout(req: Request, res: Response) {
      const token = cookieValue(req.get("cookie"), COOKIE_NAME);
      if (token) {
        sessionService.revokeToken(token);
      }
      res.setHeader("Set-Cookie", clearSessionCookieHeader());
      res.status(204).end();
    },
  };
}

function respondWithSession(
  res: Response,
  record: AccountRecord,
  sessionService: SessionService,
  googleSubject: string | null,
): void {
  res.setHeader(
    "Set-Cookie",
    sessionCookieHeader(sessionService.sign(record.user.id, googleSubject)),
  );
  res.status(200).json(sessionBody(record));
}
