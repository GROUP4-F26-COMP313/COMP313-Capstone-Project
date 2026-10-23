import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createApp } from "../src/app";
import { createMemoryRepository, type MemoryRepository } from "../src/repositories/memory";
import { COOKIE_NAME, cookieValue } from "../src/utils/sessionCookie";

const SECRET = "test-session-secret";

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
  return token;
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

async function readProfile(baseUrl: string, token: string) {
  const response = await fetch(`${baseUrl}/profile`, withSession(token, "GET"));
  assert.equal(response.status, 200);
  return (await response.json()) as {
    native_language: string | null;
    proficient: Array<{ language: string; claimed_cefr: string; verified: boolean }>;
    targets: string[];
  };
}

const passes = [
  {
    title: "saves English native, Spanish proficient, and French target",
    email: "profile.en@example.com",
    username: "ProfileEn",
    body: {
      native_language: "en",
      introduction: "",
      proficient: [{ language: "es", claimed_cefr: "B2" }],
      targets: ["fr"],
    },
  },
  {
    title: "saves Spanish native, French proficient, and English target",
    email: "profile.es@example.com",
    username: "ProfileEs",
    body: {
      native_language: "es",
      introduction: "Hola",
      proficient: [{ language: "fr", claimed_cefr: "C1" }],
      targets: ["en"],
    },
  },
] as const;

for (const variant of passes) {
  test(variant.title, async () => {
    const repository = createMemoryRepository();
    const { baseUrl, close } = await listen(repository);
    try {
      const token = await signedUp(baseUrl, variant.email, variant.username);
      const saved = await fetch(
        `${baseUrl}/profile`,
        withSession(token, "PUT", variant.body),
      );
      assert.equal(saved.status, 200);
      const stored = await readProfile(baseUrl, token);
      assert.equal(stored.native_language, variant.body.native_language);
      assert.deepEqual(
        stored.proficient.map((row) => ({
          language: row.language,
          claimed_cefr: row.claimed_cefr,
          verified: row.verified,
        })),
        variant.body.proficient.map((row) => ({ ...row, verified: false })),
      );
      assert.deepEqual(stored.targets, [...variant.body.targets]);
    } finally {
      await close();
    }
  });
}

test("missing native language is rejected and the profile stays empty", async () => {
  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const token = await signedUp(baseUrl, "profile.nonative@example.com", "ProfileNoNative");
    const rejected = await fetch(
      `${baseUrl}/profile`,
      withSession(token, "PUT", {
        native_language: "",
        introduction: "",
        proficient: [{ language: "es", claimed_cefr: "B1" }],
        targets: ["fr"],
      }),
    );
    assert.equal(rejected.status, 422);
    const body = (await rejected.json()) as { error_code: string; message: string };
    assert.equal(body.error_code, "VALIDATION_ERROR");
    assert.equal(body.message, "Native language is required.");
    const stored = await readProfile(baseUrl, token);
    assert.equal(stored.native_language, null);
    assert.deepEqual(stored.proficient, []);
    assert.deepEqual(stored.targets, []);
  } finally {
    await close();
  }
});

test("missing proficient language is rejected and the profile stays empty", async () => {
  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const token = await signedUp(baseUrl, "profile.noproficient@example.com", "ProfileNoSkill");
    const rejected = await fetch(
      `${baseUrl}/profile`,
      withSession(token, "PUT", {
        native_language: "en",
        introduction: "",
        proficient: [],
        targets: ["es"],
      }),
    );
    assert.equal(rejected.status, 422);
    const body = (await rejected.json()) as { error_code: string; message: string };
    assert.equal(body.error_code, "VALIDATION_ERROR");
    assert.equal(body.message, "Choose at least one proficient language.");
    const stored = await readProfile(baseUrl, token);
    assert.equal(stored.native_language, null);
    assert.deepEqual(stored.proficient, []);
    assert.deepEqual(stored.targets, []);
  } finally {
    await close();
  }
});
