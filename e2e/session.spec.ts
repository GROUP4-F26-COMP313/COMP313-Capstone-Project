import { signSession } from "../apps/server/src/sessionCookie";
import { expect, send, SESSION_SECRET, sessionCookie, test } from "./fixtures";

const strongPassword = "Sup3r-Secret!";

const adaSignup = {
  email: "Ada@Example.com",
  username: "AdaLovelace",
  password: strongPassword,
};

test("invalid Google token returns 401 and creates no user", async ({
  google,
  playwright,
  baseURL,
  repository,
}) => {
  google.verify = async () => {
    throw new Error("rejected");
  };
  const response = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/google",
    body: { credential: "bad-token" },
  });
  expect(response.status).toBe(401);
  expect(response.json?.error_code).toBe("INVALID_TOKEN");
  expect(typeof response.json?.message).toBe("string");
  expect(typeof response.json?.request_id).toBe("string");
  expect(repository.users.length).toBe(0);
});

test("a Google token with no email or an unverified email returns 401 and creates no user", async ({
  google,
  playwright,
  baseURL,
  repository,
}) => {
  google.verify = async () => ({
    subject: "google-subject-1",
    email: null,
    emailVerified: false,
  });
  const missing = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/google",
    body: { credential: "valid-token" },
  });
  expect(missing.status).toBe(401);
  expect(missing.json?.error_code).toBe("INVALID_TOKEN");
  expect(repository.users.length).toBe(0);

  google.verify = async () => ({
    subject: "google-subject-1",
    email: "ada@gmail.com",
    emailVerified: false,
  });
  const rejected = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/google",
    body: { credential: "valid-token" },
  });
  expect(rejected.status).toBe(401);
  expect(rejected.json?.error_code).toBe("INVALID_TOKEN");
  expect(repository.users.length).toBe(0);
});

test("a weak password returns 422 and creates no user", async ({ playwright, baseURL, repository }) => {
  const response = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/signup",
    body: { ...adaSignup, password: "abcdefghijkl" },
  });
  expect(response.status).toBe(422);
  expect(response.json?.error_code).toBe("VALIDATION_ERROR");
  expect(repository.users.length).toBe(0);
});

test("sign-up creates one user, display_name is the username, and weight is 70", async ({
  playwright,
  baseURL,
  repository,
}) => {
  const response = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/signup",
    body: adaSignup,
  });
  expect(response.status).toBe(200);
  expect(response.json?.user.email).toBe("ada@example.com");
  expect(response.json?.user.username).toBe("AdaLovelace");
  expect(response.json?.user.display_name).toBe("AdaLovelace");
  expect(response.json?.user.password_hash).toBeUndefined();
  expect(response.json?.profile.weight).toBe(70);
  expect(response.json?.profile.native_language).toBeNull();
  expect(response.json?.profile.consecutive_misconduct_reports).toBe(0);
  expect(repository.users.length).toBe(1);
  expect(repository.users[0]?.display_name).toBe("AdaLovelace");
  expect(repository.users[0]?.password_hash?.startsWith("scrypt$")).toBe(true);
  expect(repository.users[0]?.password_hash).not.toBe(strongPassword);
  const cookie = sessionCookie(response.setCookie);
  expect(cookie).toBeTruthy();
  expect(response.setCookie[0]).toContain("HttpOnly");
  expect(response.setCookie[0]).toContain("SameSite=Lax");
  expect(response.setCookie[0]).toContain("Max-Age=86400");
});

test("duplicate email and duplicate username return 409", async ({ playwright, baseURL, repository }) => {
  await send(playwright, baseURL, { method: "POST", path: "/session/signup", body: adaSignup });
  const sameEmail = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/signup",
    body: { ...adaSignup, email: "ada@example.com", username: "AnotherName" },
  });
  expect(sameEmail.status).toBe(409);
  expect(sameEmail.json?.error_code).toBe("EMAIL_TAKEN");
  const sameUsername = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/signup",
    body: { ...adaSignup, email: "other@example.com", username: "adalovelace" },
  });
  expect(sameUsername.status).toBe(409);
  expect(sameUsername.json?.error_code).toBe("USERNAME_TAKEN");
  expect(repository.users.length).toBe(1);
});

test("login works by email and by username", async ({ playwright, baseURL }) => {
  await send(playwright, baseURL, { method: "POST", path: "/session/signup", body: adaSignup });
  const byEmail = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/login",
    body: { identifier: "ADA@example.com", password: strongPassword },
  });
  expect(byEmail.status).toBe(200);
  expect(byEmail.json?.user.username).toBe("AdaLovelace");
  expect(sessionCookie(byEmail.setCookie)).toBeTruthy();
  const byUsername = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/login",
    body: { identifier: "adalovelace", password: strongPassword },
  });
  expect(byUsername.status).toBe(200);
  expect(byUsername.json?.user.email).toBe("ada@example.com");
  expect(byUsername.json?.user.display_name).toBe("AdaLovelace");
});

