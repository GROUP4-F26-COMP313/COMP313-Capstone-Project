import assert from "node:assert/strict";
import test from "./playwrightCase";
import { ApplicationError, type ApplicationErrorCode } from "../apps/server/src/errors";
import { createMemoryCallSessionRepository } from "../apps/server/src/repositories/callSession.repository";
import { createMemoryRepository } from "../apps/server/src/repositories/memory";
import {
  createCallSessionService,
  EARLY_DROPOFF_MS,
  stayedUntilEnd,
} from "../apps/server/src/services/callSession.service";

const START = new Date("2026-10-23T14:00:00.000Z");

function after(ms: number): Date {
  return new Date(START.getTime() + ms);
}

function setup(userCount = 2) {
  const accounts = createMemoryRepository();
  const users = Array.from({ length: userCount }, (_, index) =>
    accounts.seedUser({
      email: `caller${index}@example.com`,
      username: `Caller${index}`,
      role: "learner",
    }),
  );
  const service = createCallSessionService(createMemoryCallSessionRepository(), accounts);
  return { service, ids: users.map((user) => user.id) };
}

async function queueCall(userCount = 2) {
  const { service, ids } = setup(userCount);
  const session = await service.start(
    {
      kind: "queue",
      participants: [
        { userId: ids[0], queuedAt: "2026-10-23T13:59:20.000Z" },
        { userId: ids[1], queuedAt: "2026-10-23T13:59:50.000Z" },
      ],
    },
    START,
  );
  return { service, ids, session };
}

function rejectsWith(code: ApplicationErrorCode) {
  return (error: unknown) => error instanceof ApplicationError && error.code === code;
}

test("starting a queue call stores both participants and their queue times", async () => {
  const { ids, session } = await queueCall();

  assert.equal(session.kind, "queue");
  assert.equal(session.started_at, START.toISOString());
  assert.equal(session.ended_at, null);
  assert.equal(session.connected, false);
  assert.equal(session.path, null);
  assert.equal(session.early_dropoff, false);
  assert.deepEqual(session.participants, [
    { user_id: ids[0], queued_at: "2026-10-23T13:59:20.000Z", left_at: null },
    { user_id: ids[1], queued_at: "2026-10-23T13:59:50.000Z", left_at: null },
  ]);
});

test("a finished call has wait, connected, path, duration, and leave data", async () => {
  const { service, ids, session } = await queueCall();

  await service.markConnected(session.id, "direct");
  const ended = await service.end(session.id, after(12 * 60_000));

  assert.equal(ended.connected, true);
  assert.equal(ended.path, "direct");
  assert.equal(ended.ended_at, after(12 * 60_000).toISOString());
  assert.equal(ended.early_dropoff, false);
  assert.equal(stayedUntilEnd(ended, ids[0]), true);
  assert.equal(stayedUntilEnd(ended, ids[1]), true);
});

test("the record holds metadata only, with no media or transcript field", async () => {
  const { service, session } = await queueCall();
  const ended = await service.end(session.id, after(60_000));

  assert.deepEqual(Object.keys(ended).sort(), [
    "connected",
    "early_dropoff",
    "ended_at",
    "id",
    "kind",
    "participants",
    "path",
    "started_at",
  ]);
  assert.deepEqual(Object.keys(ended.participants[0]).sort(), ["left_at", "queued_at", "user_id"]);
});

test("a call that ends at 3 seconds is an early drop-off and one at 6 seconds is not", async () => {
  const short = await queueCall();
  assert.equal((await short.service.end(short.session.id, after(3_000))).early_dropoff, true);

  const longer = await queueCall();
  assert.equal((await longer.service.end(longer.session.id, after(6_000))).early_dropoff, false);
});

test("a call of exactly 5 seconds is not an early drop-off", async () => {
  const { service, session } = await queueCall();
  const ended = await service.end(session.id, after(EARLY_DROPOFF_MS));
  assert.equal(ended.early_dropoff, false);
});

test("a call that never connected is still recorded when it ends", async () => {
  const { service, session } = await queueCall();
  const ended = await service.end(session.id, after(2_000));

  assert.equal(ended.connected, false);
  assert.equal(ended.path, null);
  assert.equal(ended.early_dropoff, true);
});

test("the call is still finalized when the other socket is already gone", async () => {
  const { service, ids, session } = await queueCall();
  await service.markConnected(session.id, "direct");

  await service.participantLeft(session.id, ids[1], after(30_000));
  const ended = await service.end(session.id, after(40_000));

  assert.equal(ended.ended_at, after(40_000).toISOString());
  assert.equal(stayedUntilEnd(ended, ids[0]), true);
  assert.equal(stayedUntilEnd(ended, ids[1]), false);
  assert.equal(
    ended.participants.find((row) => row.user_id === ids[1])?.left_at,
    after(30_000).toISOString(),
  );
});

