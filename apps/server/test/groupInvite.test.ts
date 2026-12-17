import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { ApplicationError } from "../src/errors";
import { createBlockDirectory } from "../src/repositories/block.repository";
import { createMemoryRepository } from "../src/repositories/memory";
import {
  GROUP_INVITE_WINDOW_MS,
  createGroupInviteService,
  type GroupSnapshot,
} from "../src/services/groupInvite.service";
import type { AccountRecord } from "../src/types";
import { CURRENT_GUIDELINES_VERSION } from "../src/utils/guidelines";

function code(expected: string) {
  return (error: unknown) => error instanceof ApplicationError && error.code === expected;
}

type Sent = Array<{ to: string; payload: Record<string, unknown> }>;

// For group invites responsible for FR-019 using in-memory accounts, friends and blocks via the real service to do each rule with fake timers.
async function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-17T12:00:00Z") });
  const accounts = createMemoryRepository();
  const directory = createBlockDirectory();
  const friends = new Set<string>();
  // Like friendshipService.areFriends: a blocked pair is never friends.
  const areFriends = async (first: string, second: string) =>
    friends.has(`${first}:${second}`) && !directory.isBlocked(first, second);
  const groups = createGroupInviteService({ areFriends, isBlocked: directory.isBlocked, now: () => Date.now() });
  t.after(() => groups.close());

  const names = ["received", "closed", "result", "ready", "joined", "left", "media", "ended"] as const;
  const log = Object.fromEntries(names.map((name) => [name, [] as Sent])) as Record<(typeof names)[number], Sent>;
  for (const name of names) groups.events.on(name, (to: string, payload: Record<string, unknown>) => log[name].push({ to, payload }));

  async function user(name: string) {
    const row = accounts.seedUser({ email: `${name.toLowerCase()}@example.com`, username: name, displayName: name, role: "learner" });
    await accounts.saveProfile(row.id, { native_language: "en", introduction: "", proficient: [], targets: ["fr"] });
    await accounts.acceptGuidelines(row.id, CURRENT_GUIDELINES_VERSION);
    return { id: row.id, account: async () => (await accounts.getByUserId(row.id)) as AccountRecord };
  }

  async function friendsOf(host: { id: string }, count: number, prefix = "Friend") {
    const people = [];
    for (let index = 0; index < count; index++) {
      const person = await user(`${prefix}${index}`);
      friends.add(`${host.id}:${person.id}`);
      friends.add(`${person.id}:${host.id}`);
      people.push(person);
    }
    return people;
  }

  // The invite id the sender was given for this person.
  const inviteFor = (sent: { invites: { invite_id: string; user_id: string }[] }, person: { id: string }) =>
    sent.invites.find((row) => row.user_id === person.id)!.invite_id;

  return { groups, directory, friends, log, user, friendsOf, inviteFor };
}

test("a group call starts with 1 to 4 accepted friends", async (t) => {
  const f = await fixture(t);
  for (const count of [1, 2, 3, 4]) {
    const ada = await f.user(`Host${count}`);
    const people = await f.friendsOf(ada, count, `Guest${count}x`);
    const sent = await f.groups.send(await ada.account(), { user_ids: people.map((row) => row.id) });
    assert.equal(sent.invites.length, count);
    assert.equal(Date.parse(sent.expires_at) - Date.now(), GROUP_INVITE_WINDOW_MS);

    let group: GroupSnapshot | null = null;
    for (const person of people) group = f.groups.accept(person.id, f.inviteFor(sent, person));
    assert.equal(group?.state, "ready");
    assert.equal(group?.participants.length, count + 1);
    assert.equal(group?.max_participants, 5);
    const prompts = f.log.received.filter((row) => row.payload.group_id === sent.group_id);
    assert.deepEqual(prompts.map((row) => row.to).sort(), people.map((row) => row.id).sort());
  }
});

