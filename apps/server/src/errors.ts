import type { Response } from "express";

export type AccountConflictField = "email" | "username" | "google_subject";

export class AccountConflictError extends Error {
  readonly field: AccountConflictField;
  readonly reason: "taken" | "already_set";

  constructor(field: AccountConflictField, reason: "taken" | "already_set" = "taken") {
    super(field);
    this.name = "AccountConflictError";
    this.field = field;
    this.reason = reason;
  }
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