test("the first leave time is kept when a participant leaves twice", async () => {
  const { service, ids, session } = await queueCall();
  await service.participantLeft(session.id, ids[0], after(10_000));
  const again = await service.participantLeft(session.id, ids[0], after(20_000));

  assert.equal(
    again.participants.find((row) => row.user_id === ids[0])?.left_at,
    after(10_000).toISOString(),
  );
});

test("the path can change from direct to relay during the call", async () => {
  const { service, session } = await queueCall();
  await service.markConnected(session.id, "direct");
  const relayed = await service.markConnected(session.id, "relay");
  assert.equal(relayed.path, "relay");
});

test("ending a call twice keeps the first result", async () => {
  const { service, session } = await queueCall();
  const first = await service.end(session.id, after(3_000));
  const second = await service.end(session.id, after(10 * 60_000));

  assert.deepEqual(second, first);
});

test("updates after the call ended do not change it", async () => {
  const { service, ids, session } = await queueCall();
  const ended = await service.end(session.id, after(60_000));

  await service.markConnected(session.id, "relay");
  await service.participantLeft(session.id, ids[0], after(90_000));

  assert.deepEqual(await service.find(session.id), ended);
});

test("an unknown call session is not found", async () => {
  const { service, ids } = setup();
  const missing = "00000000-0000-4000-8000-000000000000";

  await assert.rejects(service.end(missing), rejectsWith("NOT_FOUND"));
  await assert.rejects(service.markConnected(missing, "direct"), rejectsWith("NOT_FOUND"));
  await assert.rejects(service.participantLeft(missing, ids[0]), rejectsWith("NOT_FOUND"));
  assert.equal(await service.find(missing), null);
});

test("someone outside the call cannot be marked as leaving it", async () => {
  const { service, session } = await queueCall();
  const outsider = setup(1).ids[0];
  await assert.rejects(service.participantLeft(session.id, outsider), rejectsWith("NOT_FOUND"));
});

test("a queue call needs exactly two different existing users", async () => {
  const { service, ids } = setup(3);

  await assert.rejects(
    service.start({ kind: "queue", participants: [{ userId: ids[0] }] }),
    rejectsWith("VALIDATION_ERROR"),
  );
  await assert.rejects(
    service.start({ kind: "queue", participants: ids.map((userId) => ({ userId })) }),
    rejectsWith("VALIDATION_ERROR"),
  );
  await assert.rejects(
    service.start({ kind: "queue", participants: [{ userId: ids[0] }, { userId: ids[0] }] }),
    rejectsWith("VALIDATION_ERROR"),
  );
  await assert.rejects(
    service.start({
      kind: "queue",
      participants: [{ userId: ids[0] }, { userId: "00000000-0000-4000-8000-000000000000" }],
    }),
    rejectsWith("USER_NOT_FOUND"),
  );
});

test("a group call allows up to five participants", async () => {
  const { service, ids } = setup(6);

  const group = await service.start({
    kind: "group",
    participants: ids.slice(0, 5).map((userId) => ({ userId })),
  });
  assert.equal(group.participants.length, 5);
  assert.ok(group.participants.every((row) => row.queued_at === null));

  await assert.rejects(
    service.start({ kind: "group", participants: ids.map((userId) => ({ userId })) }),
    rejectsWith("VALIDATION_ERROR"),
  );
});

test("an unknown kind, path, or impossible time is rejected", async () => {
  const { service, ids, session } = await queueCall();

  await assert.rejects(
    service.start({
      kind: "party" as never,
      participants: [{ userId: ids[0] }, { userId: ids[1] }],
    }),
    rejectsWith("VALIDATION_ERROR"),
  );
  await assert.rejects(
    service.markConnected(session.id, "satellite" as never),
    rejectsWith("VALIDATION_ERROR"),
  );
  await assert.rejects(service.end(session.id, after(-1_000)), rejectsWith("VALIDATION_ERROR"));
  await assert.rejects(
    service.start(
      {
        kind: "queue",
        participants: [
          { userId: ids[0], queuedAt: "2026-10-23T14:05:00.000Z" },
          { userId: ids[1] },
        ],
      },
      START,
    ),
    rejectsWith("VALIDATION_ERROR"),
  );
  await assert.rejects(
    service.start(
      { kind: "queue", participants: [{ userId: ids[0], queuedAt: "soon" }, { userId: ids[1] }] },
      START,
    ),
    rejectsWith("VALIDATION_ERROR"),
  );
});