test("0 invitees and 5 invitees are rejected, so a sixth person never joins", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const people = await f.friendsOf(ada, 5);
  const account = await ada.account();

  await assert.rejects(f.groups.send(account, { user_ids: [] }), code("VALIDATION_ERROR"));
  await assert.rejects(f.groups.send(account, { user_ids: people.map((row) => row.id) }), code("VALIDATION_ERROR"));
  await assert.rejects(f.groups.send(account, {}), code("VALIDATION_ERROR"));
  await assert.rejects(f.groups.send(account, { user_ids: ["not-an-id"] }), code("VALIDATION_ERROR"));
  await assert.rejects(f.groups.send(account, { user_ids: [people[0].id, people[0].id] }), code("VALIDATION_ERROR"));
  await assert.rejects(f.groups.send(account, { user_ids: [ada.id] }), code("VALIDATION_ERROR"));
  assert.equal(f.log.received.length, 0);

  // Five people is the full group; a stranger cannot take a sixth seat.
  const sent = await f.groups.send(account, { user_ids: people.slice(0, 4).map((row) => row.id) });
  let group: GroupSnapshot | null = null;
  for (const person of people.slice(0, 4)) group = f.groups.accept(person.id, f.inviteFor(sent, person));
  assert.equal(group?.participants.length, 5);
  assert.throws(() => f.groups.accept(people[4].id, f.inviteFor(sent, people[0])), code("NOT_FOUND"));
  assert.equal(f.groups.get(ada.id, sent.group_id).participants.length, 5);
});

test("someone who is not an accepted friend is rejected and nobody is invited", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const [friend] = await f.friendsOf(ada, 1);
  const stranger = await f.user("Stranger");

  await assert.rejects(f.groups.send(await ada.account(), { user_ids: [friend.id, stranger.id] }), code("UNAVAILABLE"));
  assert.equal(f.log.received.length, 0);
  // The rejected try did not use up the sender.
  await f.groups.send(await ada.account(), { user_ids: [friend.id] });
  assert.equal(f.log.received.length, 1);
});

test("the sender needs the current guidelines, no ban, and to be free", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const [friend] = await f.friendsOf(ada, 1);
  const body = { user_ids: [friend.id] };
  const account = await ada.account();

  await assert.rejects(f.groups.send({ ...account, profile: { ...account.profile, guidelines_version_accepted: null } }, body), code("GUIDELINES_REQUIRED"));
  await assert.rejects(f.groups.send({ ...account, profile: { ...account.profile, banned_until: new Date(Date.now() + 60_000).toISOString() } }, body), code("BANNED"));
  assert.equal(f.log.received.length, 0);

  await f.groups.send(account, body);
  await assert.rejects(f.groups.send(account, body), code("BUSY"));
});

test("an answer after 30 seconds is no response", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const [ben, cora] = await f.friendsOf(ada, 2);
  const sent = await f.groups.send(await ada.account(), { user_ids: [ben.id, cora.id] });

  t.mock.timers.tick(GROUP_INVITE_WINDOW_MS - 1);
  assert.equal(f.log.result.length, 0);
  const early = f.groups.accept(cora.id, f.inviteFor(sent, cora));
  assert.equal(early.state, "ready");

  t.mock.timers.tick(1);
  assert.deepEqual(f.log.result.map((row) => [row.to, row.payload.user_id, row.payload.outcome]), [
    [ada.id, cora.id, "accepted"],
    [ada.id, ben.id, "no_response"],
  ]);
  assert.deepEqual(f.log.closed.at(-1), { to: ben.id, payload: { invite_id: f.inviteFor(sent, ben) } });
  assert.throws(() => f.groups.accept(ben.id, f.inviteFor(sent, ben)), code("NOT_FOUND"));
  assert.deepEqual(f.groups.get(ada.id, sent.group_id).participants.map((row) => row.user_id).sort(), [ada.id, cora.id].sort());
});

test("nobody answering means no call, and every invitee shows no response", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const people = await f.friendsOf(ada, 3);
  const sent = await f.groups.send(await ada.account(), { user_ids: people.map((row) => row.id) });

  t.mock.timers.tick(GROUP_INVITE_WINDOW_MS);
  assert.deepEqual(f.log.result.map((row) => row.payload.outcome), ["no_response", "no_response", "no_response"]);
  assert.equal(f.log.ready.length, 0);
  assert.deepEqual(f.log.ended, [{ to: ada.id, payload: { group_id: sent.group_id, reason: "no_response" } }]);
  assert.throws(() => f.groups.get(ada.id, sent.group_id), code("NOT_FOUND"));
});

