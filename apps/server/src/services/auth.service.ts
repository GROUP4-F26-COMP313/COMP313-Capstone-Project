import { AccountConflictError, ApplicationError } from "../errors";
import type { AccountRecord, AccountRepository, GoogleIdentity, UserRecord } from "../types";
import { hashPassword, verifyPassword } from "../utils/passwords";
import {
  loginIdentifierError,
  normalizeEmail,
  normalizeUsername,
  passwordError,
  USERNAME_MESSAGE,
} from "../utils/validateAccount";

interface AuthServiceOptions {
  repository: AccountRepository;
  verifyIdToken: (credential: string) => Promise<GoogleIdentity>;
}

const LOGIN_CODE = "INVALID_CREDENTIALS";
const LOGIN_MESSAGE = "Email, username, or password is incorrect.";
const ADMIN_GOOGLE_CODE = "ADMIN_GOOGLE_FORBIDDEN";
const ADMIN_GOOGLE_MESSAGE = "Admin accounts cannot sign in with Google.";

let dummyPasswordHash: Promise<string> | null = null;

export function createAuthService({ repository, verifyIdToken }: AuthServiceOptions) {
  return {
    async signup(input: unknown) {
      const body = (input ?? {}) as { email?: unknown; username?: unknown; password?: unknown };
      const email = normalizeEmail(body.email);
      const username = normalizeUsername(body.username);
      const passwordMessage = passwordError(body.password);
      if (!email) {
        throw new ApplicationError("VALIDATION_ERROR", "Enter a valid email address.");
      }
      if (!username) {
        throw new ApplicationError("VALIDATION_ERROR", USERNAME_MESSAGE);
      }
      if (passwordMessage || typeof body.password !== "string") {
        throw new ApplicationError("VALIDATION_ERROR", passwordMessage ?? "Enter a password.");
      }
      const passwordHash = await hashPassword(body.password);
      try {
        const record = await repository.createUserWithShell({
          email,
          username,
          passwordHash,
          googleSubject: null,
          displayName: username,
        });
        return record;
      } catch (error) {
        if (error instanceof AccountConflictError) {
          throw accountConflict(error);
        }
        throw error;
      }
    },

    async login(input: unknown) {
      const body = (input ?? {}) as { identifier?: unknown; password?: unknown };
      const identifierMessage = loginIdentifierError(body.identifier);
      if (identifierMessage) {
        throw new ApplicationError("VALIDATION_ERROR", identifierMessage);
      }
      const identifier = (body.identifier as string).trim();
      const password = typeof body.password === "string" ? body.password : "";
      const user = await findLoginUser(repository, identifier);
      const matches = user?.password_hash
        ? await verifyPassword(password, user.password_hash)
        : await rejectUnknownPassword(password);
      if (!user || !user.password_hash || !matches) {
        throw new ApplicationError(LOGIN_CODE, LOGIN_MESSAGE);
      }
      const record = await repository.getByUserId(user.id);
      if (!record) {
        throw new ApplicationError(LOGIN_CODE, LOGIN_MESSAGE);
      }
      return record;
    },

    async google(input: unknown) {
      const credential = input && (input as { credential?: unknown }).credential;
      if (typeof credential !== "string" || credential.length === 0) {
        throw new ApplicationError("INVALID_TOKEN", "Google token was rejected.");
      }
      let identity: GoogleIdentity;
      try {
        identity = await verifyIdToken(credential);
      } catch {
        throw new ApplicationError("INVALID_TOKEN", "Google token was rejected.");
      }
      const email = typeof identity.email === "string" ? identity.email.trim().toLowerCase() : "";
      if (!identity.subject || !email || identity.emailVerified !== true) {
        throw new ApplicationError("INVALID_TOKEN", "Google token was rejected.");
      }

      const existing = await repository.findUserByEmail(email);
      let record: AccountRecord | null = null;
      if (existing) {
        if (existing.role === "admin") {
          throw new ApplicationError(ADMIN_GOOGLE_CODE, ADMIN_GOOGLE_MESSAGE);
        }
        if (existing.google_subject && existing.google_subject !== identity.subject) {
          throw new ApplicationError("CONFLICT", "This Google account is already linked.");
        }
        record = existing.google_subject
          ? await repository.getByUserId(existing.id)
          : await repository.attachGoogleSubject(existing.id, identity.subject);
        if (!record || record.user.google_subject !== identity.subject) {
          throw new ApplicationError("CONFLICT", "This Google account is already linked.");
        }
      } else {
        try {
          record = await repository.createUserWithShell({
            email,
            username: null,
            passwordHash: null,
            googleSubject: identity.subject,
            displayName: "",
          });
        } catch (error) {
          if (error instanceof AccountConflictError && error.field === "google_subject") {
            const linked = await repository.findUserByGoogleSubject(identity.subject);
            if (linked?.email?.toLowerCase() === email) {
              record = await repository.getByUserId(linked.id);
            } else {
              throw new ApplicationError("CONFLICT", "This Google account is already linked.");
            }
          } else if (error instanceof AccountConflictError) {
            throw accountConflict(error);
          } else {
            throw error;
          }
        }
      }
      if (!record || record.user.google_subject !== identity.subject) {
        throw new ApplicationError("INVALID_TOKEN", "Google token was rejected.");
      }
      return { record, googleSubject: identity.subject };
    },

    async setUsername(userId: string, body: unknown) {
      const username = normalizeUsername((body as { username?: unknown } | undefined)?.username);
      if (!username) {
        throw new ApplicationError("VALIDATION_ERROR", USERNAME_MESSAGE);
      }
      try {
        const saved = await repository.setUsername(userId, username);
        if (!saved) {
          throw new ApplicationError("UNAUTHENTICATED", "Sign in required.");
        }
        return saved;
      } catch (error) {
        if (error instanceof AccountConflictError) {
          throw accountConflict(error);
        }
        throw error;
      }
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;

async function findLoginUser(
  repository: AccountRepository,
  identifier: string,
): Promise<UserRecord | null> {
  if (identifier.includes("@")) {
    return repository.findUserByEmail(identifier);
  }
  return repository.findUserByUsername(identifier);
}

async function rejectUnknownPassword(password: string): Promise<false> {
  if (!dummyPasswordHash) {
    dummyPasswordHash = hashPassword("not-a-real-password");
  }
  await verifyPassword(password, await dummyPasswordHash);
  return false;
}

function accountConflict(error: AccountConflictError): ApplicationError {
  if (error.field === "email") {
    return new ApplicationError("EMAIL_TAKEN", "An account with this email already exists.");
  }
  if (error.field === "username") {
    return new ApplicationError(
      "USERNAME_TAKEN",
      error.reason === "already_set"
        ? "A username is already saved."
        : "This username is already taken.",
    );
  }
  return new ApplicationError("CONFLICT", "This Google account is already linked.");
}
