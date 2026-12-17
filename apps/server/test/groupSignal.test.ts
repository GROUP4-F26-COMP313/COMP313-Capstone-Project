import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { io, type Socket } from "socket.io-client";
import { createServer } from "../src/app";
import { createBlockDirectory } from "../src/repositories/block.repository";
import { createMemoryFriendshipRepository } from "../src/repositories/friendship.repository";
import { createMemoryRepository } from "../src/repositories/memory";
import { CURRENT_GUIDELINES_VERSION } from "../src/utils/guidelines";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

const SECRET = "group-signal-secret";
type User = { id: string; cookie: string; socket: Socket; events: Array<{ name: string; payload: any }> };
const OFFER = { type: "offer", sdp: "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n" };
const CANDIDATE = { type: "candidate", candidate: { candidate: "candidate:1 1 udp 1 10.0.0.1 5000 typ host", sdpMid: "0", sdpMLineIndex: 0 } };

// For group call signalling responsible for FR-019 using the real app with real sockets via group.signal acknowledgements to do the relay and its refusals.
async function fixture(t: TestContext) {
  const repository = createMemoryRepository();
  const friendships = createMemoryFriendshipRepository();
  const blockDirectory = createBlockDirectory();
  const server = createServer({
    repository, friendships, blockDirectory, sessionSecret: SECRET,
    isBlockedBetween: async (first, second) => blockDirectory.isBlocked(first, second),
    verifyIdToken: async () => { throw new Error("Google sign-in is not used in group signal tests."); },
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const users: User[] = [];
  t.after(async () => {
    for (const person of users) person.socket.disconnect();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  async function user(name: string): Promise<User> {
    const row = repository.seedUser({ email: `${name.toLowerCase()}@example.com`, username: name, displayName: name, role: "learner" });
    await repository.saveProfile(row.id, { native_language: "en", introduction: "", proficient: [], targets: ["fr"] });
    await repository.acceptGuidelines(row.id, CURRENT_GUIDELINES_VERSION);
    const cookie = signSession(row.id, null, SECRET);
    const socket = io(baseUrl, { autoConnect: false, reconnection: false, transports: ["websocket"], extraHeaders: { cookie: `${COOKIE_NAME}=${cookie}` } });
    const person: User = { id: row.id, cookie, socket, events: [] };
    socket.onAny((name, payload) => person.events.push({ name, payload }));
    const connected = new Promise<void>((resolve) => socket.once("queue.state", () => resolve()));
    socket.connect();
    await connected;
    users.push(person);
    return person;
  }

  const request = (person: User, method: string, path: string, body?: unknown) =>
    fetch(baseUrl + path, {
      method,
      headers: { cookie: `${COOKIE_NAME}=${person.cookie}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  async function waitFor(person: User, name: string) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const found = person.events.find((row) => row.name === name);
      if (found) return found.payload;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`${name} did not reach the user`);
  }
  const count = (person: User, name: string) => person.events.filter((row) => row.name === name).length;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 100));
  const signal = (person: User, data: unknown) => new Promise<{ ok: boolean }>((resolve) => person.socket.emit("group.signal", data, resolve));

  // A group of the host and the guests, with every guest accepted.
  async function readyGroup(host: User, guests: User[]) {
    for (const guest of guests) {
      const row = await friendships.createPending(host.id, guest.id);
      await friendships.acceptPending(row.id, guest.id);
    }
    const sent = await (await request(host, "POST", "/group-calls", { user_ids: guests.map((row) => row.id) })).json();
    for (const guest of guests) {
      const invite = await waitFor(guest, "group.invite.received");
      assert.equal((await request(guest, "POST", `/group-calls/invites/${invite.invite_id}/accept`)).status, 200);
    }
    return { groupId: sent.group_id as string, sent };
  }

  return { user, request, waitFor, count, settle, signal, readyGroup, friendships };
}

test("a participant relays an offer and a candidate to another participant", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const ben = await f.user("Ben");
  const cora = await f.user("Cora");
  const { groupId } = await f.readyGroup(ada, [ben, cora]);

  assert.deepEqual(await f.signal(ada, { group_id: groupId, to_user_id: ben.id, payload: OFFER }), { ok: true });
  assert.deepEqual(await f.waitFor(ben, "group.signal"), { group_id: groupId, from_user_id: ada.id, payload: OFFER });

  // The sender is the signed-in user, whatever the message claims.
  await f.signal(cora, { group_id: groupId, to_user_id: ben.id, from_user_id: ada.id, payload: CANDIDATE });
  await f.settle();
  const received = ben.events.filter((row) => row.name === "group.signal");
  assert.equal(received.length, 2);
  assert.equal(received[1].payload.from_user_id, cora.id);
  assert.deepEqual(received[1].payload.payload, { type: "candidate", candidate: { ...CANDIDATE.candidate, usernameFragment: null } });
  // Only the target hears it.
  assert.equal(f.count(ada, "group.signal"), 0);
  assert.equal(f.count(cora, "group.signal"), 0);
});

test("someone who is not in the group is refused and nothing is forwarded", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const ben = await f.user("Ben");
  const outsider = await f.user("Outsider");
  const { groupId } = await f.readyGroup(ada, [ben]);

  assert.equal((await f.signal(outsider, { group_id: groupId, to_user_id: ben.id, payload: OFFER })).ok, false);
  assert.equal((await f.signal(outsider, { group_id: groupId, to_user_id: ada.id, payload: OFFER })).ok, false);
  await f.settle();
  assert.equal(f.count(ada, "group.signal") + f.count(ben, "group.signal"), 0);
});

test("a signal to someone outside the group is dropped", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const ben = await f.user("Ben");
  const outsider = await f.user("Outsider");
  const { groupId } = await f.readyGroup(ada, [ben]);

  assert.equal((await f.signal(ada, { group_id: groupId, to_user_id: outsider.id, payload: OFFER })).ok, false);
  assert.equal((await f.signal(ada, { group_id: groupId, to_user_id: ada.id, payload: OFFER })).ok, false);
  assert.equal((await f.signal(ada, { group_id: "not-a-group", to_user_id: ben.id, payload: OFFER })).ok, false);
  await f.settle();
  assert.equal(f.count(outsider, "group.signal") + f.count(ben, "group.signal") + f.count(ada, "group.signal"), 0);
});

test("a group that is not ready yet, or has ended, relays nothing", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const ben = await f.user("Ben");
  const cora = await f.user("Cora");
  for (const guest of [ben, cora]) {
    const row = await f.friendships.createPending(ada.id, guest.id);
    await f.friendships.acceptPending(row.id, guest.id);
  }
  const sent = await (await f.request(ada, "POST", "/group-calls", { user_ids: [ben.id, cora.id] })).json();

  // Only the inviter is in so far.
  assert.equal((await f.signal(ada, { group_id: sent.group_id, to_user_id: ben.id, payload: OFFER })).ok, false);
  const invite = await f.waitFor(ben, "group.invite.received");
  await f.request(ben, "POST", `/group-calls/invites/${invite.invite_id}/accept`);
  assert.equal((await f.signal(ada, { group_id: sent.group_id, to_user_id: ben.id, payload: OFFER })).ok, true);

  await f.request(ben, "POST", `/group-calls/${sent.group_id}/leave`);
  assert.equal((await f.signal(ben, { group_id: sent.group_id, to_user_id: ada.id, payload: OFFER })).ok, false);
});

test("a malformed signal is refused", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const ben = await f.user("Ben");
  const { groupId } = await f.readyGroup(ada, [ben]);
  const to = { group_id: groupId, to_user_id: ben.id };

  for (const payload of [undefined, {}, { type: "offer" }, { type: "answer", sdp: 5 }, { type: "candidate" }, { type: "candidate", candidate: { candidate: 7 } }, { type: "hello", sdp: "x" }]) {
    assert.equal((await f.signal(ada, { ...to, payload })).ok, false, JSON.stringify(payload));
  }
  assert.equal((await f.signal(ada, { ...to, payload: { type: "offer", sdp: "x".repeat(70_000) } })).ok, false);
  await f.settle();
  assert.equal(f.count(ben, "group.signal"), 0);
});
