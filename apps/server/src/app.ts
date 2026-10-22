import { randomUUID } from "crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { AccountConflictError, sendError } from "./errors";
import { MAX_CERTIFICATE_BYTES, MultipartError, readMultipart, storedFilename } from "./multipart";
import { hashPassword, verifyPassword } from "./passwords";
import {
  COOKIE_NAME,
  clearSessionCookieHeader,
  cookieValue,
  readSession,
  sessionCookieHeader,
  signSession,
} from "./sessionCookie";
import type { AccountRecord, AccountRepository, GoogleIdentity, ProficientRow, UserRecord } from "./types";
import {
  loginIdentifierError,
  normalizeEmail,
  normalizeUsername,
  passwordError,
  USERNAME_MESSAGE,
} from "./validateAccount";
import { validateCertificate } from "./validateCertificate";
import { validateProfile } from "./validateProfile";

interface CreateAppOptions {
  repository: AccountRepository;
  verifyIdToken: (credential: string) => Promise<GoogleIdentity>;
  sessionSecret: string;
}

const LOGIN_CODE = "INVALID_CREDENTIALS";
const LOGIN_MESSAGE = "Email, username, or password is incorrect.";
const ADMIN_GOOGLE_CODE = "ADMIN_GOOGLE_FORBIDDEN";
const ADMIN_GOOGLE_MESSAGE = "Admin accounts cannot sign in with Google.";
const NOT_A_MATCH_CODE = "NOT_A_MATCH";
const NOT_A_MATCH_MESSAGE = "Only a matched partner can view this card.";
const USER_NOT_FOUND_CODE = "USER_NOT_FOUND";
const USER_NOT_FOUND_MESSAGE = "User not found.";
const REVOKED_FOR_MS = 24 * 60 * 60 * 1000;

let dummyPasswordHash: Promise<string> | null = null;

