
import assert from "node:assert/strict";
import test from "node:test";
import { createPresenceService } from "../src/services/presence.service";

test("unknown users are offline", () => {
  const presence = createPresenceService();
  assert.equal(presence.getStatus("alice"), "offline");
});

test("connected users are online", () => {
  const presence = createPresenceService();
  presence.connect("alice", "socket-1");
  assert.equal(presence.getStatus("alice"), "online");
});

test("disconnecting the last socket makes a user offline", () => {
  const presence = createPresenceService();
  presence.connect("alice", "socket-1");
  presence.disconnect("socket-1");
  assert.equal(presence.getStatus("alice"), "offline");
});

test("multiple tabs preserve online status", () => {
  const presence = createPresenceService();
  presence.connect("alice", "socket-1");
  presence.connect("alice", "socket-2");

  presence.disconnect("socket-1");
  assert.equal(presence.getStatus("alice"), "online");

  presence.disconnect("socket-2");
  assert.equal(presence.getStatus("alice"), "offline");
});

test("connected call participants are busy", () => {
  const presence = createPresenceService();
  presence.connect("alice", "socket-1");
  presence.connect("bob", "socket-2");

  presence.startCall("match-1", ["alice", "bob"]);

  assert.equal(presence.getStatus("alice"), "busy");
  assert.equal(presence.getStatus("bob"), "busy");
});

test("ending a call restores online status", () => {
  const presence = createPresenceService();
  presence.connect("alice", "socket-1");
  presence.startCall("match-1", ["alice"]);
  presence.endCall("match-1", ["alice"]);

  assert.equal(presence.getStatus("alice"), "online");
});

test("disconnected call participants appear offline", () => {
  const presence = createPresenceService();
  presence.connect("alice", "socket-1");
  presence.startCall("match-1", ["alice"]);
  presence.disconnect("socket-1");

  assert.equal(presence.getStatus("alice"), "offline");
});

test("reconnecting during an active call restores busy status", () => {
  const presence = createPresenceService();
  presence.connect("alice", "socket-1");
  presence.startCall("match-1", ["alice"]);
  presence.disconnect("socket-1");
  presence.connect("alice", "socket-2");

  assert.equal(presence.getStatus("alice"), "busy");
});

test("duplicate connections do not inflate presence", () => {
  const presence = createPresenceService();
  presence.connect("alice", "socket-1");
  presence.connect("alice", "socket-1");
  presence.disconnect("socket-1");

  assert.equal(presence.getStatus("alice"), "offline");
});

test("an old call ending does not clear a newer call", () => {
  const presence = createPresenceService();
  presence.connect("alice", "socket-1");

  presence.startCall("match-1", ["alice"]);
  presence.startCall("match-2", ["alice"]);
  presence.endCall("match-1", ["alice"]);

  assert.equal(presence.getStatus("alice"), "busy");
});

test("closing presence clears all tracked state", () => {
  const presence = createPresenceService();
  presence.connect("alice", "socket-1");
  presence.startCall("match-1", ["alice"]);
  presence.close();

  assert.equal(presence.getStatus("alice"), "offline");
});
