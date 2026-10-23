import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createApp } from "../src/app";
import { createMemoryRepository, type MemoryRepository } from "../src/repositories/memory";
import { COOKIE_NAME, cookieValue, readSession } from "../src/utils/sessionCookie";
import type { GoogleIdentity } from "../src/types";

const SECRET = "test-session-secret";

function listen(repository: MemoryRepository, identities: Map<string, GoogleIdentity>) {
  const app = createApp({
    repository,
    sessionSecret: SECRET,
    verifyIdToken: async (credential) => {
      const identity = identities.get(credential);
      if (!identity) {
        throw new Error("Rejected Google token");
      }
      return identity;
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

function setCookieLines(response: Response): string[] {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }
  const single = response.headers.get("set-cookie");
  return single ? [single] : [];
}

function sessionToken(response: Response): string | null {
  for (const line of setCookieLines(response)) {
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

test("an admin Google sign-in is refused and leaves google_subject unchanged", async () => {
  const repository = createMemoryRepository();
  const unlinked = repository.seedUser({
    email: "admin.unlinked@example.com",
    role: "admin",
    username: "AdminUnlinked",
    googleSubject: null,
  });
  const linked = repository.seedUser({
    email: "admin.linked@example.com",
    role: "admin",
    username: "AdminLinked",
    googleSubject: "sub-admin-kept",
  });
  const identities = new Map<string, GoogleIdentity>([
    [
      "raw-token-unlinked",
      { subject: "sub-admin-new", email: "admin.unlinked@example.com", emailVerified: true },
    ],
    [
      "raw-token-linked",
      { subject: "sub-admin-other", email: "admin.linked@example.com", emailVerified: true },
    ],
  ]);
  const { baseUrl, close } = await listen(repository, identities);
  try {
    const unlinkedAttempt = await postJson(baseUrl, "/session/google", {
      credential: "raw-token-unlinked",
    });
    assert.equal(unlinkedAttempt.status, 403);
    const unlinkedBody = (await unlinkedAttempt.json()) as {
      error_code: string;
      message: string;
      request_id: string;
    };
    assert.deepEqual(Object.keys(unlinkedBody).sort(), ["error_code", "message", "request_id"]);
    assert.equal(unlinkedBody.error_code, "ADMIN_GOOGLE_FORBIDDEN");
    assert.equal(unlinkedBody.message, "Admin accounts cannot sign in with Google.");
    assert.equal(typeof unlinkedBody.request_id, "string");
    assert.ok(unlinkedBody.request_id.length > 0);
    assert.equal(JSON.stringify(unlinkedBody).includes("raw-token-unlinked"), false);
    assert.equal(sessionToken(unlinkedAttempt), null);
    assert.equal(unlinked.google_subject, null);
    assert.equal(
      repository.users.find((user) => user.id === unlinked.id)?.google_subject,
      null,
    );

    const linkedAttempt = await postJson(baseUrl, "/session/google", {
      credential: "raw-token-linked",
    });
    assert.equal(linkedAttempt.status, 403);
    const linkedBody = (await linkedAttempt.json()) as { error_code: string };
    assert.equal(linkedBody.error_code, "ADMIN_GOOGLE_FORBIDDEN");
    assert.equal(sessionToken(linkedAttempt), null);
    assert.equal(linked.google_subject, "sub-admin-kept");
    assert.equal(repository.users.length, 2);
    assert.equal(
      repository.users.some((user) => user.google_subject === "sub-admin-new"),
      false,
    );
    assert.equal(
      repository.users.some((user) => user.google_subject === "sub-admin-other"),
      false,
    );
  } finally {
    await close();
  }
});

test("a learner Google sign-in still opens a session", async () => {
  const repository = createMemoryRepository();
  const learner = repository.seedUser({
    email: "learner.user@example.com",
    role: "learner",
    username: "LearnerUser",
    googleSubject: null,
  });
  const identities = new Map<string, GoogleIdentity>([
    [
      "raw-token-learner",
      { subject: "sub-learner", email: "learner.user@example.com", emailVerified: true },
    ],
    [
      "raw-token-new",
      { subject: "sub-new", email: "new.learner@example.com", emailVerified: true },
    ],
  ]);
  const { baseUrl, close } = await listen(repository, identities);
  try {
    const existing = await postJson(baseUrl, "/session/google", { credential: "raw-token-learner" });
    assert.equal(existing.status, 200);
    const existingCookie = sessionToken(existing);
    assert.ok(existingCookie);
    assert.equal(readSession(existingCookie, SECRET)?.googleSubject, "sub-learner");
    assert.equal(learner.google_subject, "sub-learner");
    assert.equal(learner.role, "learner");

    const created = await postJson(baseUrl, "/session/google", { credential: "raw-token-new" });
    assert.equal(created.status, 200);
    const createdCookie = sessionToken(created);
    assert.ok(createdCookie);
    assert.equal(readSession(createdCookie, SECRET)?.googleSubject, "sub-new");
    const createdUser = repository.users.find((user) => user.email === "new.learner@example.com");
    assert.equal(createdUser?.role, "learner");
    assert.equal(createdUser?.google_subject, "sub-new");
  } finally {
    await close();
  }
});

test("sign-up ignores a role and creates a learner", async () => {
  const repository = createMemoryRepository();
  const identities = new Map<string, GoogleIdentity>();
  const { baseUrl, close } = await listen(repository, identities);
  try {
    const signup = await postJson(baseUrl, "/session/signup", {
      email: "nia.learner@example.com",
      username: "NiaLearner",
      password: "Sup3r-Secret!",
      role: "admin",
    });
    assert.equal(signup.status, 200);
    assert.ok(sessionToken(signup));
    assert.equal(repository.users.length, 1);
    assert.equal(repository.users[0]?.role, "learner");
    assert.equal(repository.users[0]?.email, "nia.learner@example.com");
    const body = await signup.text();
    assert.equal(body.includes('"role"'), false);
  } finally {
    await close();
  }
});
