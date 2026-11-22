import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import test from "./playwrightCase";
import { googleVerifier, openServer, postJson, sessionToken, setCookieLines } from "./helpers/http";
import { createApp } from "../apps/server/src/app";
import { createMemoryRepository, type MemoryRepository } from "../apps/server/src/repositories/memory";
import { COOKIE_NAME, cookieValue, readSession, signSession } from "../apps/server/src/utils/sessionCookie";
import type { GoogleIdentity } from "../apps/server/src/types";

const SECRET = "test-session-secret";

function listen(repository: MemoryRepository, identities: Map<string, GoogleIdentity>) {
  return openServer(createServer(createApp({
    repository,
    sessionSecret: SECRET,
    verifyIdToken: googleVerifier(identities),
  })));
}

test("a Google session is bound to one subject and logout kills that cookie", async () => {
  const repository = createMemoryRepository();
  const identities = new Map<string, GoogleIdentity>([
    ["raw-token-ada", { subject: "sub-ada", email: "ada.google@example.com", emailVerified: true }],
    ["raw-token-other", { subject: "sub-other", email: "ada.google@example.com", emailVerified: true }],
    ["raw-token-bea", { subject: "sub-bea", email: "bea.google@example.com", emailVerified: true }],
    ["raw-token-taken", { subject: "sub-ada", email: "bea.google@example.com", emailVerified: true }],
  ]);
  const { baseUrl, close } = await listen(repository, identities);
  try {
    const rejected = await postJson(baseUrl, "/session/google", { credential: "not-a-token" });
    assert.equal(rejected.status, 401);
    assert.equal(repository.users.length, 0);

    const created = await postJson(baseUrl, "/session/google", { credential: "raw-token-ada" });
    assert.equal(created.status, 200);
    const createdBody = (await created.json()) as { user: { email: string; google_subject: string } };
    assert.equal(createdBody.user.google_subject, "sub-ada");
    assert.equal(JSON.stringify(createdBody).includes("raw-token-ada"), false);
    const googleCookie = sessionToken(created);
    assert.ok(googleCookie);
    assert.equal(googleCookie.includes("raw-token-ada"), false);
    const googleSession = readSession(googleCookie, SECRET);
    assert.equal(googleSession?.googleSubject, "sub-ada");
    assert.equal(repository.users.length, 1);
    assert.equal(JSON.stringify(repository.users).includes("raw-token-ada"), false);

    const again = await postJson(baseUrl, "/session/google", { credential: "raw-token-ada" });
    assert.equal(again.status, 200);
    assert.equal(repository.users.length, 1);

    const conflict = await postJson(baseUrl, "/session/google", { credential: "raw-token-other" });
    assert.equal(conflict.status, 409);
    assert.equal(sessionToken(conflict), null);
    assert.equal(repository.users[0]?.google_subject, "sub-ada");

    const bea = await postJson(baseUrl, "/session/google", { credential: "raw-token-bea" });
    assert.equal(bea.status, 200);
    const beaId = repository.users.find((user) => user.email === "bea.google@example.com")?.id;
    assert.ok(beaId);
    const crossed = signSession(beaId, "sub-ada", SECRET);
    const crossedProfile = await fetch(`${baseUrl}/profile`, {
      headers: { cookie: `${COOKIE_NAME}=${crossed}` },
    });
    assert.equal(crossedProfile.status, 401);
    const crossedBody = await crossedProfile.text();
    assert.equal(crossedBody.includes("ada.google@example.com"), false);
    assert.equal(crossedBody.includes("bea.google@example.com"), false);

    const ownProfile = await fetch(`${baseUrl}/profile`, {
      headers: { cookie: `${COOKIE_NAME}=${googleCookie}` },
    });
    assert.equal(ownProfile.status, 200);

    const logout = await fetch(`${baseUrl}/session/logout`, {
      method: "POST",
      headers: { cookie: `${COOKIE_NAME}=${googleCookie}` },
    });
    assert.equal(logout.status, 204);
    const cleared = setCookieLines(logout)[0] ?? "";
    assert.match(cleared, /Max-Age=0/);
    assert.equal(cookieValue(cleared, COOKIE_NAME), "");
    const replay = await fetch(`${baseUrl}/profile`, {
      headers: { cookie: `${COOKIE_NAME}=${googleCookie}` },
    });
    assert.equal(replay.status, 401);

    const missing = await fetch(`${baseUrl}/session/logout`, { method: "POST" });
    assert.equal(missing.status, 204);
    assert.match(setCookieLines(missing)[0] ?? "", /Max-Age=0/);

    const taken = await postJson(baseUrl, "/session/google", { credential: "raw-token-taken" });
    assert.equal(taken.status, 409);
    const beaRow = repository.users.find((user) => user.id === beaId);
    assert.equal(beaRow?.google_subject, "sub-bea");

    const cara = await postJson(baseUrl, "/session/signup", {
      email: "cara.password@example.com",
      username: "CaraPassword",
      password: "Sup3r-Secret!",
    });
    assert.equal(cara.status, 200);
    identities.set("raw-token-cara", {
      subject: "sub-ada",
      email: "cara.password@example.com",
      emailVerified: true,
    });
    const stolen = await postJson(baseUrl, "/session/google", { credential: "raw-token-cara" });
    assert.equal(stolen.status, 409);
    assert.equal(
      repository.users.find((user) => user.email === "cara.password@example.com")?.google_subject,
      null,
    );
    assert.equal(
      repository.users.find((user) => user.email === "ada.google@example.com")?.google_subject,
      "sub-ada",
    );
  } finally {
    await close();
  }
});

test("a password session has no Google subject and still opens the profile", async () => {
  const repository = createMemoryRepository();
  const identities = new Map<string, GoogleIdentity>([
    ["raw-token-ada", { subject: "sub-ada", email: "ada.password@example.com", emailVerified: true }],
  ]);
  const { baseUrl, close } = await listen(repository, identities);
  try {
    const signup = await postJson(baseUrl, "/session/signup", {
      email: "ada.password@example.com",
      username: "AdaPassword",
      password: "Sup3r-Secret!",
    });
    assert.equal(signup.status, 200);
    const signupCookie = sessionToken(signup);
    assert.ok(signupCookie);
    assert.equal(readSession(signupCookie, SECRET)?.googleSubject, null);

    const login = await postJson(baseUrl, "/session/login", {
      identifier: "adapassword",
      password: "Sup3r-Secret!",
    });
    assert.equal(login.status, 200);
    const passwordCookie = sessionToken(login);
    assert.ok(passwordCookie);
    assert.equal(readSession(passwordCookie, SECRET)?.googleSubject, null);

    const linked = await postJson(baseUrl, "/session/google", { credential: "raw-token-ada" });
    assert.equal(linked.status, 200);
    assert.equal(readSession(sessionToken(linked) ?? "", SECRET)?.googleSubject, "sub-ada");
    assert.equal(repository.users.length, 1);

    const stillPassword = await fetch(`${baseUrl}/profile`, {
      headers: { cookie: `${COOKIE_NAME}=${passwordCookie}` },
    });
    assert.equal(stillPassword.status, 200);
    const profile = (await stillPassword.json()) as { username: string };
    assert.equal(profile.username, "AdaPassword");
  } finally {
    await close();
  }
});

test("a cookie without a googleSubject field is rejected", () => {
  const issuedAt = Date.now();
  const body = Buffer.from(JSON.stringify({ userId: "user-1", issuedAt })).toString("base64url");
  const signature = createHmac("sha256", SECRET).update(body).digest("base64url");
  assert.equal(readSession(`${body}.${signature}`, SECRET), null);
});
