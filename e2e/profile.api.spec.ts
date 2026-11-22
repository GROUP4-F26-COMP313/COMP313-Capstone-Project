import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "./playwrightCase";
import { openServer, signedUp, withSession } from "./helpers/http";
import { createApp } from "../apps/server/src/app";
import { createMemoryRepository, type MemoryRepository } from "../apps/server/src/repositories/memory";

const SECRET = "test-session-secret";

function listen(repository: MemoryRepository) {
  return openServer(createServer(createApp({
    repository,
    sessionSecret: SECRET,
    verifyIdToken: async () => {
      throw new Error("unused");
    },
  })));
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
      const { token } = await signedUp(baseUrl, variant.email, variant.username);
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
    const { token } = await signedUp(baseUrl, "profile.nonative@example.com", "ProfileNoNative");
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
    const { token } = await signedUp(baseUrl, "profile.noproficient@example.com", "ProfileNoSkill");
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