test("wrong password and an unknown identifier return the same 401", async ({
  playwright,
  baseURL,
  repository,
}) => {
  await send(playwright, baseURL, { method: "POST", path: "/session/signup", body: adaSignup });
  const wrongPassword = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/login",
    body: { identifier: "ada@example.com", password: "Wrong-Password1!" },
  });
  const unknown = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/login",
    body: { identifier: "nobody@example.com", password: strongPassword },
  });
  expect(wrongPassword.status).toBe(401);
  expect(unknown.status).toBe(401);
  expect(wrongPassword.json?.error_code).toBe(unknown.json?.error_code);
  expect(wrongPassword.json?.message).toBe(unknown.json?.message);
  expect(wrongPassword.json?.error_code).toBe("INVALID_CREDENTIALS");
  expect(repository.users.length).toBe(1);
});

test("a Google token with a new email creates one user and a session, with no username", async ({
  google,
  playwright,
  baseURL,
  repository,
}) => {
  google.verify = async () => ({
    subject: "google-subject-1",
    email: "Ada@Gmail.com",
    emailVerified: true,
  });
  const response = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/google",
    body: { credential: "valid-token" },
  });
  expect(response.status).toBe(200);
  expect(response.json?.user.email).toBe("ada@gmail.com");
  expect(response.json?.user.username).toBeNull();
  expect(response.json?.user.display_name).toBe("");
  expect(response.json?.user.google_subject).toBe("google-subject-1");
  expect(response.json?.user.password_hash).toBeUndefined();
  expect(response.json?.profile.weight).toBe(70);
  expect(repository.users.length).toBe(1);
  expect(repository.users[0]?.password_hash).toBeNull();
  expect(sessionCookie(response.setCookie)).toBeTruthy();
});

test("POST /session/username sets username and display_name", async ({
  google,
  playwright,
  baseURL,
  repository,
}) => {
  google.verify = async () => ({
    subject: "google-subject-1",
    email: "ada@gmail.com",
    emailVerified: true,
  });
  const signedIn = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/google",
    body: { credential: "valid-token" },
  });
  const cookie = sessionCookie(signedIn.setCookie);
  const invalid = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/username",
    cookie,
    body: { username: "1bad" },
  });
  expect(invalid.status).toBe(422);
  const saved = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/username",
    cookie,
    body: { username: "AdaLovelace" },
  });
  expect(saved.status).toBe(200);
  expect(saved.json?.user.username).toBe("AdaLovelace");
  expect(saved.json?.user.display_name).toBe("AdaLovelace");
  expect(repository.users[0]?.display_name).toBe("AdaLovelace");
  const profile = await send(playwright, baseURL, { method: "GET", path: "/profile", cookie });
  expect(profile.json?.username).toBe("AdaLovelace");
  expect(profile.json?.display_name).toBe("AdaLovelace");
});

test("a Google token whose email matches an existing user signs in to that user", async ({
  google,
  playwright,
  baseURL,
  repository,
}) => {
  google.verify = async () => ({
    subject: "google-subject-9",
    email: "ada@example.com",
    emailVerified: true,
  });
  const created = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/signup",
    body: adaSignup,
  });
  const response = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/google",
    body: { credential: "valid-token" },
  });
  expect(response.status).toBe(200);
  expect(response.json?.user.id).toBe(created.json?.user.id);
  expect(response.json?.user.username).toBe("AdaLovelace");
  expect(response.json?.user.display_name).toBe("AdaLovelace");
  expect(repository.users.length).toBe(1);
  expect(repository.users[0]?.google_subject).toBe("google-subject-9");
});

test("logout clears the cookie and the next profile read is 401", async ({ playwright, baseURL }) => {
  const signedIn = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/signup",
    body: adaSignup,
  });
  const cookie = sessionCookie(signedIn.setCookie);
  const loggedOut = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/logout",
    cookie,
  });
  expect(loggedOut.status).toBe(204);
  expect(loggedOut.setCookie[0]).toContain("Max-Age=0");
  const profile = await send(playwright, baseURL, { method: "GET", path: "/profile" });
  expect(profile.status).toBe(401);
  expect(profile.json?.error_code).toBe("UNAUTHENTICATED");
});

test("a session older than 24 hours is rejected", async ({ repository, playwright, baseURL }) => {
  const created = await repository.createUserWithShell({
    email: "ada@example.com",
    username: "AdaLovelace",
    passwordHash: null,
    googleSubject: null,
    displayName: "AdaLovelace",
  });
  const issuedAt = Date.now() - 25 * 60 * 60 * 1000;
  const token = signSession(created.user.id, SESSION_SECRET, issuedAt);
  const response = await send(playwright, baseURL, {
    method: "GET",
    path: "/profile",
    cookie: `holathere_session=${token}`,
  });
  expect(response.status).toBe(401);
});

test("POST /session/username without a session returns 401", async ({ playwright, baseURL }) => {
  const response = await send(playwright, baseURL, {
    method: "POST",
    path: "/session/username",
    body: { username: "AdaLovelace" },
  });
  expect(response.status).toBe(401);
  expect(response.json?.error_code).toBe("UNAUTHENTICATED");
});