export function createApp({ repository, verifyIdToken, sessionSecret }: CreateAppOptions) {
  const revokedUntil = new Map<string, number>();
  const app = express();

  app.use((_req, res, next) => {
    res.locals.requestId = randomUUID();
    next();
  });
  app.use(express.json());

  app.post("/session/signup", async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as { email?: unknown; username?: unknown; password?: unknown };
      const email = normalizeEmail(body.email);
      const username = normalizeUsername(body.username);
      const passwordMessage = passwordError(body.password);
      if (!email) {
        sendError(res, 422, "VALIDATION_ERROR", "Enter a valid email address.");
        return;
      }
      if (!username) {
        sendError(res, 422, "VALIDATION_ERROR", USERNAME_MESSAGE);
        return;
      }
      if (passwordMessage || typeof body.password !== "string") {
        sendError(res, 422, "VALIDATION_ERROR", passwordMessage ?? "Enter a password.");
        return;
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
        respondWithSession(res, record, sessionSecret, null);
      } catch (error) {
        if (error instanceof AccountConflictError) {
          sendConflict(res, error);
          return;
        }
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

  app.post("/session/login", async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as { identifier?: unknown; password?: unknown };
      const identifierMessage = loginIdentifierError(body.identifier);
      if (identifierMessage) {
        sendError(res, 422, "VALIDATION_ERROR", identifierMessage);
        return;
      }
      const identifier = (body.identifier as string).trim();
      const password = typeof body.password === "string" ? body.password : "";
      const user = await findLoginUser(repository, identifier);
      const matches = user?.password_hash
        ? await verifyPassword(password, user.password_hash)
        : await rejectUnknownPassword(password);
      if (!user || !user.password_hash || !matches) {
        sendError(res, 401, LOGIN_CODE, LOGIN_MESSAGE);
        return;
      }
      const record = await repository.getByUserId(user.id);
      if (!record) {
        sendError(res, 401, LOGIN_CODE, LOGIN_MESSAGE);
        return;
      }
      respondWithSession(res, record, sessionSecret, null);
    } catch (error) {
      next(error);
    }
  });

  app.post("/session/google", async (req, res, next) => {
    try {
      const credential = req.body && (req.body as { credential?: unknown }).credential;
      if (typeof credential !== "string" || credential.length === 0) {
        sendError(res, 401, "INVALID_TOKEN", "Google token was rejected.");
        return;
      }
      let identity: GoogleIdentity;
      try {
        identity = await verifyIdToken(credential);
      } catch {
        sendError(res, 401, "INVALID_TOKEN", "Google token was rejected.");
        return;
      }
      const email = typeof identity.email === "string" ? identity.email.trim().toLowerCase() : "";
      if (!identity.subject || !email || identity.emailVerified !== true) {
        sendError(res, 401, "INVALID_TOKEN", "Google token was rejected.");
        return;
      }

      const existing = await repository.findUserByEmail(email);
      let record: AccountRecord | null = null;
      if (existing) {
        if (existing.role === "admin") {
          sendError(res, 403, ADMIN_GOOGLE_CODE, ADMIN_GOOGLE_MESSAGE);
          return;
        }
        if (existing.google_subject && existing.google_subject !== identity.subject) {
          sendError(res, 409, "CONFLICT", "This Google account is already linked.");
          return;
        }
        record = existing.google_subject
          ? await repository.getByUserId(existing.id)
          : await repository.attachGoogleSubject(existing.id, identity.subject);
        if (!record || record.user.google_subject !== identity.subject) {
          sendError(res, 409, "CONFLICT", "This Google account is already linked.");
          return;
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
              sendError(res, 409, "CONFLICT", "This Google account is already linked.");
              return;
            }
          } else if (error instanceof AccountConflictError) {
            sendConflict(res, error);
            return;
          } else {
            throw error;
          }
        }
      }
      if (!record || record.user.google_subject !== identity.subject) {
        sendError(res, 401, "INVALID_TOKEN", "Google token was rejected.");
        return;
      }
      respondWithSession(res, record, sessionSecret, identity.subject);
    } catch (error) {
      next(error);
    }
  });

  app.post("/session/username", async (req, res, next) => {
    try {
      const record = await requireUser(req, res, repository, sessionSecret, revokedUntil);
      if (!record) {
        return;
      }
      const username = normalizeUsername((req.body as { username?: unknown } | undefined)?.username);
      if (!username) {
        sendError(res, 422, "VALIDATION_ERROR", USERNAME_MESSAGE);
        return;
      }
      try {
        const saved = await repository.setUsername(record.user.id, username);
        if (!saved) {
          sendError(res, 401, "UNAUTHENTICATED", "Sign in required.");
          return;
        }
        res.status(200).json(sessionBody(saved));
      } catch (error) {
        if (error instanceof AccountConflictError) {
          sendConflict(res, error);
          return;
        }
        throw error;
      }
    } catch (error) {
      next(error);
    }
  });

  app.post("/session/logout", (req, res) => {
    const token = cookieValue(req.get("cookie"), COOKIE_NAME);
    if (token) {
      revokeSessionToken(revokedUntil, token);
    }
    res.setHeader("Set-Cookie", clearSessionCookieHeader());
    res.status(204).end();
  });

  app.get("/profile", async (req, res, next) => {
    try {
      const record = await requireUser(req, res, repository, sessionSecret, revokedUntil);
      if (!record) {
        return;
      }
      res.status(200).json(editableProfile(record));
    } catch (error) {
      next(error);
    }
  });

  app.put("/profile", async (req, res, next) => {
    try {
      const record = await requireUser(req, res, repository, sessionSecret, revokedUntil);
      if (!record) {
        return;
      }
      const parsed = validateProfile(req.body);
      if (!parsed.ok) {
        sendError(res, 422, "VALIDATION_ERROR", parsed.message);
        return;
      }
      const saved = await repository.saveProfile(record.user.id, parsed.value);
      if (!saved) {
        sendError(res, 401, "UNAUTHENTICATED", "Sign in required.");
        return;
      }
      res.status(200).json(editableProfile(saved));
    } catch (error) {
      next(error);
    }
  });

  app.post("/proficient-languages/:id/certificates", async (req, res, next) => {
    try {
      const record = await requireUser(req, res, repository, sessionSecret, revokedUntil);
      if (!record) {
        return;
      }
      let form;
      try {
        form = await readMultipart(req);
      } catch (error) {
        if (error instanceof MultipartError) {
          sendError(res, 422, "VALIDATION_ERROR", error.message);
          return;
        }
        throw error;
      }
      const language = await repository.findProficientLanguage(routeParam(req.params.id));
      if (!language || language.user_id !== record.user.id) {
        sendError(res, 404, "NOT_FOUND", "Proficient language not found.");
        return;
      }
      const parsed = validateCertificate(form.fields.get("exam"), form.fields.get("scores"));
      if (!parsed.ok) {
        sendError(res, 422, "VALIDATION_ERROR", parsed.message);
        return;
      }
      const filename = form.file ? storedFilename(form.file.filename) : "";
      if (!form.file || !filename) {
        sendError(res, 422, "VALIDATION_ERROR", "A certificate file is required.");
        return;
      }
      if (form.file.data.length > MAX_CERTIFICATE_BYTES) {
        sendError(res, 422, "VALIDATION_ERROR", "Certificate file must be at most 2 MB.");
        return;
      }
      // Bytes are read only to measure the upload. They are not written to disk
      // or Postgres. file_object_key stays empty because no blob store is named.
      const sizeBytes = form.file.data.length;
      const mediaType = form.file.mediaType;
      const saved = await repository.createCertificateSubmission({
        userId: record.user.id,
        proficientLanguageId: language.id,
        exam: parsed.exam,
        scores: parsed.scores,
        originalFilename: filename,
        mediaType,
        sizeBytes,
        moduleResult: parsed.moduleResult,
      });
      if (!saved) {
        sendError(res, 404, "NOT_FOUND", "Proficient language not found.");
        return;
      }
      res.status(201).json(saved);
    } catch (error) {
      next(error);
    }
  });

  app.get("/partners/:username/profile", async (req, res, next) => {
    try {
      const record = await requireUser(req, res, repository, sessionSecret, revokedUntil);
      if (!record) {
        return;
      }
      const partnerUser = await repository.findUserByUsername(routeParam(req.params.username));
      if (!partnerUser) {
        sendError(res, 404, USER_NOT_FOUND_CODE, USER_NOT_FOUND_MESSAGE);
        return;
      }
      const matched = await repository.hasActiveMatch(record.user.id, partnerUser.id);
      if (!matched) {
        sendError(res, 403, NOT_A_MATCH_CODE, NOT_A_MATCH_MESSAGE);
        return;
      }
      const partner = await repository.getByUserId(partnerUser.id);
      if (!partner) {
        sendError(res, 404, USER_NOT_FOUND_CODE, USER_NOT_FOUND_MESSAGE);
        return;
      }
      res.status(200).json(partnerCard(partner));
    } catch (error) {
      next(error);
    }
  });

  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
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
  });

  return app;
}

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

