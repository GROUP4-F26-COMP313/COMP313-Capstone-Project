
import { test } from "node:test";
import assert from "node:assert/strict";

import { createPresenceService } from "../src/services/presence.service";
import { createPresenceAccessService } from "../src/services/presenceAccess.service";

function fixture(options: {
  friends?: boolean;
  previousPartners?: boolean;
  blocked?: boolean;
} = {}) {
  const presence = createPresenceService();

  const access = createPresenceAccessService({
    presence,
    areFriends: async () => options.friends ?? false,
    haveSharedEndedCall: async () =>
      options.previousPartners ?? false,
    isBlockedBetween: async () => options.blocked ?? false,
  });

  presence.connect("bob", "socket-bob");

  return { presence, access };
}

test("accepted friends can see online status", async () => {
  const { access } = fixture({ friends: true });

  assert.equal(
    await access.getStatus("alice", "bob"),
    "online",
  );
});

test("previous partners can see online status", async () => {
  const { access } = fixture({ previousPartners: true });

  assert.equal(
    await access.getStatus("alice", "bob"),
    "online",
  );
});

test("unrelated users cannot see online status", async () => {
  const { access } = fixture();

  assert.equal(
    await access.getStatus("alice", "bob"),
    "offline",
  );
});

test("blocked friends appear offline", async () => {
  const { access } = fixture({
    friends: true,
    blocked: true,
  });

  assert.equal(
    await access.getStatus("alice", "bob"),
    "offline",
  );
});

test("blocked previous partners appear offline", async () => {
  const { access } = fixture({
    previousPartners: true,
    blocked: true,
  });

  assert.equal(
    await access.getStatus("alice", "bob"),
    "offline",
  );
});

test("authorized friends can see busy status", async () => {
  const { presence, access } = fixture({ friends: true });

  presence.startCall("call-1", ["bob", "charlie"]);

  assert.equal(
    await access.getStatus("alice", "bob"),
    "busy",
  );
});

test("blocked users cannot see busy status", async () => {
  const { presence, access } = fixture({
    friends: true,
    blocked: true,
  });

  presence.startCall("call-1", ["bob", "charlie"]);

  assert.equal(
    await access.getStatus("alice", "bob"),
    "offline",
  );
});

test("disconnected friends appear offline", async () => {
  const { presence, access } = fixture({ friends: true });

  presence.disconnect("socket-bob");

  assert.equal(
    await access.getStatus("alice", "bob"),
    "offline",
  );
});

test("self lookup returns offline", async () => {
  const { access } = fixture({ friends: true });

  assert.equal(
    await access.getStatus("bob", "bob"),
    "offline",
  );
});

test("blocking during relationship lookup hides status", async () => {
  const presence = createPresenceService();
  presence.connect("bob", "socket-bob");

  let blocked = false;

  const access = createPresenceAccessService({
    presence,
    areFriends: async () => {
      blocked = true;
      return true;
    },
    haveSharedEndedCall: async () => false,
    isBlockedBetween: async () => blocked,
  });

  assert.equal(
    await access.getStatus("alice", "bob"),
    "offline",
  );
});
