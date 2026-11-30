import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createMemoryRepository } from "../src/repositories/memory";
import { createBlockDirectory } from "../src/repositories/block.repository";
import { createMatchRepository } from "../src/repositories/match.repository";
import { createQueueRepository } from "../src/repositories/queue.repository";
import { createQueueService } from "../src/services/queue.service";

class Clock {
  time = Date.parse("2026-11-26T12:00:00Z");
  timers = new Set<{ at: number; callback: () => void }>();
  now = () => this.time;
  schedule = (callback: () => void, delay: number) => {
    const task = { at: this.time + delay, callback };
    this.timers.add(task);
    return () => { this.timers.delete(task); };
  };
  async advance(ms: number) {
    const end = this.time + ms;
    while (true) {
      const next = [...this.timers].sort((a, b) => a.at - b.at)[0];
      if (!next || next.at > end) break;
      this.time = next.at;
      this.timers.delete(next);
      next.callback();
      await new Promise<void>(resolve => setImmediate(resolve));
    }
    this.time = end;
  }
}

function fixture(t: TestContext, isBlocked?: (first: string, second: string) => boolean) {
  const clock = new Clock();
  const accounts = createMemoryRepository();
  const entries = createQueueRepository();
  const matches = createMatchRepository();
  const queue = createQueueService(entries, matches, { accounts, now: clock.now, schedule: clock.schedule, isBlocked });
  t.after(() => queue.close());
  async function person(name: string, weight: number, native: "en" | "fr" = "en") {
    const user = accounts.seedUser({ email: `${name}@example.com`, username: name, role: "learner" });
    await accounts.saveProfile(user.id, { native_language: native, introduction: "", proficient: [], targets: [native === "en" ? "fr" : "en"] });
    await accounts.applyWeightDelta(user.id, weight - 75);
    await accounts.acceptGuidelines(user.id, 1);
    queue.connect(user.id, user.id, user.id);
    return user.id;
  }
  async function join(id: string) {
    const account = (await accounts.getByUserId(id))!;
    await queue.join(account, id, account.profile.targets);
  }
  return { clock, accounts, entries, matches, queue, person, join };
}

test("timer matches adjacent pools only after BOTH wait 30 seconds, without a new arrival", async t => {
  const f = fixture(t);
  const good = await f.person("Good", 80);
  const neutral = await f.person("Neutral", 79, "fr");
  await f.join(good);
  await f.clock.advance(10_000);
  await f.join(neutral);
  await f.clock.advance(29_999);
  assert.equal(f.queue.getState(good).status, "waiting");
  await f.clock.advance(1);
  assert.equal(f.queue.getState(good).status, "matched");
  const state = f.queue.getState(neutral);
  assert.equal(state.status, "matched");
  assert.equal(JSON.stringify(state).includes('"weight"'), false);
  assert.equal(f.matches.get(good)?.id, f.matches.get(neutral)?.id);
  assert.equal(f.clock.timers.size, 0);
});

test("bad and good never mix even after a day", async t => {
  const f = fixture(t);
  const good = await f.person("Good", 100);
  const bad = await f.person("Bad", 64, "fr");
  await f.join(good);
  await f.join(bad);
  f.clock.time += 86_400_000;
  await f.queue.refresh();
  assert.equal(f.queue.getState(good).status, "waiting");
  assert.equal(f.queue.getState(bad).status, "waiting");
});

test("adjacent-pool fallback skips a blocked partner and matches an eligible alternative", async t => {
  const blocks = createBlockDirectory();
  const f = fixture(t, blocks.isBlocked);
  const good = await f.person("Good", 90);
  const blocked = await f.person("Blocked", 75, "fr");
  const alternative = await f.person("Alternative", 75, "fr");
  blocks.remember(blocked, good);
  await f.join(good);
  await f.join(blocked);
  await f.join(alternative);
  await f.clock.advance(30_000);
  assert.equal(f.matches.get(good)?.participants.some(person => person.user_id === alternative), true);
  assert.equal(f.queue.getState(blocked).status, "waiting");
});

test("neutral and bad match after 30 seconds and leaving resets the waiting period", async t => {
  const f = fixture(t);
  const neutral = await f.person("Neutral", 65);
  const bad = await f.person("Bad", 64, "fr");
  await f.join(neutral);
  await f.join(bad);
  await f.clock.advance(29_000);
  f.queue.leave(bad, bad);
  await f.join(bad);
  await f.clock.advance(29_999);
  assert.equal(f.queue.getState(bad).status, "waiting");
  await f.clock.advance(1);
  assert.equal(f.queue.getState(bad).status, "matched");
});

test("a score change in the queue is re-read before pairing, not kept as a stale pool", async t => {
  const f = fixture(t);
  const good = await f.person("Good", 80);
  const neutral = await f.person("Neutral", 75, "fr");
  await f.join(good);
  await f.accounts.applyWeightDelta(good, -16);
  await f.join(neutral);
  await f.clock.advance(30_000);
  assert.equal(f.queue.getState(good).status, "matched");
  const state = f.queue.getState(neutral);
  assert.ok(state.status === "matched");
  assert.equal(state.match.partner.reputation, 3);
});

test("warnings remove waiting users, block rejoin, and require one acceptance", async t => {
  const f = fixture(t);
  const user = await f.person("Warning", 51);
  const restrictions: string[] = [];
  f.queue.events.on("restricted", (_id, reason) => restrictions.push(reason.error_code));
  await f.join(user);
  await f.accounts.applyWeightDelta(user, -1);
  await f.clock.advance(1000);
  assert.equal(f.queue.getState(user).status, "idle");
  assert.deepEqual(restrictions, ["GUIDELINES_REQUIRED"]);
  await assert.rejects(f.join(user), /accept the community guidelines again/);
  await f.accounts.acceptGuidelines(user, 1);
  await f.join(user);
  assert.equal(f.queue.getState(user).status, "waiting");
  await f.accounts.applyWeightDelta(user, -10);
  await f.clock.advance(1000);
  assert.equal(f.queue.getState(user).status, "waiting");
});

test("concurrent joins reserve each user once and a closed queue clears its timers", async t => {
  const f = fixture(t);
  const a = await f.person("A", 75);
  const b = await f.person("B", 75, "fr");
  const c = await f.person("C", 75, "fr");
  await Promise.all([f.join(a), f.join(b), f.join(c)]);
  assert.equal(f.matches.get(a)?.participants[1].user_id, b);
  assert.equal(f.queue.getState(c).status, "waiting");
  await assert.rejects(f.join(a), /already matched/);
  f.queue.close();
  assert.equal(f.clock.timers.size, 0);
});
