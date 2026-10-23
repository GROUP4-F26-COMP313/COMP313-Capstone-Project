import { createHmac, timingSafeEqual } from "crypto";
import type { SessionPayload } from "../types";

export const COOKIE_NAME = "holathere_session";
const MAX_AGE_SECONDS = 24 * 60 * 60;
const MAX_AGE_MS = MAX_AGE_SECONDS * 1000;

export function signSession(
  userId: string,
  googleSubject: string | null,
  secret: string,
  issuedAt: number = Date.now(),
): string {
  const body = Buffer.from(JSON.stringify({ userId, googleSubject, issuedAt })).toString("base64url");
  const signature = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${signature}`;
}

export function readSession(
  token: string | null,
  secret: string,
  now: number = Date.now(),
): SessionPayload | null {
  if (!token || !token.includes(".")) {
    return null;
  }
  const [body, signature] = token.split(".");
  if (!body || !signature) {
    return null;
  }
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (
    actualBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(actualBuffer, expectedBuffer)
  ) {
    return null;
  }
  let payload: Partial<SessionPayload>;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<SessionPayload>;
  } catch {
    return null;
  }
  if (!payload.userId || typeof payload.issuedAt !== "number") {
    return null;
  }
  if (!Object.prototype.hasOwnProperty.call(payload, "googleSubject")) {
    return null;
  }
  const googleSubject = payload.googleSubject;
  if (googleSubject !== null && (typeof googleSubject !== "string" || googleSubject.length === 0)) {
    return null;
  }
  if (typeof googleSubject === "undefined") {
    return null;
  }
  if (now - payload.issuedAt > MAX_AGE_MS) {
    return null;
  }
  return { userId: payload.userId, googleSubject, issuedAt: payload.issuedAt };
}

export function sessionCookieHeader(token: string): string {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE_SECONDS}`;
}

export function clearSessionCookieHeader(): string {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}

export function cookieValue(header: string | undefined, name: string): string | null {
  if (!header) {
    return null;
  }
  const parts = header.split(";");
  for (const part of parts) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      return rest.join("=");
    }
  }
  return null;
}
