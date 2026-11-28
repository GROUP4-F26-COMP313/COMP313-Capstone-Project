import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { ApplicationError } from "../src/errors";
import { createMemoryCallSessionRepository } from "../src/repositories/callSession.repository";
import { createMemoryFriendshipRepository } from "../src/repositories/friendship.repository";
import { createFriendshipService } from "../src/services/friendship.service";

async function fixture() {
  const a = randomUUID();
  const b = randomUUID();
  const c = randomUUID();

  const calls = createMemoryCallSessionRepository();
  const friendships = createMemoryFriendshipRepository();
  const blocked = new Set<string>();

  const service = createFriendshipService(
    friendships,
    calls,
    async (x, y) =>
      blocked.has(`${x}:${y}`) ||
      blocked.has(`${y}:${x}`),
  );

  const session = await calls.create({
    kind: "queue",
    startedAt: new Date().toISOString(),
    participants: [
      { userId: a, queuedAt: null },
      { userId: b, queuedAt: null },
    ],
  });

  return {
    a,
    b,
    c,
    calls,
    friendships,
    blocked,
    service,
    session,
  };
}

function code(expected: string) {
  return (error: unknown) =>
    error instanceof ApplicationError &&
    error.code === expected;
}

async function pendingFixture() {
  const f = await fixture();

  await f.calls.markConnected(f.session.id, "direct");

  const request = await f.service.sendRequest(
    f.a,
    { user_id: f.b },
  );

  return { ...f, request };
}

async function acceptedFixture() {
  const f = await pendingFixture();

  const accepted = await f.service.acceptRequest(
    f.b,
    f.request.id,
  );

  return { ...f, accepted };
}

// --------------------------------------------------
// Send friend requests — original tests
// --------------------------------------------------

test("active connected call permits a pending request, not an accepted friendship", async () => {
  const {
    a, b, calls, friendships, service, session,
  } = await fixture();

  await calls.markConnected(session.id, "direct");

  const row = await service.sendRequest(
    a,
    { user_id: b.toUpperCase() },
  );

  assert.equal(row.status, "pending");
  assert.equal(row.requester_id, a);
  assert.equal(row.addressee_id, b);
  assert.equal(row.accepted_at, null);

  assert.deepEqual(
    await friendships.findBetween(b, a),
    row,
  );

  assert.equal(
    await service.areFriends(a, b),
    false,
  );
});

test("ended connected calls also qualify", async () => {
  const {
    a, b, calls, service, session,
  } = await fixture();

  await calls.markConnected(session.id, "direct");

  await calls.finish(
    session.id,
    new Date().toISOString(),
    false,
  );

  assert.equal(
    (await service.sendRequest(
      a,
      { user_id: b },
    )).status,
    "pending",
  );
});

test("no shared call and unconnected ended calls are rejected", async () => {
  const {
    a, b, c, calls, friendships, service, session,
  } = await fixture();

  await calls.finish(
    session.id,
    new Date().toISOString(),
    false,
  );

  await assert.rejects(
    service.sendRequest(a, { user_id: b }),
    code("NOT_A_MATCH"),
  );

  await assert.rejects(
    service.sendRequest(a, { user_id: c }),
    code("NOT_A_MATCH"),
  );

  assert.equal(
    await friendships.findBetween(a, b),
    null,
  );
});

test("blocks in either direction return unavailable and do not save a request", async () => {
  const {
    a, b, calls, friendships, blocked, service, session,
  } = await fixture();

  await calls.markConnected(session.id, "direct");

  blocked.add(`${b}:${a}`);

  for (const [from, to] of [[a, b], [b, a]]) {
    await assert.rejects(
      service.sendRequest(from, { user_id: to }),
      (error: unknown) =>
        code("UNAVAILABLE")(error) &&
        (error as Error).message ===
          "This user is unavailable.",
    );
  }

  assert.equal(
    await friendships.findBetween(a, b),
    null,
  );
});

