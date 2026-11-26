import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { ApplicationError } from "../src/errors";
import { createMemoryCallSessionRepository } from "../src/repositories/callSession.repository";
import { createMemoryFriendshipRepository } from "../src/repositories/friendship.repository";
import { createFriendshipService } from "../src/services/friendship.service";

async function fixture() {
  const a = randomUUID(), b = randomUUID(), c = randomUUID();
  const calls = createMemoryCallSessionRepository();
  const friendships = createMemoryFriendshipRepository();
  const blocked = new Set<string>();
  const service = createFriendshipService(friendships, calls, async (x, y) =>
    blocked.has(`${x}:${y}`) || blocked.has(`${y}:${x}`),
  );
  const session = await calls.create({ kind: "queue", startedAt: new Date().toISOString(),
    participants: [{ userId: a, queuedAt: null }, { userId: b, queuedAt: null }],
  });
  return { a, b, c, calls, friendships, blocked, service, session };
}

function code(expected: string) {
  return (error: unknown) => error instanceof ApplicationError && error.code === expected;
}

test("active connected call permits a pending request, not an accepted friendship", async () => {
  const { a, b, calls, friendships, service, session } = await fixture();
  await calls.markConnected(session.id, "direct");
  const row = await service.sendRequest(a, { user_id: b.toUpperCase() });
  assert.equal(row.status, "pending");
  assert.equal(row.requester_id, a);
  assert.equal(row.addressee_id, b);
  assert.equal(row.accepted_at, null);
  assert.deepEqual(await friendships.findBetween(b, a), row);
  assert.equal(await service.areFriends(a, b), false);
});

test("ended connected calls also qualify", async () => {
  const { a, b, calls, service, session } = await fixture();
  await calls.markConnected(session.id, "direct");
  await calls.finish(session.id, new Date().toISOString(), false);
  assert.equal((await service.sendRequest(a, { user_id: b })).status, "pending");
});

test("no shared call and unconnected ended calls are rejected", async () => {
  const { a, b, c, calls, friendships, service, session } = await fixture();
  await calls.finish(session.id, new Date().toISOString(), false);
  await assert.rejects(service.sendRequest(a, { user_id: b }), code("NOT_A_MATCH"));
  await assert.rejects(service.sendRequest(a, { user_id: c }), code("NOT_A_MATCH"));
  assert.equal(await friendships.findBetween(a, b), null);
});

test("blocks in either direction return unavailable and do not save a request", async () => {
  const { a, b, calls, friendships, blocked, service, session } = await fixture();
  await calls.markConnected(session.id, "direct");
  blocked.add(`${b}:${a}`);
  for (const [from, to] of [[a, b], [b, a]]) {
    await assert.rejects(service.sendRequest(from, { user_id: to }), (error: unknown) =>
      code("UNAVAILABLE")(error) && (error as Error).message === "This user is unavailable.");
  }
  assert.equal(await friendships.findBetween(a, b), null);
});

test("self requests and invalid body are rejected", async () => {
  const { a, service } = await fixture();
  await assert.rejects(service.sendRequest(a, { user_id: a.toUpperCase() }), code("VALIDATION_ERROR"));
  await assert.rejects(service.sendRequest(a, { user_id: "bad" }), code("VALIDATION_ERROR"));
  await assert.rejects(service.sendRequest(a, null), code("VALIDATION_ERROR"));
});

test("duplicate and reversed requests conflict, including concurrent requests", async () => {
  const { a, b, calls, service, session } = await fixture();
  await calls.markConnected(session.id, "direct");
  const results = await Promise.allSettled([
    service.sendRequest(a, { user_id: b }), service.sendRequest(b, { user_id: a }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const rejected = results.find((r) => r.status === "rejected");
  assert.ok(rejected && code("CONFLICT")(rejected.reason));
  await assert.rejects(service.sendRequest(a, { user_id: b }), code("CONFLICT"));
});
