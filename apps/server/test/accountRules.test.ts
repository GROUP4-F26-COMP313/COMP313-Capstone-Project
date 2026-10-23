import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import {
  loginIdentifierError as clientLoginIdentifierError,
  passwordError as clientPasswordError,
} from "../../client/lib/accountRules";
import { createApp } from "../src/app";
import { createMemoryRepository, type MemoryRepository } from "../src/repositories/memory";
import { COOKIE_NAME, cookieValue } from "../src/utils/sessionCookie";
import { PASSWORD_MESSAGE } from "../src/utils/validateAccount";

const SECRET = "test-session-secret";
const LOGIN_MESSAGE = "Enter a valid email or username.";

const weakPasswords = [
  { password: "Aa1!aaaa", message: "Password must be at least 12 characters." },
  { password: "Superr-Secret!", message: "Password must include a digit." },
  {
    password: "Sup3rSecretAA",
    message: "Password must include a character that is not a letter or digit.",
  },
] as const;

const rejectedIdentifiers = ["' OR '1'='1", "admin'--", "ada@example.com' OR '1'='1"] as const;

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

function watchLookups(repository: MemoryRepository) {
  let lookups = 0;
  const findUserByEmail = repository.findUserByEmail.bind(repository);
  const findUserByUsername = repository.findUserByUsername.bind(repository);
  repository.findUserByEmail = async (email) => {
    lookups += 1;
    return findUserByEmail(email);
  };
  repository.findUserByUsername = async (username) => {
    lookups += 1;
    return findUserByUsername(username);
  };
  return () => lookups;
}

for (const [index, variant] of weakPasswords.entries()) {
  test(`signup rejects a weak password: ${variant.password}`, async () => {
    assert.equal(clientPasswordError(variant.password), variant.message);
    const repository = createMemoryRepository();
    const { baseUrl, close } = await listen(repository);
    try {
      const signup = await postJson(baseUrl, "/session/signup", {
        email: `weak.${index}@example.com`,
        username: `WeakRule${index}`,
        password: variant.password,
      });
      assert.equal(signup.status, 422);
      const body = (await signup.json()) as { error_code: string; message: string; request_id: string };
      assert.equal(body.error_code, "VALIDATION_ERROR");
      assert.equal(body.message, PASSWORD_MESSAGE);
      assert.equal(typeof body.request_id, "string");
      assert.ok(body.request_id.length > 0);
      assert.equal(sessionToken(signup), null);
      assert.equal(repository.users.length, 0);
    } finally {
      await close();
    }
  });
}

for (const identifier of rejectedIdentifiers) {
  test(`login rejects ${identifier} before lookup`, async () => {
    assert.equal(clientLoginIdentifierError(identifier), LOGIN_MESSAGE);
    const repository = createMemoryRepository();
    const lookups = watchLookups(repository);
    const { baseUrl, close } = await listen(repository);
    try {
      const login = await postJson(baseUrl, "/session/login", {
        identifier,
        password: "Sup3r-Secret!",
      });
      assert.equal(login.status, 422);
      const body = (await login.json()) as {
        error_code: string;
        message: string;
        request_id: string;
      };
      assert.equal(body.error_code, "VALIDATION_ERROR");
      assert.equal(body.message, LOGIN_MESSAGE);
      assert.equal(typeof body.request_id, "string");
      assert.ok(body.request_id.length > 0);
      assert.equal(sessionToken(login), null);
      assert.equal(lookups(), 0);
      assert.equal(repository.users.length, 0);
    } finally {
      await close();
    }
  });
}

test("a valid email and a password containing a quote are not a validation error", async () => {
  assert.equal(clientLoginIdentifierError("ada.email@example.com"), null);
  assert.equal(clientLoginIdentifierError("AdaByName"), null);
  assert.equal(clientLoginIdentifierError("user+tag@example.com"), null);
  assert.equal(clientLoginIdentifierError("user-name@example.com"), null);
  assert.equal(clientLoginIdentifierError("Ada_Name"), null);
  assert.equal(clientPasswordError("Sup3r-Secret'"), null);
  assert.equal(clientPasswordError("Sup3r-Secret!"), null);

  const repository = createMemoryRepository();
  const { baseUrl, close } = await listen(repository);
  try {
    const login = await postJson(baseUrl, "/session/login", {
      identifier: "ada.email@example.com",
      password: "'; DROP TABLE users; --",
    });
    assert.equal(login.status, 401);
    const body = (await login.json()) as { error_code: string; message: string };
    assert.equal(body.error_code, "INVALID_CREDENTIALS");
    assert.equal(body.message, "Email, username, or password is incorrect.");
    assert.notEqual(body.error_code, "VALIDATION_ERROR");
    assert.equal(sessionToken(login), null);

    const seeded = await postJson(baseUrl, "/session/signup", {
      email: "ada.shape@example.com",
      username: "AdaShape",
      password: "Sup3r-Secret!",
    });
    assert.equal(seeded.status, 200);
    const quoted = await postJson(baseUrl, "/session/login", {
      identifier: "AdaShape",
      password: "Sup3r-Secret'",
    });
    assert.equal(quoted.status, 401);
    const quotedBody = (await quoted.json()) as { error_code: string; message: string };
    assert.equal(quotedBody.error_code, "INVALID_CREDENTIALS");
    assert.equal(quotedBody.message, "Email, username, or password is incorrect.");
    assert.equal(sessionToken(quoted), null);
  } finally {
    await close();
  }
});