test("self requests and invalid body are rejected", async () => {
  const { a, service } = await fixture();

  await assert.rejects(
    service.sendRequest(
      a,
      { user_id: a.toUpperCase() },
    ),
    code("VALIDATION_ERROR"),
  );

  await assert.rejects(
    service.sendRequest(a, { user_id: "bad" }),
    code("VALIDATION_ERROR"),
  );

  await assert.rejects(
    service.sendRequest(a, null),
    code("VALIDATION_ERROR"),
  );
});

test("duplicate and reversed requests conflict, including concurrent requests", async () => {
  const {
    a, b, calls, service, session,
  } = await fixture();

  await calls.markConnected(session.id, "direct");

  const results = await Promise.allSettled([
    service.sendRequest(a, { user_id: b }),
    service.sendRequest(b, { user_id: a }),
  ]);

  assert.equal(
    results.filter(
      (r) => r.status === "fulfilled",
    ).length,
    1,
  );

  const rejected = results.find(
    (r) => r.status === "rejected",
  );

  assert.ok(
    rejected && code("CONFLICT")(rejected.reason),
  );

  await assert.rejects(
    service.sendRequest(a, { user_id: b }),
    code("CONFLICT"),
  );
});

// --------------------------------------------------
// Incoming friend requests
// --------------------------------------------------

test("only the addressee sees an incoming request", async () => {
  const {
    a, b, c, service, request,
  } = await pendingFixture();

  assert.deepEqual(
    await service.listIncoming(b),
    [request],
  );

  assert.deepEqual(
    await service.listIncoming(a),
    [],
  );

  assert.deepEqual(
    await service.listIncoming(c),
    [],
  );
});

test("pending requests do not appear in friends lists", async () => {
  const {
    a, b, service,
  } = await pendingFixture();

  assert.deepEqual(await service.listFriends(a), []);
  assert.deepEqual(await service.listFriends(b), []);
});

// --------------------------------------------------
// Accept friend requests
// --------------------------------------------------

test("the addressee can accept a request and both users become friends", async () => {
  const {
    a, b, service, request,
  } = await pendingFixture();

  const accepted = await service.acceptRequest(
    b,
    request.id,
  );

  assert.equal(accepted.id, request.id);
  assert.equal(accepted.status, "accepted");
  assert.ok(accepted.accepted_at);

  assert.equal(await service.areFriends(a, b), true);
  assert.equal(await service.areFriends(b, a), true);

  assert.deepEqual(
    await service.listIncoming(b),
    [],
  );

  assert.deepEqual(
    await service.listFriends(a),
    [accepted],
  );

  assert.deepEqual(
    await service.listFriends(b),
    [accepted],
  );
});

test("the requester and unrelated users cannot accept a request", async () => {
  const {
    a, b, c, service, request, friendships,
  } = await pendingFixture();

  await assert.rejects(
    service.acceptRequest(a, request.id),
    code("NOT_FOUND"),
  );

  await assert.rejects(
    service.acceptRequest(c, request.id),
    code("NOT_FOUND"),
  );

  const saved = await friendships.findBetween(a, b);

  assert.equal(saved?.status, "pending");
  assert.equal(await service.areFriends(a, b), false);
});

test("an accepted request cannot be accepted twice", async () => {
  const {
    b, request, service,
  } = await acceptedFixture();

  await assert.rejects(
    service.acceptRequest(b, request.id),
    code("NOT_FOUND"),
  );
});

test("a block added after sending prevents acceptance", async () => {
  const {
    a, b, blocked, request, service, friendships,
  } = await pendingFixture();

  blocked.add(`${a}:${b}`);

  await assert.rejects(
    service.acceptRequest(b, request.id),
    code("UNAVAILABLE"),
  );

  const saved = await friendships.findBetween(a, b);

  assert.equal(saved?.status, "pending");

  assert.deepEqual(
    await service.listIncoming(b),
    [],
  );
});

// --------------------------------------------------
// Decline friend requests
// --------------------------------------------------

