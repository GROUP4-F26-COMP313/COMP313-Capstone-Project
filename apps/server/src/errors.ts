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

export type ApplicationErrorCode =
  | "VALIDATION_ERROR"
  | "INVALID_CREDENTIALS"
  | "INVALID_TOKEN"
  | "ADMIN_GOOGLE_FORBIDDEN"
  | "CONFLICT"
  | "UNAUTHENTICATED"
  | "EMAIL_TAKEN"
  | "USERNAME_TAKEN"
  | "BUSY"
  | "SOCKET_REQUIRED"
  | "PROFILE_REQUIRED"
  | "BANNED"
  | "QUEUE_OWNER_REQUIRED"
  | "MATCH_OWNER_REQUIRED"
  | "NOT_FOUND"
  | "USER_NOT_FOUND"
  | "NOT_A_MATCH"
  | "UNAVAILABLE"
  | "NOT_ADMIN"
  | "RECORDING_EXPIRED"
  | "RECORDING_STORAGE_UNAVAILABLE"
  | "TRANSCRIPT_FAILED"
  | "GUIDELINES_REQUIRED"
  | "COOLDOWN"
  | "IN_CALL";

export class ApplicationError extends Error {
  constructor(readonly code: ApplicationErrorCode, message: string) {
    super(message);
    this.name = "ApplicationError";
  }
}