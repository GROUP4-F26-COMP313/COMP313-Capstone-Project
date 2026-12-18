import assert from "node:assert/strict";
import test from "node:test";
import type { GroupSignalIn, GroupSignalPayload } from "./groupCall";
import { createGroupSignalInbox } from "./groupSignalInbox";

const signal = (groupId: string, payload: GroupSignalPayload): GroupSignalIn => ({ group_id: groupId, from_user_id: "peer", payload });
const offer = (groupId = "group") => signal(groupId, { type: "offer", sdp: "offer" });
const candidate = (index: number, groupId = "group") => signal(groupId, {
  type: "candidate", candidate: { candidate: String(index), sdpMid: "0", sdpMLineIndex: 0, usernameFragment: null },
});

test("offers and candidates arriving before the call mounts are replayed in order", () => {
  const inbox = createGroupSignalInbox();
  const early = [offer(), candidate(1), candidate(2)];
  early.forEach(inbox.receive);
  const received: GroupSignalIn[] = [];
  inbox.subscribe("group", data => received.push(data));
  inbox.receive(candidate(3));
  assert.deepEqual(received, [...early, candidate(3)]);
});

test("waiting for media does not consume signals, and an active consumer receives them once", () => {
  const inbox = createGroupSignalInbox();
  inbox.receive(offer());
  // A cancelled setup has not subscribed, so its replacement can still answer.
  const first: GroupSignalIn[] = [];
  const stop = inbox.subscribe("group", data => first.push(data));
  assert.deepEqual(first, [offer()]);
  stop();
  inbox.receive(candidate(1));
  const next: GroupSignalIn[] = [];
  inbox.subscribe("group", data => next.push(data));
  assert.deepEqual(first, [offer()]);
  assert.deepEqual(next, [candidate(1)]);
});

test("one group's pending messages cannot reach another group", () => {
  const inbox = createGroupSignalInbox();
  inbox.receive(offer("first"));
  inbox.receive(candidate(1, "second"));
  const received: GroupSignalIn[] = [];
  inbox.subscribe("second", data => received.push(data));
  assert.deepEqual(received, [candidate(1, "second")]);
  inbox.clear("first");
  inbox.subscribe("first", () => assert.fail("Ended group signals were retained"));
});

test("candidate flooding is bounded and preserves the negotiation offer", () => {
  const inbox = createGroupSignalInbox();
  inbox.receive(offer());
  for (let index = 0; index < 400; index++) inbox.receive(candidate(index));
  const received: GroupSignalIn[] = [];
  inbox.subscribe("group", data => received.push(data));
  assert.equal(received.length, 256);
  assert.deepEqual(received[0], offer());
  assert.deepEqual(received.at(-1), candidate(399));
});

test("old group backlogs are bounded and old cleanup cannot remove a newer consumer", () => {
  const inbox = createGroupSignalInbox();
  for (const groupId of ["old", "second", "current"]) inbox.receive(offer(groupId));
  inbox.subscribe("old", () => assert.fail("Unbounded old group backlog"));
  const stopOld = inbox.subscribe("current", () => {});
  const received: GroupSignalIn[] = [];
  inbox.subscribe("current", data => received.push(data));
  stopOld();
  inbox.receive(candidate(1, "current"));
  assert.deepEqual(received, [candidate(1, "current")]);
});

test("disposing the invite panel clears pending data and live consumers", () => {
  const inbox = createGroupSignalInbox();
  inbox.receive(offer());
  inbox.subscribe("other", () => assert.fail("Disposed consumer was invoked"));
  inbox.dispose();
  inbox.subscribe("group", () => assert.fail("Disposed backlog was replayed"));
  inbox.receive(offer("other"));
});
