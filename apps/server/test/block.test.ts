import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { createApp } from "../src/app";
import { createMemoryBlockRepository } from "../src/repositories/block.repository";
import { createMemoryCallSessionRepository } from "../src/repositories/callSession.repository";
import { createMemoryRepository } from "../src/repositories/memory";
import { createMemoryReportRepository } from "../src/repositories/report.repository";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

const SECRET = "block-test-secret";

async function fixture(t: TestContext) {
  const accounts = createMemoryRepository();
  const callSessions = createMemoryCallSessionRepository();
  const blocks = createMemoryBlockRepository();
  const reports = createMemoryReportRepository();
  const app = createApp({
    repository: accounts,
    callSessions,
    blocks,
    reports,
    sessionSecret: SECRET,
    verifyIdToken: async () => {
      throw new Error("Google sign-in is not used in block tests.");
    },
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));

  async function user(name: string) {
    const row = accounts.seedUser({
      email: `${name.toLowerCase()}@example.com`,
      username: name,
      role: "learner",
    });
    return { id: row.id, cookie: signSession(row.id, null, SECRET) };
  }

  async function connectedCall(a: string, b: string, connected = true) {
    const session = await callSessions.create({
      kind: "queue",
      participants: [
        { userId: a, queuedAt: null },
        { userId: b, queuedAt: null },
      ],
    });
    if (connected) await callSessions.markConnected(session.id, "direct");
    return session;
  }

  function block(cookie: string | undefined, userId: string) {
    return fetch(`${baseUrl}/blocks`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {}),
      },
      body: JSON.stringify({ user_id: userId }),
    });
  }

  return { user, connectedCall, block, blocks, reports };
}

test("a block is stored apart from a report, and a second block in the same direction does not add a row", async (t) => {
  const { user, connectedCall, block, blocks, reports } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  await connectedCall(ada.id, ben.id);

  const unsigned = await block(undefined, ben.id);
  assert.equal(unsigned.status, 401);

  const first = await block(ada.cookie, ben.id);
  assert.equal(first.status, 201);
  assert.deepEqual(await first.json(), { user_id: ben.id });

  const again = await block(ada.cookie, ben.id);
  assert.equal(again.status, 201);
  assert.equal((await blocks.listPairs()).length, 1);
  assert.equal((await reports.list()).length, 0);

  const reverse = await block(ben.cookie, ada.id);
  assert.equal(reverse.status, 201);
  assert.equal((await blocks.listPairs()).length, 2);
  assert.equal((await reports.list()).length, 0);
});

test("a block during a connected call is allowed, and a call that never connected is refused without naming a block", async (t) => {
  const { user, connectedCall, block, blocks } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const cora = await user("Cora");
  await connectedCall(ada.id, ben.id);
  await connectedCall(ada.id, cora.id, false);

  const during = await block(ada.cookie, ben.id);
  assert.equal(during.status, 201);

  const refused = await block(ada.cookie, cora.id);
  assert.equal(refused.status, 403);
  const body = await refused.json() as { error_code: string; message: string };
  assert.equal(body.error_code, "UNAVAILABLE");
  assert.doesNotMatch(body.message, /block/i);

  const self = await block(ada.cookie, ada.id);
  assert.equal(self.status, 422);
  const missing = await block(ada.cookie, "not-a-user");
  assert.equal(missing.status, 422);
  assert.equal((await blocks.listPairs()).length, 1);
});
