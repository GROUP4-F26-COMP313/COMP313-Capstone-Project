import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryRepository } from "../src/repositories/memory";
import { createReputationService, displayedReputation, reputationPool } from "../src/services/reputation.service";
import { editableProfile, sessionBody } from "../src/utils/accountResponse";

test("pool boundaries and half-star reputation use the agreed rules", () => {
  for (const [weight, pool] of [[0, "bad"], [50, "bad"], [64, "bad"], [65, "neutral"], [75, "neutral"], [79, "neutral"], [80, "good"], [100, "good"]] as const) {
    assert.equal(reputationPool(weight), pool);
  }
  for (const [weight, displayed] of [[0, 0], [70, 3.5], [74, 3.5], [75, 4], [100, 5]]) assert.equal(displayedReputation(weight), displayed);
});

test("new accounts start at 75, public responses hide weight, and profile editing cannot change it", async () => {
  const accounts = createMemoryRepository();
  const user = accounts.seedUser({ email: "rep@example.com", username: "Reputation", role: "learner" });
  const before = (await accounts.getByUserId(user.id))!;
  assert.equal(before.profile.weight, 75);
  assert.equal(editableProfile(before).reputation, 4);
  assert.equal(sessionBody(before).profile.reputation, 4);
  assert.equal(JSON.stringify(sessionBody(before)).includes('"weight"'), false);
  await accounts.saveProfile(user.id, { native_language: "en", introduction: "", proficient: [], targets: ["fr"], weight: 100 } as never);
  assert.equal((await accounts.getByUserId(user.id))?.profile.weight, 75);
});

test("a warning persists until acceptance, stays cleared below 50, and reopens on a new crossing", async () => {
  const accounts = createMemoryRepository();
  const user = accounts.seedUser({ email: "warn@example.com", role: "learner" });
  const reputation = createReputationService(accounts);
  await accounts.acceptGuidelines(user.id, 1);
  await reputation.adjustWeight(user.id, -24);
  assert.equal((await accounts.getByUserId(user.id))?.profile.warning_gate_open, false);
  let account = await reputation.adjustWeight(user.id, -1);
  assert.equal(account.profile.weight, 50);
  assert.equal(account.profile.warning_gate_open, true);
  assert.equal(editableProfile(account).guidelines_accepted, false);
  await accounts.acceptGuidelines(user.id, 1);
  account = await reputation.adjustWeight(user.id, -10);
  assert.equal(account.profile.warning_gate_open, false);
  assert.equal(editableProfile(account).guidelines_accepted, true);
  await reputation.adjustWeight(user.id, 20);
  account = await reputation.adjustWeight(user.id, -30);
  assert.equal(account.profile.warning_gate_open, true);
  assert.equal(account.profile.banned_until, null);
  assert.equal(account.profile.consecutive_misconduct_reports, 0);
});

test("score adjustments clamp, preserve other features, and reject non-integer changes", async () => {
  const accounts = createMemoryRepository();
  const user = accounts.seedUser({ email: "clamp@example.com", role: "learner" });
  let changes = 0;
  const reputation = createReputationService(accounts, async () => { changes++; });
  await Promise.all([reputation.adjustWeight(user.id, -10), reputation.adjustWeight(user.id, -10)]);
  assert.equal((await accounts.getByUserId(user.id))?.profile.weight, 55);
  assert.equal((await reputation.adjustWeight(user.id, -1000)).profile.weight, 0);
  assert.equal((await reputation.adjustWeight(user.id, 1000)).profile.weight, 100);
  assert.equal(changes, 4);
  for (const delta of [NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER + 1]) await assert.rejects(reputation.adjustWeight(user.id, delta), /integer/);
  await assert.rejects(reputation.adjustWeight("missing", 1), /not found/);
});

test("a failed refresh after a committed adjustment does not turn it into a retryable failure", async () => {
  const accounts = createMemoryRepository();
  const user = accounts.seedUser({ email: "refresh@example.com", role: "learner" });
  const reputation = createReputationService(accounts, async () => { throw new Error("Refresh unavailable"); });
  const saved = await reputation.adjustWeight(user.id, -25);
  assert.equal(saved.profile.weight, 50);
  assert.equal((await accounts.getByUserId(user.id))?.profile.weight, 50);
});

test("the existing report writer opens the reputation warning when its adjustment crosses 50", async () => {
  const accounts = createMemoryRepository();
  const user = accounts.seedUser({ email: "report-crossing@example.com", role: "learner" });
  await accounts.applyWeightDelta(user.id, -23);
  const filed = await accounts.recordMisconductReport(user.id, Date.now(), true);
  assert.equal(filed?.weight, 48);
  assert.equal(filed?.warning_gate_open, true);
  assert.equal((await accounts.getByUserId(user.id))?.profile.warning_gate_open, true);
});