test("the addressee can decline and remove a pending request", async () => {
  const {
    a, b, service, request, friendships,
  } = await pendingFixture();

  await service.declineRequest(b, request.id);

  assert.equal(
    await friendships.findBetween(a, b),
    null,
  );

  assert.deepEqual(
    await service.listIncoming(b),
    [],
  );

  assert.equal(await service.areFriends(a, b), false);
});

test("the requester and unrelated users cannot decline a request", async () => {
  const {
    a, b, c, service, request, friendships,
  } = await pendingFixture();

  await assert.rejects(
    service.declineRequest(a, request.id),
    code("NOT_FOUND"),
  );

  await assert.rejects(
    service.declineRequest(c, request.id),
    code("NOT_FOUND"),
  );

  assert.equal(
    (await friendships.findBetween(a, b))?.status,
    "pending",
  );
});

test("declining an accepted friendship is rejected", async () => {
  const {
    a, b, service, request,
  } = await acceptedFixture();

  await assert.rejects(
    service.declineRequest(b, request.id),
    code("NOT_FOUND"),
  );

  assert.equal(await service.areFriends(a, b), true);
});

// --------------------------------------------------
// Unfriend
// --------------------------------------------------

test("either participant can remove an accepted friendship", async () => {
  for (const reverse of [false, true]) {
    const {
      a, b, service, friendships,
    } = await acceptedFixture();

    const [from, to] = reverse ? [b, a] : [a, b];

    await service.unfriend(from, to);

    assert.equal(await service.areFriends(a, b), false);
    assert.equal(await service.areFriends(b, a), false);

    assert.equal(
      await friendships.findBetween(a, b),
      null,
    );

    assert.deepEqual(await service.listFriends(a), []);
    assert.deepEqual(await service.listFriends(b), []);
  }
});

test("unfriend cannot remove a pending request or another user's friendship", async () => {
  const {
    a, b, c, service, request,
  } = await pendingFixture();

  await assert.rejects(
    service.unfriend(a, b),
    code("NOT_FOUND"),
  );

  await service.acceptRequest(b, request.id);

  await assert.rejects(
    service.unfriend(c, a),
    code("NOT_FOUND"),
  );

  assert.equal(await service.areFriends(a, b), true);
});

// --------------------------------------------------
// Privacy and concurrency
// --------------------------------------------------

test("blocked accepted friendships are hidden from both users", async () => {
  const {
    a, b, service, blocked,
  } = await acceptedFixture();

  blocked.add(`${b}:${a}`);

  assert.equal(await service.areFriends(a, b), false);
  assert.equal(await service.areFriends(b, a), false);

  assert.deepEqual(await service.listFriends(a), []);
  assert.deepEqual(await service.listFriends(b), []);
});

test("concurrent accept and decline cannot both succeed", async () => {
  const {
    a, b, request, service, friendships,
  } = await pendingFixture();

  const results = await Promise.allSettled([
    service.acceptRequest(b, request.id),
    service.declineRequest(b, request.id),
  ]);

  assert.equal(
    results.filter(
      (result) => result.status === "fulfilled",
    ).length,
    1,
  );

  const rejected = results.find(
    (result) => result.status === "rejected",
  );

  assert.ok(
    rejected && code("NOT_FOUND")(rejected.reason),
  );

  const row = await friendships.findBetween(a, b);

  assert.ok(row === null || row.status === "accepted");
});

test("invalid friendship identifiers are rejected", async () => {
  const { a, service } = await fixture();

  await assert.rejects(
    service.acceptRequest(a, "invalid"),
    code("VALIDATION_ERROR"),
  );

  await assert.rejects(
    service.declineRequest(a, "invalid"),
    code("VALIDATION_ERROR"),
  );

  await assert.rejects(
    service.unfriend(a, "invalid"),
    code("VALIDATION_ERROR"),
  );

  await assert.rejects(
    service.unfriend(a, a),
    code("VALIDATION_ERROR"),
  );
});
