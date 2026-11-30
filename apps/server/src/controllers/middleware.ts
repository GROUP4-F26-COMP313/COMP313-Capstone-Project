import { randomUUID } from "crypto";
import type { NextFunction, Request, Response } from "express";
import { ApplicationError, type ApplicationErrorCode } from "../errors";
import type { SessionService } from "../services/session.service";
import { COOKIE_NAME, cookieValue } from "../utils/sessionCookie";

const APPLICATION_ERROR_STATUS: Record<ApplicationErrorCode, number> = {
  VALIDATION_ERROR: 422,
  INVALID_CREDENTIALS: 401,
  INVALID_TOKEN: 401,
  ADMIN_GOOGLE_FORBIDDEN: 403,
  CONFLICT: 409,
  UNAUTHENTICATED: 401,
  EMAIL_TAKEN: 409,
  USERNAME_TAKEN: 409,
  BUSY: 409,
  SOCKET_REQUIRED: 409,
  PROFILE_REQUIRED: 403,
  BANNED: 403,
  QUEUE_OWNER_REQUIRED: 403,
  MATCH_OWNER_REQUIRED: 403,
  NOT_FOUND: 404,
  USER_NOT_FOUND: 404,
  NOT_A_MATCH: 403,
  NOT_ADMIN: 403,
  RECORDING_EXPIRED: 410,
  RECORDING_STORAGE_UNAVAILABLE: 503,
  TRANSCRIPT_FAILED: 502,
  GUIDELINES_REQUIRED: 403,
  COOLDOWN: 429,
  IN_CALL: 409,
  UNAVAILABLE: 403,
};

export function assignRequestId(_req: Request, res: Response, next: NextFunction): void {
  res.locals.requestId = randomUUID();
  next();
}

export function createRequireSession(sessionService: SessionService) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token = cookieValue(req.get("cookie"), COOKIE_NAME);
      const record = await sessionService.loadUser(token);
      if (!record) {
        sendError(res, 401, "UNAUTHENTICATED", "Sign in required.");
        return;
      }
      res.locals.account = record;
      next();
    } catch (error) {
      next(error);
    }
  };
}

// Allow only authenticated administrators to access admin routes.
export function requireAdmin(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  const account = res.locals.account;

  if (!account || account.user?.role !== "admin") {
    sendError(
      res,
      403,
      "ADMIN_REQUIRED",
      "Administrator access required."
    );
    return;
  }

  next();
}

export function handleError(error: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof ApplicationError) {
    sendError(res, APPLICATION_ERROR_STATUS[error.code], error.code, error.message);
    return;
  }
  if (isParseError(error)) {
    sendError(res, 422, "VALIDATION_ERROR", "Request body must be JSON.");
    return;
  }
  const requestId = typeof res.locals.requestId === "string" ? res.locals.requestId : "request";
  const message = error instanceof Error ? error.message : "request failed";
  console.error(requestId, message);
  sendError(res, 500, "INTERNAL", "Something went wrong.");
}

export function sendError(
  res: Response,
  status: number,
  errorCode: string,
  message: string,
): void {
  const requestId = res.locals.requestId;
  res.status(status).json({
    error_code: errorCode,
    message,
    request_id: typeof requestId === "string" ? requestId : "",
  });
}

function isParseError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    (error as { type?: string }).type === "entity.parse.failed"
  );
}