test("the call becomes ready only after at least one friend accepts", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const [ben, cora] = await f.friendsOf(ada, 2);
  const sent = await f.groups.send(await ada.account(), { user_ids: [ben.id, cora.id] });

  assert.equal(f.groups.get(ada.id, sent.group_id).state, "inviting");
  // A decline is not an acceptance.
  f.groups.decline(ben.id, f.inviteFor(sent, ben));
  assert.equal(f.log.ready.length, 0);
  assert.equal(f.groups.get(ada.id, sent.group_id).state, "inviting");

  f.groups.accept(cora.id, f.inviteFor(sent, cora));
  assert.deepEqual(f.log.ready.map((row) => row.to).sort(), [ada.id, cora.id].sort());
  assert.equal(f.log.ready[0].payload.state, "ready");

  // The decline still reads as no response, once the window ends.
  t.mock.timers.tick(GROUP_INVITE_WINDOW_MS);
  assert.deepEqual(f.log.result.map((row) => [row.payload.user_id, row.payload.outcome]), [[cora.id, "accepted"], [ben.id, "no_response"]]);
});

test("a friend who accepts after the call is ready joins it", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const [ben, cora] = await f.friendsOf(ada, 2);
  const sent = await f.groups.send(await ada.account(), { user_ids: [ben.id, cora.id] });

  f.groups.accept(ben.id, f.inviteFor(sent, ben));
  f.groups.accept(cora.id, f.inviteFor(sent, cora));
  assert.equal(f.log.ready.length, 2);
  assert.deepEqual(f.log.joined.map((row) => [row.to, row.payload.user_id]).sort(), [[ada.id, cora.id], [ben.id, cora.id]].sort());
});

test("a blocked invitee looks exactly like one who does not answer", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const [ben, cora, dan] = await f.friendsOf(ada, 3);
  f.directory.remember(cora.id, ada.id); // Cora blocked Ada.
  f.directory.remember(ada.id, dan.id); // Ada blocked Dan.

  // The send is not refused for the blocked friends, and has the usual shape.
  const sent = await f.groups.send(await ada.account(), { user_ids: [ben.id, cora.id, dan.id] });
  assert.deepEqual(Object.keys(sent).sort(), ["expires_at", "group_id", "invites"]);
  assert.deepEqual(sent.invites.map((row) => Object.keys(row).sort()), Array(3).fill(["invite_id", "user_id"]));
  // Only Ben saw a prompt.
  assert.deepEqual(f.log.received.map((row) => row.to), [ben.id]);
  assert.throws(() => f.groups.accept(cora.id, f.inviteFor(sent, cora)), code("NOT_FOUND"));
  assert.throws(() => f.groups.accept(dan.id, f.inviteFor(sent, dan)), code("NOT_FOUND"));

  t.mock.timers.tick(GROUP_INVITE_WINDOW_MS);
  assert.deepEqual(f.log.result.map((row) => row.payload.outcome), ["no_response", "no_response", "no_response"]);
  assert.deepEqual(f.log.closed.map((row) => row.to), [ben.id]);
});

test("a block made after the invite arrived stops that acceptance", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const [ben] = await f.friendsOf(ada, 1);
  const sent = await f.groups.send(await ada.account(), { user_ids: [ben.id] });

  f.directory.remember(ada.id, ben.id);
  assert.throws(() => f.groups.accept(ben.id, f.inviteFor(sent, ben)), code("NOT_FOUND"));
  assert.deepEqual(f.log.result.map((row) => row.payload.outcome), ["no_response"]);
  assert.equal(f.log.ready.length, 0);
});

test("only the invited person can answer their invite", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const [ben, cora] = await f.friendsOf(ada, 2);
  const sent = await f.groups.send(await ada.account(), { user_ids: [ben.id] });

  assert.throws(() => f.groups.accept(cora.id, f.inviteFor(sent, ben)), code("NOT_FOUND"));
  assert.throws(() => f.groups.accept(ada.id, f.inviteFor(sent, ben)), code("NOT_FOUND"));
  assert.throws(() => f.groups.decline(cora.id, f.inviteFor(sent, ben)), code("NOT_FOUND"));
  assert.equal(f.log.ready.length, 0);
});

