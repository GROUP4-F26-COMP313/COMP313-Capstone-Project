import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createApp } from "../src/app";
import { createMemoryRepository, type MemoryRepository } from "../src/repositories/memory";
import { COOKIE_NAME, cookieValue } from "../src/utils/sessionCookie";

const SECRET = "test-session-secret";
const HIDDEN_INTRODUCTION = "Do not show this introduction";

function listen(repository: MemoryRepository) {
  const app = createApp({
    repository,
    sessionSecret: SECRET,
    verifyIdToken: async () => {
      throw new Error("unused");
    },
  });
  const server = createServer(app);
  return new Promise<{ baseUrl: string; close: () => Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${address.port}`,
        close: () =>
          new Promise((done, reject) => {
            server.close((error) => (error ? reject(error) : done()));
          }),
      });
    });
  });
}

function sessionToken(response: Response): string | null {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const lines =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : [response.headers.get("set-cookie") ?? ""];
  for (const line of lines) {
    const value = cookieValue(line, COOKIE_NAME);
    if (value) {
      return value;
    }
  }
  return null;
}

async function postJson(baseUrl: string, path: string, body: unknown) {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function signedUp(baseUrl: string, email: string, username: string) {
  const response = await postJson(baseUrl, "/session/signup", {
    email,
    username,
    password: "Sup3r-Secret!",
  });
  assert.equal(response.status, 200);
  const token = sessionToken(response);
  assert.ok(token);
  const body = (await response.json()) as { user: { id: string } };
  return { token, userId: body.user.id };
}

function withSession(token: string, method: string, body?: unknown) {
  return {
    method,
    headers: {
      "Content-Type": "application/json",
      Cookie: `${COOKIE_NAME}=${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

async function savePartnerProfile(baseUrl: string, token: string) {
  const saved = await fetch(
    `${baseUrl}/profile`,
    withSession(token, "PUT", {
      native_language: "en",
      introduction: HIDDEN_INTRODUCTION,
      proficient: [{ language: "es", claimed_cefr: "B2" }],
      targets: ["fr"],
    }),
  );
  assert.equal(saved.status, 200);
}

function assertErrorOnly(body: Record<string, unknown>, errorCode: string) {
  assert.deepEqual(Object.keys(body).sort(), ["error_code", "message", "request_id"]);
  assert.equal(body.error_code, errorCode);
  assert.equal(typeof body.message, "string");
  assert.equal(typeof body.request_id, "string");
  const raw = JSON.stringify(body);
  assert.equal(raw.includes(HIDDEN_INTRODUCTION), false);
  assert.equal(raw.includes("partner.hidden@example.com"), false);
  assert.equal(raw.includes("weight"), false);
  assert.equal(raw.includes("display_name"), false);
  assert.equal(raw.includes("native_language"), false);
  assert.equal(raw.includes("proficient"), false);
  assert.equal(raw.includes("claimed_cefr"), false);
}

test("an unmatched signed-in user gets 403 and no partner profile", async () => {
  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const caller = await signedUp(baseUrl, "caller.unmatched@example.com", "CallerUnmatched");
    const partner = await signedUp(baseUrl, "partner.hidden@example.com", "HiddenPartner");
    await savePartnerProfile(baseUrl, partner.token);
    const response = await fetch(
      `${baseUrl}/partners/HiddenPartner/profile`,
      withSession(caller.token, "GET"),
    );
    assert.equal(response.status, 403);
    const body = (await response.json()) as Record<string, unknown>;
    assertErrorOnly(body, "NOT_A_MATCH");
    assert.equal(body.message, "Only a matched partner can view this card.");
  } finally {
    await close();
  }
});

test("a matched signed-in user gets only the public partner fields", async () => {
  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const caller = await signedUp(baseUrl, "caller.matched@example.com", "CallerMatched");
    const partner = await signedUp(baseUrl, "partner.hidden@example.com", "HiddenPartner");
    await savePartnerProfile(baseUrl, partner.token);
    assert.equal(repository.setProficientVerified(partner.userId, "es", true), true);
    repository.recordActiveMatch(caller.userId, partner.userId);
    const response = await fetch(
      `${baseUrl}/partners/hiddenpartner/profile`,
      withSession(caller.token, "GET"),
    );
    assert.equal(response.status, 200);
    const raw = await response.text();
    const body = JSON.parse(raw) as {
      display_name: string;
      native_language: string;
      proficient: Array<{ language: string; claimed_cefr: string; verified: boolean }>;
      targets: string[];
    };
    assert.deepEqual(Object.keys(body).sort(), [
      "display_name",
      "native_language",
      "proficient",
      "targets",
    ]);
    assert.equal(body.display_name, "HiddenPartner");
    assert.equal(body.native_language, "en");
    assert.equal(body.proficient.length, 1);
    assert.deepEqual(Object.keys(body.proficient[0]).sort(), [
      "claimed_cefr",
      "language",
      "verified",
    ]);
    assert.equal(body.proficient[0].language, "es");
    assert.equal(body.proficient[0].claimed_cefr, "B2");
    assert.equal(body.proficient[0].verified, true);
    assert.deepEqual(body.targets, ["fr"]);
    const partnerUser = repository.users.find((user) => user.id === partner.userId);
    assert.ok(partnerUser?.password_hash);
    assert.equal(raw.includes(partnerUser.password_hash), false);
    assert.equal(raw.includes("partner.hidden@example.com"), false);
    assert.equal(raw.includes(HIDDEN_INTRODUCTION), false);
    assert.equal(raw.includes("weight"), false);
    assert.equal(raw.includes("verified_cefr"), false);
    assert.equal(raw.includes("google_subject"), false);
    assert.equal(raw.includes("username"), false);
  } finally {
    await close();
  }
});

test("an unknown username gets 404", async () => {
  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const caller = await signedUp(baseUrl, "caller.unknown@example.com", "CallerUnknown");
    const response = await fetch(
      `${baseUrl}/partners/nosuchuser/profile`,
      withSession(caller.token, "GET"),
    );
    assert.equal(response.status, 404);
    const body = (await response.json()) as Record<string, unknown>;
    assertErrorOnly(body, "USER_NOT_FOUND");
    assert.equal(body.message, "User not found.");
  } finally {
    await close();
  }
});

test("a missing session gets 401", async () => {
  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const partner = await signedUp(baseUrl, "partner.hidden@example.com", "HiddenPartner");
    await savePartnerProfile(baseUrl, partner.token);
    const response = await fetch(`${baseUrl}/partners/HiddenPartner/profile`);
    assert.equal(response.status, 401);
    const body = (await response.json()) as Record<string, unknown>;
    assertErrorOnly(body, "UNAUTHENTICATED");
    assert.equal(body.message, "Sign in required.");
  } finally {
    await close();
  }
});
