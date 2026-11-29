import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { createApp } from "../src/app";
import { createBlockDirectory, createMemoryBlockRepository } from "../src/repositories/block.repository";
import { createMemoryCallSessionRepository } from "../src/repositories/callSession.repository";
import { createMemoryFriendshipRepository } from "../src/repositories/friendship.repository";
import { createMatchRepository } from "../src/repositories/match.repository";
import { createMemoryRepository } from "../src/repositories/memory";
import { createQueueRepository } from "../src/repositories/queue.repository";
import { createMemoryReportRepository } from "../src/repositories/report.repository";
import { createMatchmakingService } from "../src/services/matchmaking.service";
import { randomUUID } from "node:crypto";
import type { MatchParticipant } from "../src/repositories/match.repository";
import { createBlockService, createSharedGroupsLookup } from "../src/services/block.service";
import type { ChatRepository, ConversationRecord } from "../src/repositories/chat.repository";
import { createCallService } from "../src/services/call.service";
import { createQueueService } from "../src/services/queue.service";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

const SECRET = "block-test-secret";

async function fixture(t: TestContext) {
  const accounts = createMemoryRepository();
  const callSessions = createMemoryCallSessionRepository();
  const blocks = createMemoryBlockRepository();
  const reports = createMemoryReportRepository();
  const directory = createBlockDirectory();
  const friendships = createMemoryFriendshipRepository();
  const app = createApp({
    repository: accounts,
    callSessions,
    blocks,
    blockDirectory: directory,
    friendships,
    isBlockedBetween: async (first, second) => directory.isBlocked(first, second),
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
      displayName: `${name} Lovelace`,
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
    return blockWith(cookie, { user_id: userId });
  }

  function blockWith(cookie: string | undefined, body: unknown) {
    return fetch(`${baseUrl}/blocks`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  function listBlocked(cookie: string | undefined) {
    return fetch(`${baseUrl}/blocks`, {
      headers: cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {},
    });
  }

  function unblock(cookie: string | undefined, userId: string) {
    return fetch(`${baseUrl}/blocks/${encodeURIComponent(userId)}`, {
      method: "DELETE",
      headers: cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {},
    });
  }

  async function befriend(requester: string, addressee: string) {
    const request = await friendships.createPending(requester, addressee);
    await friendships.acceptPending(request.id, addressee);
  }

  function listFriends(cookie: string) {
    return fetch(`${baseUrl}/friends`, {
      headers: { Cookie: `${COOKIE_NAME}=${cookie}` },
    });
  }

  return {
    user, connectedCall, block, blockWith, listBlocked, unblock, blocks, reports, directory,
    friendships, befriend, listFriends,
  };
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
  assert.deepEqual(await first.json(), { user_id: ben.id, shared_groups: [] });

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

test("the blocked list needs a session and shows only the caller's own blocks with names", async (t) => {
  const { user, connectedCall, block, listBlocked } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const cora = await user("Cora");
  await connectedCall(ada.id, ben.id);
  await connectedCall(cora.id, ada.id);

  const unsigned = await listBlocked(undefined);
  assert.equal(unsigned.status, 401);

  const empty = await listBlocked(ada.cookie);
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), { blocks: [] });

  assert.equal((await block(ada.cookie, ben.id)).status, 201);
  assert.equal((await block(cora.cookie, ada.id)).status, 201);

  const mine = await listBlocked(ada.cookie);
  assert.equal(mine.status, 200);
  const body = await mine.json() as {
    blocks: Array<{ user_id: string; display_name: string; blocked_at: string }>;
  };
  assert.equal(body.blocks.length, 1);
  assert.equal(body.blocks[0].user_id, ben.id);
  assert.equal(body.blocks[0].display_name, "Ben Lovelace");
  assert.ok(!Number.isNaN(Date.parse(body.blocks[0].blocked_at)));

  // Ben did not block anyone, so being blocked by Ada does not show up for him.
  const bens = await listBlocked(ben.cookie);
  assert.deepEqual(await bens.json(), { blocks: [] });
});

// Runs the real matcher on two people who would otherwise pair up.
function wouldMatch(isBlocked: (first: string, second: string) => boolean, first: string, second: string) {
  const queue = createQueueRepository();
  const matchmaking = createMatchmakingService(queue, createMatchRepository(), isBlocked);
  const joinedAt = new Date(Date.now() - 60_000).toISOString();
  for (const [userId, native, target] of [[first, "en", "fr"], [second, "fr", "en"]]) {
    queue.add({
      id: `entry-${userId}`,
      user_id: userId,
      connection_id: `socket-${userId}`,
      target_languages: [target],
      joined_at: joinedAt,
      profile: { display_name: userId, username: userId, native_language: native, proficient: [], targets: [target] },
    });
  }
  return matchmaking.match().length === 1;
}

test("unblocking removes the caller's block and lets the pair match again", async (t) => {
  const { user, connectedCall, block, listBlocked, unblock, blocks, directory } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  await connectedCall(ada.id, ben.id);
  assert.equal((await block(ada.cookie, ben.id)).status, 201);
  assert.equal(wouldMatch(directory.isBlocked, ada.id, ben.id), false);

  const unsigned = await unblock(undefined, ben.id);
  assert.equal(unsigned.status, 401);
  assert.equal(await blocks.exists(ada.id, ben.id), true);

  const removed = await unblock(ada.cookie, ben.id);
  assert.equal(removed.status, 204);
  assert.equal(await blocks.exists(ada.id, ben.id), false);
  assert.deepEqual(await (await listBlocked(ada.cookie)).json(), { blocks: [] });
  assert.equal(directory.isBlocked(ada.id, ben.id), false);
  assert.equal(wouldMatch(directory.isBlocked, ada.id, ben.id), true);

  const again = await unblock(ada.cookie, ben.id);
  assert.equal(again.status, 404);
});

test("unblocking someone never blocked, or a block the caller did not make, is not found", async (t) => {
  const { user, connectedCall, block, unblock, blocks, directory } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const cora = await user("Cora");
  await connectedCall(ada.id, ben.id);

  const never = await unblock(ada.cookie, cora.id);
  assert.equal(never.status, 404);
  assert.equal((await never.json() as { error_code: string }).error_code, "NOT_FOUND");

  assert.equal((await block(ada.cookie, ben.id)).status, 201);
  // Ben is the one blocked. He cannot lift Ada's block.
  const blockedPerson = await unblock(ben.cookie, ada.id);
  assert.equal(blockedPerson.status, 404);
  assert.equal(await blocks.exists(ada.id, ben.id), true);
  assert.equal(directory.isBlocked(ada.id, ben.id), true);

  const invalid = await unblock(ada.cookie, "not-a-user");
  assert.equal(invalid.status, 422);
  assert.equal(await blocks.exists(ada.id, ben.id), true);
});

test("with blocks in both directions, one unblock keeps the pair unmatched", async (t) => {
  const { user, connectedCall, block, unblock, blocks, directory } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  await connectedCall(ada.id, ben.id);
  assert.equal((await block(ada.cookie, ben.id)).status, 201);
  assert.equal((await block(ben.cookie, ada.id)).status, 201);

  assert.equal((await unblock(ada.cookie, ben.id)).status, 204);
  assert.equal(await blocks.exists(ada.id, ben.id), false);
  assert.equal(await blocks.exists(ben.id, ada.id), true);
  assert.equal(directory.isBlocked(ada.id, ben.id), true);
  assert.equal(wouldMatch(directory.isBlocked, ada.id, ben.id), false);

  assert.equal((await unblock(ben.cookie, ada.id)).status, 204);
  assert.equal(wouldMatch(directory.isBlocked, ada.id, ben.id), true);
});

test("a block removes the friendship for both people, and unblocking does not bring it back", async (t) => {
  const { user, connectedCall, block, unblock, friendships, befriend, listFriends } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const cora = await user("Cora");
  await connectedCall(ada.id, ben.id);
  await connectedCall(ada.id, cora.id);
  await befriend(ben.id, ada.id);
  await befriend(ada.id, cora.id);

  assert.equal((await block(ada.cookie, ben.id)).status, 201);
  assert.equal(await friendships.findBetween(ada.id, ben.id), null);
  // Only the blocked pair loses the friendship.
  assert.equal((await friendships.findBetween(ada.id, cora.id))?.status, "accepted");

  for (const cookie of [ada.cookie, ben.cookie]) {
    const body = await (await listFriends(cookie)).json() as { friends: Array<{ requester_id: string; addressee_id: string }> };
    assert.equal(body.friends.some((row) => [row.requester_id, row.addressee_id].includes(ada.id) && [row.requester_id, row.addressee_id].includes(ben.id)), false);
  }

  assert.equal((await unblock(ada.cookie, ben.id)).status, 204);
  assert.equal(await friendships.findBetween(ada.id, ben.id), null);
});

test("a block also clears a pending friend request in either direction", async (t) => {
  const { user, connectedCall, block, friendships } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const cora = await user("Cora");
  await connectedCall(ada.id, ben.id);
  await connectedCall(ada.id, cora.id);
  await friendships.createPending(ben.id, ada.id);
  await friendships.createPending(ada.id, cora.id);

  assert.equal((await block(ada.cookie, ben.id)).status, 201);
  assert.equal(await friendships.findBetween(ada.id, ben.id), null);

  // Blocking with no friendship at all still succeeds.
  assert.equal((await block(ada.cookie, cora.id)).status, 201);
  assert.equal(await friendships.findBetween(ada.id, cora.id), null);
});

test("call history can block by call, without the reply naming the person", async (t) => {
  const { user, connectedCall, blockWith, blocks, directory, befriend, friendships } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const call = await connectedCall(ada.id, ben.id);
  await befriend(ada.id, ben.id);

  const unsigned = await blockWith(undefined, { session_id: call.id });
  assert.equal(unsigned.status, 401);

  const saved = await blockWith(ada.cookie, { session_id: call.id });
  assert.equal(saved.status, 201);
  const text = await saved.text();
  assert.deepEqual(JSON.parse(text), { session_id: call.id, shared_groups: [] });
  assert.ok(!text.includes(ben.id));
  assert.equal(await blocks.exists(ada.id, ben.id), true);
  assert.equal(directory.isBlocked(ada.id, ben.id), true);
  assert.equal(await friendships.findBetween(ada.id, ben.id), null);

  // Blocking again by the same call keeps one row.
  assert.equal((await blockWith(ada.cookie, { session_id: call.id })).status, 201);
  assert.equal((await blocks.listForBlocker(ada.id)).length, 1);
});

test("blocking by call refuses calls the caller was not in, or that never connected", async (t) => {
  const { user, connectedCall, blockWith, blocks } = await fixture(t);
  const ada = await user("Ada");
  const ben = await user("Ben");
  const cora = await user("Cora");
  const theirs = await connectedCall(ben.id, cora.id);
  const dropped = await connectedCall(ada.id, cora.id, false);

  for (const sessionId of [theirs.id, dropped.id, "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b"]) {
    const refused = await blockWith(ada.cookie, { session_id: sessionId });
    assert.equal(refused.status, 403);
    const body = await refused.json() as { error_code: string; message: string };
    assert.equal(body.error_code, "UNAVAILABLE");
    assert.doesNotMatch(body.message, /block/i);
  }

  assert.equal((await blockWith(ada.cookie, { session_id: "not-a-call" })).status, 422);
  assert.equal((await blockWith(ada.cookie, { session_id: theirs.id, user_id: ben.id })).status, 422);
  assert.equal((await blocks.listPairs()).length, 0);
});

// A live one-to-one call, wired the way app.ts wires a block to the queue.
function liveCall(t: TestContext) {
  const matches = createMatchRepository();
  const queue = createQueueService(createQueueRepository(), matches);
  const calls = createCallService(matches, queue);
  const callSessions = createMemoryCallSessionRepository();
  const blocks = createMemoryBlockRepository();
  const directory = createBlockDirectory();
  const service = createBlockService(
    blocks,
    callSessions,
    directory,
    createMemoryRepository(),
    createMemoryFriendshipRepository(),
    (blockerId, blockedId) => queue.endMatchBetween(blockerId, blockedId),
  );
  const sent: Array<{ to: string; name: string; data: Record<string, unknown> }> = [];
  calls.events.on("send", (to, name, data) => sent.push({ to, name, data }));
  t.after(() => calls.close());

  const person = (id: string): MatchParticipant => ({
    id, user_id: id, connection_id: `${id}-tab`, target_languages: ["fr"], target_language: "fr",
    joined_at: new Date().toISOString(),
    profile: { display_name: id, username: id, native_language: "en", proficient: [], targets: ["fr"] },
  });

  async function pair() {
    const [first, second] = [randomUUID(), randomUUID()];
    const match = matches.add(person(first), person(second));
    queue.connect(`${first}-tab`, first, `${first}-token`);
    queue.connect(`${second}-tab`, second, `${second}-token`);
    for (const id of [first, second]) calls.ready(id, `${id}-tab`, { match_id: match.id });
    const session = await callSessions.create({
      kind: "queue",
      participants: [{ userId: first, queuedAt: null }, { userId: second, queuedAt: null }],
    });
    await callSessions.markConnected(session.id, "direct");
    return { first, second, match };
  }

  return { matches, queue, calls, service, sent, pair };
}

test("blocking during a live call ends it for both as an ordinary leave", async (t) => {
  const f = liveCall(t);
  const { first: ada, second: ben, match } = await f.pair();
  f.sent.length = 0;

  await f.service.block(ada, { user_id: ben });

  const ended = f.sent.filter((event) => event.name === "call.ended");
  assert.deepEqual(ended.map((event) => event.to).sort(), [`${ada}-tab`, `${ben}-tab`].sort());
  for (const event of ended) {
    // Ben sees the same thing he would if Ada had pressed Leave.
    assert.deepEqual(event.data, { match_id: match.id, reason: "left", ended_by: ada });
  }
  assert.equal(f.matches.get(ada), null);
  assert.equal(f.matches.get(ben), null);
  assert.throws(() => f.calls.signal(ben, `${ben}-tab`, { match_id: match.id, description: { type: "offer", sdp: "late" } }));
});

test("a block outside a live call leaves everyone else's calls alone", async (t) => {
  const f = liveCall(t);
  const { first: ada, second: ben } = await f.pair();
  const { first: cora, second: dan } = await f.pair();
  // End Ada and Ben's call first, then block afterwards.
  f.calls.hangup(ada, `${ada}-tab`, { match_id: f.matches.get(ada)!.id });
  f.sent.length = 0;

  await f.service.block(ada, { user_id: ben });

  assert.equal(f.sent.filter((event) => event.name === "call.ended").length, 0);
  assert.ok(f.matches.hasActiveMatch(cora, dan));
});

// 18.10: the block reply lists the group chats the blocker shares with that
// person, so the client can ask whether to leave them.
test("a block lists the group chats the pair share, and only those", async () => {
  const ada = randomUUID();
  const ben = randomUUID();
  const cora = randomUUID();
  const group = (id: string, name: string | null, type: "group" | "direct" = "group") =>
    ({ id, type, name }) as ConversationRecord;
  const book = group(randomUUID(), "Book club");
  const unnamed = group(randomUUID(), null);
  const adaAndCora = group(randomUUID(), "Ada and Cora");
  const direct = group(randomUUID(), null, "direct");
  const members: Record<string, string[]> = {
    [book.id]: [ada, ben, cora],
    [unnamed.id]: [ada, ben.toUpperCase()],
    [adaAndCora.id]: [ada, cora],
    [direct.id]: [ada, ben],
  };
  const chats: Pick<ChatRepository, "listConversations" | "listMembers"> = {
    async listConversations(userId) {
      return userId === ada ? [book, unnamed, adaAndCora, direct] : [];
    },
    async listMembers(id) {
      return (members[id] ?? []).map((user_id) => ({ user_id }) as never);
    },
  };
  const shared = createSharedGroupsLookup(chats);

  // Groups only (not the direct chat), matched without regard to case, and
  // an unnamed group gets a plain label.
  assert.deepEqual(await shared(ada, ben), [
    { id: book.id, name: "Book club" },
    { id: unnamed.id, name: "Group chat" },
  ]);
  assert.deepEqual(await shared(ada, randomUUID()), []);
  // Without chat enabled there is nothing to offer.
  assert.deepEqual(await createSharedGroupsLookup(undefined)(ada, ben), []);

  // The block itself carries the list, and a failed lookup still blocks.
  const calls = createMemoryCallSessionRepository();
  const session = await calls.create({
    kind: "queue",
    participants: [{ userId: ada, queuedAt: null }, { userId: ben, queuedAt: null }],
  });
  await calls.markConnected(session.id, "direct");
  const accounts = createMemoryRepository();
  const blocks = createMemoryBlockRepository();
  const friendships = createMemoryFriendshipRepository();
  const service = createBlockService(blocks, calls, createBlockDirectory(), accounts, friendships, () => {}, shared);
  assert.deepEqual(await service.block(ada, { session_id: session.id }), {
    session_id: session.id,
    shared_groups: [
      { id: book.id, name: "Book club" },
      { id: unnamed.id, name: "Group chat" },
    ],
  });

  const failing = createBlockService(blocks, calls, createBlockDirectory(), accounts, friendships, () => {}, async () => {
    throw new Error("chat is down");
  });
  assert.deepEqual(await failing.block(ben, { user_id: ada }), { user_id: ada, shared_groups: [] });
  assert.equal(await blocks.exists(ben, ada), true);
});