test("people leave and the call continues until fewer than two remain", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const [ben, cora] = await f.friendsOf(ada, 2);
  const sent = await f.groups.send(await ada.account(), { user_ids: [ben.id, cora.id] });
  f.groups.accept(ben.id, f.inviteFor(sent, ben));
  f.groups.accept(cora.id, f.inviteFor(sent, cora));

  // One of three leaves: the other two carry on.
  const afterBen = f.groups.leave(ben.id, sent.group_id);
  assert.equal(afterBen.state, "ready");
  assert.deepEqual(afterBen.participants.map((row) => row.user_id).sort(), [ada.id, cora.id].sort());
  assert.deepEqual(f.log.left.map((row) => [row.to, row.payload.user_id]).sort(), [[ada.id, ben.id], [cora.id, ben.id]].sort());
  assert.equal(f.log.ended.length, 0);
  assert.throws(() => f.groups.get(ben.id, sent.group_id), code("NOT_FOUND"));
  assert.throws(() => f.groups.leave(ben.id, sent.group_id), code("NOT_FOUND"));

  // The inviter may leave too; with one person left, it ends.
  const ended = f.groups.leave(ada.id, sent.group_id);
  assert.equal(ended.state, "ended");
  assert.equal(ended.ended_reason, "too_few_participants");
  assert.deepEqual(f.log.ended, [{ to: cora.id, payload: { group_id: sent.group_id, reason: "too_few_participants" } }]);
  assert.throws(() => f.groups.get(cora.id, sent.group_id), code("NOT_FOUND"));
});

test("leaving also closes invites that are still waiting", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const [ben, cora] = await f.friendsOf(ada, 2);
  const sent = await f.groups.send(await ada.account(), { user_ids: [ben.id, cora.id] });
  f.groups.accept(ben.id, f.inviteFor(sent, ben));

  f.groups.leave(ben.id, sent.group_id);
  assert.deepEqual(f.log.closed.filter((row) => row.to === cora.id).length, 1);
  assert.throws(() => f.groups.accept(cora.id, f.inviteFor(sent, cora)), code("NOT_FOUND"));
  // Both are free to be in another group.
  await f.groups.send(await ada.account(), { user_ids: [ben.id] });
});

test("each person has their own muted and camera-off state", async (t) => {
  const f = await fixture(t);
  const ada = await f.user("Ada");
  const [ben, cora] = await f.friendsOf(ada, 2);
  const sent = await f.groups.send(await ada.account(), { user_ids: [ben.id, cora.id] });
  f.groups.accept(ben.id, f.inviteFor(sent, ben));
  f.groups.accept(cora.id, f.inviteFor(sent, cora));
  const state = (group: GroupSnapshot) =>
    Object.fromEntries(group.participants.map((row) => [row.user_id, [row.muted, row.camera_off]]));

  assert.deepEqual(state(f.groups.get(ada.id, sent.group_id)), { [ada.id]: [false, false], [ben.id]: [false, false], [cora.id]: [false, false] });

  f.groups.setMedia(ben.id, sent.group_id, { muted: true });
  f.groups.setMedia(cora.id, sent.group_id, { camera_off: true });
  assert.deepEqual(state(f.groups.get(ada.id, sent.group_id)), { [ada.id]: [false, false], [ben.id]: [true, false], [cora.id]: [false, true] });

  // A later change keeps the other half of that person's own state.
  f.groups.setMedia(ben.id, sent.group_id, { camera_off: true });
  assert.deepEqual(state(f.groups.get(ada.id, sent.group_id)), { [ada.id]: [false, false], [ben.id]: [true, true], [cora.id]: [false, true] });

  // The others hear about it; the person who changed it does not.
  const heard = new Set(f.log.media.filter((row) => row.payload.user_id === ben.id).map((row) => row.to));
  assert.deepEqual([...heard].sort(), [ada.id, cora.id].sort());
  assert.deepEqual(f.log.media[0], { to: ada.id, payload: { group_id: sent.group_id, user_id: ben.id, muted: true, camera_off: false } });

  assert.throws(() => f.groups.setMedia(ben.id, sent.group_id, { muted: "yes" as unknown as boolean }), code("VALIDATION_ERROR"));
  const outsider = await f.user("Outsider");
  assert.throws(() => f.groups.setMedia(outsider.id, sent.group_id, { muted: true }), code("NOT_FOUND"));
});
