import assert from "node:assert/strict";
import test from "node:test";
import { createBlockDirectory } from "../src/repositories/block.repository";
import { createMatchRepository } from "../src/repositories/match.repository";
import { createQueueRepository, type QueueCandidate } from "../src/repositories/queue.repository";
import { createMatchmakingService } from "../src/services/matchmaking.service";
import { displayedReputation } from "../src/services/reputation.service";

function candidate(user: string, native: string, targets: string[], minutesWaiting = 2): QueueCandidate {
  return {
    id: `entry-${user}`,
    user_id: user,
    connection_id: `socket-${user}`,
    target_languages: targets,
    joined_at: new Date(Date.now() - minutesWaiting * 60_000).toISOString(),
    weight: 75,
    profile: { reputation: 4, display_name: user, username: user, native_language: native, proficient: [], targets },
  };
}

test("one-way and unrelated language pairs stay queued beyond a minute and a day", () => {
  for (const minutesWaiting of [2, 1441]) {
    const queue = createQueueRepository();
    const matches = createMatchRepository();
    const matchmaking = createMatchmakingService(queue, matches);
    const first = candidate("Ada", "en", ["fr"], minutesWaiting);
    const second = candidate("Bea", "fr", ["es"], minutesWaiting);
    const unrelated = candidate("Cora", "de", ["it"], minutesWaiting);
    for (const person of [first, second, unrelated]) assert.equal(queue.add(person), true);
    assert.deepEqual(matchmaking.match(), []);
    assert.deepEqual(matchmaking.match(), []);
    assert.equal(queue.list().length, 3);
    assert.equal(matches.get("Ada"), null);
    assert.equal(matches.get("Bea"), null);
    assert.equal(matches.get("Cora"), null);
  }
});

function poolCandidate(user: string, weight: number, native: string, minutesWaiting = 2): QueueCandidate {
  const entry = candidate(user, native, [native === "en" ? "fr" : "en"], minutesWaiting);
  entry.weight = weight;
  entry.profile.reputation = displayedReputation(weight);
  return entry;
}

test("same-pool matching takes priority over an older adjacent-pool candidate", () => {
  const queue = createQueueRepository();
  const matches = createMatchRepository();
  queue.add(poolCandidate("Good", 90, "en", 5));
  queue.add(poolCandidate("NeutralA", 75, "fr", 4));
  queue.add(poolCandidate("NeutralB", 75, "en", 0));
  const created = createMatchmakingService(queue, matches).match();
  assert.deepEqual(created[0].participants.map(person => person.user_id), ["NeutralA", "NeutralB"]);
  assert.equal(queue.get("Good")?.user_id, "Good");
});

test("neutral chooses good before bad even when bad has waited longer", () => {
  const queue = createQueueRepository();
  const matches = createMatchRepository();
  queue.add(poolCandidate("Bad", 60, "fr", 5));
  queue.add(poolCandidate("Neutral", 75, "en", 4));
  queue.add(poolCandidate("Good", 90, "fr", 3));
  const created = createMatchmakingService(queue, matches).match();
  assert.deepEqual(created[0].participants.map(person => person.user_id), ["Neutral", "Good"]);
  assert.equal(queue.get("Bad")?.user_id, "Bad");
});

test("bad matches bad immediately without waiting for adjacent pools", () => {
  const queue = createQueueRepository();
  const matches = createMatchRepository();
  queue.add(poolCandidate("BadA", 20, "en", 0));
  queue.add(poolCandidate("BadB", 64, "fr", 0));
  assert.equal(createMatchmakingService(queue, matches).match().length, 1);
});

test("FIFO skips incompatible people and reserves the oldest compatible pair only once", () => {
  const queue = createQueueRepository();
  const matches = createMatchRepository();
  const matchmaking = createMatchmakingService(queue, matches);
  const incompatible = candidate("Older", "ja", ["ko"], 5);
  const first = candidate("Ada", "en", ["fr"], 4);
  const second = candidate("Bea", "en", ["fr"], 3);
  const arrival = candidate("Cora", "fr", ["en"], 0);
  for (const person of [incompatible, first, second, arrival]) assert.equal(queue.add(person), true);
  const created = matchmaking.match();
  assert.equal(created.length, 1);
  assert.deepEqual(created[0].participants.map(person => person.user_id), ["Ada", "Cora"]);
  assert.deepEqual(queue.list().map(person => person.user_id), ["Older", "Bea"]);
  assert.equal(matches.get("Ada")?.id, matches.get("Cora")?.id);
  assert.equal(matches.hasActiveMatch("Ada", "Cora"), true);
  assert.equal(matches.hasActiveMatch("Ada", "Bea"), false);
  assert.deepEqual(matchmaking.match(), []);
});

test("either direction of a block keeps that pair unmatched and leaves everyone else eligible", () => {
  for (const [blocker, blockedId] of [["Ada", "Bea"], ["Bea", "Ada"]] as const) {
    const queue = createQueueRepository();
    const matches = createMatchRepository();
    const directory = createBlockDirectory();
    directory.remember(blocker, blockedId);
    const matchmaking = createMatchmakingService(queue, matches, directory.isBlocked);
    const ada = candidate("Ada", "en", ["fr"], 4);
    const bea = candidate("Bea", "fr", ["en"], 3);
    const cora = candidate("Cora", "fr", ["en"], 0);
    for (const person of [ada, bea, cora]) assert.equal(queue.add(person), true);
    const created = matchmaking.match();
    assert.equal(created.length, 1);
    assert.deepEqual(created[0].participants.map(person => person.user_id).sort(), ["Ada", "Cora"]);
    assert.deepEqual(queue.list().map(person => person.user_id), ["Bea"]);
    assert.equal(matches.get("Ada")?.participants.some(person => person.user_id === "Bea"), false);
  }
});