function respondWithSession(
  res: Response,
  record: AccountRecord,
  sessionSecret: string,
  googleSubject: string | null,
): void {
  res.setHeader(
    "Set-Cookie",
    sessionCookieHeader(signSession(record.user.id, googleSubject, sessionSecret)),
  );
  res.status(200).json(sessionBody(record));
}

function sendConflict(res: Response, error: AccountConflictError): void {
  if (error.field === "email") {
    sendError(res, 409, "EMAIL_TAKEN", "An account with this email already exists.");
    return;
  }
  if (error.field === "username") {
    sendError(
      res,
      409,
      "USERNAME_TAKEN",
      error.reason === "already_set"
        ? "A username is already saved."
        : "This username is already taken.",
    );
    return;
  }
  sendError(res, 409, "CONFLICT", "This Google account is already linked.");
}

function currentSession(
  req: Request,
  sessionSecret: string,
  revokedUntil: Map<string, number>,
) {
  const token = cookieValue(req.get("cookie"), COOKIE_NAME);
  if (!token || isSessionRevoked(revokedUntil, token)) {
    return null;
  }
  return readSession(token, sessionSecret);
}

async function loadUser(
  req: Request,
  repository: AccountRepository,
  sessionSecret: string,
  revokedUntil: Map<string, number>,
) {
  const session = currentSession(req, sessionSecret, revokedUntil);
  if (!session) {
    return null;
  }
  const record = await repository.getByUserId(session.userId);
  if (!record) {
    return null;
  }
  if (session.googleSubject !== null && session.googleSubject !== record.user.google_subject) {
    return null;
  }
  return record;
}

function revokeSessionToken(revokedUntil: Map<string, number>, token: string, now = Date.now()): void {
  revokedUntil.set(token, now + REVOKED_FOR_MS);
  if (revokedUntil.size <= 500) {
    return;
  }
  for (const [key, until] of revokedUntil) {
    if (until <= now) {
      revokedUntil.delete(key);
    }
  }
}

function isSessionRevoked(revokedUntil: Map<string, number>, token: string, now = Date.now()): boolean {
  const until = revokedUntil.get(token);
  if (until === undefined) {
    return false;
  }
  if (until <= now) {
    revokedUntil.delete(token);
    return false;
  }
  return true;
}

async function requireUser(
  req: Request,
  res: Response,
  repository: AccountRepository,
  sessionSecret: string,
  revokedUntil: Map<string, number>,
) {
  const record = await loadUser(req, repository, sessionSecret, revokedUntil);
  if (!record) {
    sendError(res, 401, "UNAUTHENTICATED", "Sign in required.");
    return null;
  }
  return record;
}

function publicUser(user: UserRecord) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    google_subject: user.google_subject,
    display_name: user.display_name,
    created_at: user.created_at,
  };
}

function sessionBody(record: AccountRecord) {
  return {
    user: publicUser(record.user),
    profile: {
      native_language: record.profile.native_language,
      introduction: record.profile.introduction,
      weight: record.profile.weight,
      consecutive_misconduct_reports: record.profile.consecutive_misconduct_reports,
      warning_gate_open: record.profile.warning_gate_open,
      banned_until: record.profile.banned_until,
      guidelines_version_accepted: record.profile.guidelines_version_accepted,
      proficient: record.profile.proficient.map(publicProficient),
      targets: record.profile.targets,
    },
  };
}

function routeParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return value ?? "";
}

function partnerCard(record: AccountRecord) {
  return {
    display_name: record.user.display_name,
    native_language: record.profile.native_language,
    proficient: record.profile.proficient.map(publicProficient),
    targets: record.profile.targets,
  };
}

function editableProfile(record: AccountRecord) {
  return {
    display_name: record.user.display_name,
    username: record.user.username,
    native_language: record.profile.native_language,
    introduction: record.profile.introduction,
    proficient: record.profile.proficient.map(ownerProficient),
    targets: record.profile.targets,
  };
}

function ownerProficient(row: ProficientRow) {
  return {
    id: row.id,
    language: row.language,
    claimed_cefr: row.claimed_cefr,
    verified: row.verified,
  };
}

function publicProficient(row: ProficientRow) {
  return {
    language: row.language,
    claimed_cefr: row.claimed_cefr,
    verified: row.verified,
  };
}

function isParseError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "type" in error &&
    (error as { type?: string }).type === "entity.parse.failed"
  );
}
