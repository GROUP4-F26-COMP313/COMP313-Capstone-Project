import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { io, type Socket } from "socket.io-client";
import { createApp, createServer } from "../src/app";
import { createBlockDirectory } from "../src/repositories/block.repository";
import { createMemoryFriendshipRepository } from "../src/repositories/friendship.repository";
import { createMemoryRepository } from "../src/repositories/memory";
import { GROUP_INVITE_WINDOW_MS } from "../src/services/groupInvite.service";
import { CURRENT_GUIDELINES_VERSION } from "../src/utils/guidelines";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

const SECRET = "group-invite-routes-secret";
type User = { id: string; cookie: string; socket?: Socket; events: Array<{ name: string; payload: any }> };

// For group call routes and socket events responsible for FR-019 using the real app with in-memory repositories via fetch and socket.io-client to do each story end to end.
async function fixture(t: TestContext, withSockets = true) {
  const repository = createMemoryRepository();
  const friendships = createMemoryFriendshipRepository();
  const blockDirectory = createBlockDirectory();
  const options = {
    repository,
    friendships,
    blockDirectory,
    isBlockedBetween: async (first: string, second: string) => blockDirectory.isBlocked(first, second),
    sessionSecret: SECRET,
    verifyIdToken: async () => { throw new Error("Google sign-in is not used in group call tests."); },
  };
  const server = withSockets ? createServer(options) : createHttpServer(createApp(options));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const users: User[] = [];
  t.after(async () => {
    for (const person of users) person.socket?.disconnect();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  async function user(name: string): Promise<User> {
    const row = repository.seedUser({ email: `${name.toLowerCase()}@example.com`, username: name, displayName: name, role: "learner" });
    await repository.saveProfile(row.id, { native_language: "en", introduction: "", proficient: [], targets: ["fr"] });
    await repository.acceptGuidelines(row.id, CURRENT_GUIDELINES_VERSION);
    const person: User = { id: row.id, cookie: signSession(row.id, null, SECRET), events: [] };
    users.push(person);
    if (withSockets) {
      const socket = io(baseUrl, {
        autoConnect: false, reconnection: false, transports: ["websocket"],
        extraHeaders: { cookie: `${COOKIE_NAME}=${person.cookie}` },
      });
      socket.onAny((name, payload) => person.events.push({ name, payload }));
      const connected = new Promise<void>((resolve) => socket.once("queue.state", () => resolve()));
      socket.connect();
      await connected;
      person.socket = socket;
    }
    return person;
  }

  async function befriend(first: User, second: User) {
    const row = await friendships.createPending(first.id, second.id);
    await friendships.acceptPending(row.id, second.id);
  }

  function request(person: User, method: string, path: string, body?: unknown) {
    return fetch(baseUrl + path, {
      method,
      headers: { cookie: `${COOKIE_NAME}=${person.cookie}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  async function waitFor(person: User, name: string, count = 1) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const found = person.events.filter((row) => row.name === name);
      if (found.length >= count) return found.map((row) => row.payload);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`${name} did not reach the user`);
  }
  const count = (person: User, name: string) => person.events.filter((row) => row.name === name).length;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

  // Starts a group where every guest is a friend and has accepted.
  async function readyGroup(host: User, guests: User[]) {
    for (const guest of guests) await befriend(host, guest);
    const sent = await (await request(host, "POST", "/group-calls", { user_ids: guests.map((row) => row.id) })).json();
    const inviteFor = async (guest: User) => (await waitFor(guest, "group.invite.received"))[0].invite_id as string;
    for (const guest of guests) {
      assert.equal((await request(guest, "POST", `/group-calls/invites/${await inviteFor(guest)}/accept`)).status, 200);
    }
    return sent.group_id as string;
  }

  return { baseUrl, user, befriend, request, waitFor, count, settle, readyGroup };
}

test("a user can invite 4 friends, and each one is shown the invite", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const guests = [await f.user("Ben"), await f.user("Cora"), await f.user("Dan"), await f.user("Eve")];
  for (const guest of guests) await f.befriend(ada, guest);

  const response = await f.request(ada, "POST", "/group-calls", { user_ids: guests.map((row) => row.id) });
  assert.equal(response.status, 201);
  const sent = await response.json();
  assert.equal(sent.invites.length, 4);
  assert.equal(Date.parse(sent.expires_at) - Date.now() <= GROUP_INVITE_WINDOW_MS, true);
  for (const guest of guests) {
    const [received] = await f.waitFor(guest, "group.invite.received");
    assert.equal(received.group_id, sent.group_id);
    assert.deepEqual(received.from, { display_name: "Ada", username: "Ada" });
    assert.equal(received.invite_id, sent.invites.find((row: { user_id: string }) => row.user_id === guest.id).invite_id);
  }
  assert.equal((await (await f.request(ada, "GET", `/group-calls/${sent.group_id}`)).json()).state, "inviting");
});

test("a sixth person is rejected, and so are 0 invitees", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const guests = [];
  for (const name of ["Ben", "Cora", "Dan", "Eve", "Fay"]) {
    const guest = await f.user(name);
    await f.befriend(ada, guest);
    guests.push(guest);
  }

  for (const user_ids of [guests.map((row) => row.id), []]) {
    const response = await f.request(ada, "POST", "/group-calls", { user_ids });
    assert.equal(response.status, 422);
    assert.equal((await response.json()).error_code, "VALIDATION_ERROR");
  }
  await f.settle();
  assert.equal(f.count(guests[0], "group.invite.received"), 0);
});

test("a non-friend is refused with 403 and nobody is invited", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const friend = await f.user("Ben");
  const stranger = await f.user("Stranger");
  await f.befriend(ada, friend);

  const response = await f.request(ada, "POST", "/group-calls", { user_ids: [friend.id, stranger.id] });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error_code, "UNAVAILABLE");
  await f.settle();
  assert.equal(f.count(friend, "group.invite.received"), 0);
  assert.equal(f.count(stranger, "group.invite.received"), 0);
});

test("accepting starts the call for the inviter and the friend", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const ben = await f.user("Ben");
  const cora = await f.user("Cora");
  await f.befriend(ada, ben);
  await f.befriend(ada, cora);
  const sent = await (await f.request(ada, "POST", "/group-calls", { user_ids: [ben.id, cora.id] })).json();
  const [{ invite_id }] = await f.waitFor(ben, "group.invite.received");
  assert.equal(f.count(ada, "group.ready"), 0);

  const accepted = await f.request(ben, "POST", `/group-calls/invites/${invite_id}/accept`);
  assert.equal(accepted.status, 200);
  const group = await accepted.json();
  assert.equal(group.state, "ready");
  assert.deepEqual(group.participants.map((row: { user_id: string }) => row.user_id).sort(), [ada.id, ben.id].sort());

  const [adaReady] = await f.waitFor(ada, "group.ready");
  const [benReady] = await f.waitFor(ben, "group.ready");
  assert.equal(adaReady.group_id, sent.group_id);
  assert.equal(benReady.state, "ready");
  const [result] = await f.waitFor(ada, "group.invite.result");
  assert.deepEqual(result, { group_id: sent.group_id, invite_id, user_id: ben.id, outcome: "accepted" });
  // Cora has not answered, so she is not in the call.
  assert.equal(f.count(cora, "group.ready"), 0);
  assert.equal((await f.request(cora, "GET", `/group-calls/${sent.group_id}`)).status, 404);
});

test("a decline closes the prompt without telling the sender", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const ben = await f.user("Ben");
  await f.befriend(ada, ben);
  await f.request(ada, "POST", "/group-calls", { user_ids: [ben.id] });
  const [{ invite_id }] = await f.waitFor(ben, "group.invite.received");

  assert.equal((await f.request(ben, "POST", `/group-calls/invites/${invite_id}/decline`)).status, 204);
  await f.waitFor(ben, "group.invite.closed");
  await f.settle();
  assert.equal(f.count(ada, "group.invite.result"), 0);
  assert.equal((await f.request(ben, "POST", `/group-calls/invites/${invite_id}/accept`)).status, 404);
});

test("nobody answering in 30 seconds means no call", async (t) => {
  // No sockets here: the 30 seconds run on mocked timers, which real sockets would not survive.
  const f = await fixture(t, false);
  const ada = await f.user("Ada");
  const ben = await f.user("Ben");
  await f.befriend(ada, ben);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent = await (await f.request(ada, "POST", "/group-calls", { user_ids: [ben.id] })).json();
  assert.equal((await f.request(ada, "GET", `/group-calls/${sent.group_id}`)).status, 200);

  t.mock.timers.tick(GROUP_INVITE_WINDOW_MS);
  const inviteId = sent.invites[0].invite_id;
  assert.equal((await f.request(ben, "POST", `/group-calls/invites/${inviteId}/accept`)).status, 404);
  assert.equal((await f.request(ada, "GET", `/group-calls/${sent.group_id}`)).status, 404);
});

test("people leave and the others stay, then it ends at fewer than two", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const ben = await f.user("Ben");
  const cora = await f.user("Cora");
  const groupId = await f.readyGroup(ada, [ben, cora]);

  const left = await f.request(ben, "POST", `/group-calls/${groupId}/leave`);
  assert.equal(left.status, 200);
  assert.equal((await left.json()).state, "ready");
  assert.deepEqual((await f.waitFor(ada, "group.left"))[0], { group_id: groupId, user_id: ben.id });
  assert.deepEqual((await f.waitFor(cora, "group.left"))[0], { group_id: groupId, user_id: ben.id });
  assert.equal(f.count(ada, "group.ended") + f.count(cora, "group.ended"), 0);
  assert.equal((await f.request(ben, "GET", `/group-calls/${groupId}`)).status, 404);
  assert.equal((await f.request(ada, "GET", `/group-calls/${groupId}`)).status, 200);

  const last = await f.request(cora, "POST", `/group-calls/${groupId}/leave`);
  assert.equal((await last.json()).state, "ended");
  assert.deepEqual((await f.waitFor(ada, "group.ended"))[0], { group_id: groupId, reason: "too_few_participants" });
  assert.equal((await f.request(ada, "GET", `/group-calls/${groupId}`)).status, 404);
});

test("muting or turning the camera off reaches the others, not the person who did it", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const ben = await f.user("Ben");
  const cora = await f.user("Cora");
  const groupId = await f.readyGroup(ada, [ben, cora]);

  const changed = await f.request(ben, "PUT", `/group-calls/${groupId}/media`, { muted: true });
  assert.equal(changed.status, 200);
  await f.request(cora, "PUT", `/group-calls/${groupId}/media`, { camera_off: true });
  assert.deepEqual((await f.waitFor(ada, "group.media"))[0], { group_id: groupId, user_id: ben.id, muted: true, camera_off: false });
  assert.deepEqual((await f.waitFor(cora, "group.media"))[0], { group_id: groupId, user_id: ben.id, muted: true, camera_off: false });
  assert.deepEqual((await f.waitFor(ada, "group.media", 2))[1], { group_id: groupId, user_id: cora.id, muted: false, camera_off: true });
  assert.equal(f.count(ben, "group.media"), 1); // only Cora's change

  const state = (await (await f.request(ada, "GET", `/group-calls/${groupId}`)).json()).participants;
  const byUser = Object.fromEntries(state.map((row: { user_id: string; muted: boolean; camera_off: boolean }) => [row.user_id, [row.muted, row.camera_off]]));
  assert.deepEqual(byUser, { [ada.id]: [false, false], [ben.id]: [true, false], [cora.id]: [false, true] });

  const invalid = await f.request(ben, "PUT", `/group-calls/${groupId}/media`, { muted: "yes" });
  assert.equal(invalid.status, 422);
  const outsider = await f.user("Outsider");
  assert.equal((await f.request(outsider, "PUT", `/group-calls/${groupId}/media`, { muted: true })).status, 404);
});

test("group call routes need a session", async (t) => {
  const f = await fixture(t, false);
  const ada = await f.user("Ada");
  const id = "0".repeat(8) + "-0000-4000-8000-" + "0".repeat(12);
  const calls: Array<[string, string]> = [
    ["POST", "/group-calls"], ["POST", `/group-calls/invites/${id}/accept`], ["POST", `/group-calls/invites/${id}/decline`],
    ["GET", `/group-calls/${id}`], ["POST", `/group-calls/${id}/leave`], ["PUT", `/group-calls/${id}/media`],
  ];
  for (const [method, path] of calls) {
    const response = await fetch(f.baseUrl + path, { method, headers: { "Content-Type": "application/json" }, body: method === "GET" ? undefined : "{}" });
    assert.equal(response.status, 401, `${method} ${path}`);
  }
  // Signed in, each is a normal answer rather than a missing route.
  assert.equal((await f.request(ada, "GET", `/group-calls/${id}`)).status, 404);
  assert.equal((await f.request(ada, "POST", "/group-calls", {})).status, 422);
});
