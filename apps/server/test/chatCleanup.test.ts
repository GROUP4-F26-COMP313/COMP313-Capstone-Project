import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { CHAT_CLEANUP_INTERVAL_MS, startChatCleanup } from "../src/services/chatCleanup.service";

async function eventually(check: () => boolean) {
  const deadline = Date.now() + 3000;
  while (!check()) {
    assert.ok(Date.now() < deadline, "Expected cleanup run did not occur.");
    await delay(5);
  }
}

test("cleanup starts immediately, repeats, and stops when requested", async (t) => {
  assert.equal(CHAT_CLEANUP_INTERVAL_MS, 60_000);
  let calls = 0;
  const stop = startChatCleanup(async () => { calls++; return 0; }, 20);
  t.after(stop);
  assert.equal(calls, 1);
  await eventually(() => calls >= 3);
  stop();
  const stoppedAt = calls;
  await delay(70);
  assert.equal(calls, stoppedAt);
});

test("cleanup does not overlap a pending database operation", async (t) => {
  let calls = 0;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const stop = startChatCleanup(async () => {
    calls++;
    if (calls === 1) await pending;
    return 0;
  }, 10);
  t.after(() => { stop(); release(); });
  assert.equal(calls, 1);
  await delay(60);
  assert.equal(calls, 1);
  release();
  await eventually(() => calls >= 2);
});

test("cleanup retries after a temporary database failure", async (t) => {
  let calls = 0;
  const stop = startChatCleanup(async () => {
    calls++;
    if (calls === 1) throw new Error("Simulated temporary database failure");
    return 0;
  }, 20);
  t.after(stop);
  await eventually(() => calls >= 2);
});
