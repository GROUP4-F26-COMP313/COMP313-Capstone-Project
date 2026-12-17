import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { createApp } from "../src/app";
import { createMemoryRepository } from "../src/repositories/memory";
import { createMemoryCallSessionRepository } from "../src/repositories/callSession.repository";
import { createMemoryReportRepository } from "../src/repositories/report.repository";
import { createMemoryReviewRepository } from "../src/repositories/review.repository";
import { createCallSessionService } from "../src/services/callSession.service";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

async function fixture(t: TestContext) {
  const accounts = createMemoryRepository();
  const user = (name: string) => accounts.seedUser({ username: name, email: name + "@private.example", role: "learner" });
  const owner = user("Owner"), partner = user("Partner"), outsider = user("Outsider");
  const callRows = createMemoryCallSessionRepository();
  const calls = createCallSessionService(callRows, accounts);
  const reviews = createMemoryReviewRepository(accounts);
  const reports = createMemoryReportRepository();
  const secret = "reputation-details-tests-only";
  const app = createApp({ repository: accounts, callSessions: callRows, reviews, reports, sessionSecret: secret, verifyIdToken: async () => { throw new Error("Unused"); } });
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const get = (id: string | null, path: string) => fetch(base + path, { headers: id ? { Cookie: COOKIE_NAME + "=" + signSession(id, null, secret) } : {} });
  async function ended(first = owner.id, second = partner.id) {
    const start = new Date("2026-11-28T12:00:00.000Z");
    const call = await calls.start({ kind: "queue", participants: [{ userId: first }, { userId: second }] }, start);
    return calls.end(call.id, new Date(start.getTime() + 60_000));
  }
  async function report(subjectId: string, reporterId: string, status: "open" | "confirmed" | "dismissed" | "abusive", at: string) {
    const call = await ended(subjectId, reporterId);
    const consequence = (await accounts.recordMisconductReport(subjectId, Date.parse(at), false))!;
    const row = await reports.open({ id: randomUUID(), sessionId: call.id, reporterId, subjectId, createdAt: at, consequence });
    if (status !== "open") await reports.decide(row.id, status);
    return row;
  }
  return { accounts, owner, partner, outsider, reviews, reports, get, ended, report };
}

test("partner cards aggregate both tag types without exposing reviewers; removed tags disappear", async t => {
  const f = await fixture(t);
  const first = await f.ended();
  const second = await f.ended(f.partner.id, f.outsider.id);
  const review = await f.reviews.save({ sessionId: first.id, reviewerId: f.owner.id, subjectId: f.partner.id, rating: 5, tags: ["good-partner", "mvp", "no-show"], delta: 0, goodSessionBonus: false });
  await f.reviews.save({ sessionId: second.id, reviewerId: f.outsider.id, subjectId: f.partner.id, rating: 5, tags: ["good-partner"], delta: 0, goodSessionBonus: false });
  const response = await f.get(f.owner.id, "/partners/Partner/profile");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json() as { feedback_tags: Array<{ tag: string; count: number; sentiment: string }> };
  assert.deepEqual(body.feedback_tags, [
    { tag: "good-partner", count: 2, sentiment: "positive" },
    { tag: "mvp", count: 1, sentiment: "positive" },
    { tag: "no-show", count: 1, sentiment: "negative" },
  ]);
  const raw = JSON.stringify(body);
  for (const privateValue of [f.owner.id, f.outsider.id, "@private.example", "reviewer_id", "reason", "weight"]) assert.equal(raw.includes(privateValue), false);
  await f.reviews.removeTag(review.id, "no-show");
  const refreshed = await (await f.get(f.owner.id, "/partners/Partner/profile")).json() as typeof body;
  assert.equal(refreshed.feedback_tags.some(tag => tag.tag === "no-show"), false);
  assert.equal((await f.get(null, "/partners/Partner/profile")).status, 401);
});

test("tag summaries do not bypass the existing partner-card authorization", async t => {
  const f = await fixture(t);
  assert.equal((await f.get(f.outsider.id, "/partners/Partner/profile")).status, 403);
  assert.equal((await f.get(f.owner.id, "/partners/Owner/profile")).status, 403);
});

test("private history contains only the signed-in subject, including when warned or suspended", async t => {
  const f = await fixture(t);
  const own = await f.report(f.owner.id, f.partner.id, "confirmed", "2026-11-28T13:00:00.000Z");
  await f.report(f.outsider.id, f.owner.id, "open", "2026-11-28T14:00:00.000Z");
  const response = await f.get(f.owner.id, "/profile/misconducts?user_id=" + f.outsider.id);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json() as { misconducts: Array<Record<string, unknown>>; next_cursor: string | null };
  assert.equal(body.misconducts.length, 1);
  assert.equal(body.misconducts[0].id, own.id);
  assert.deepEqual(Object.keys(body.misconducts[0]).sort(), ["action", "id", "reported_at", "status"]);
  for (const privateValue of [f.partner.id, f.outsider.id, "reporter_id", "subject_id", "session_id", "weight", "clip", "transcript", "object_key"]) assert.equal(JSON.stringify(body).includes(privateValue), false);
  assert.equal((await f.get(null, "/profile/misconducts")).status, 401);
  assert.equal((await f.get(f.partner.id, "/profile/misconducts/" + own.id)).status, 404);
  await f.accounts.applyWeightDelta(f.owner.id, -100);
  await f.accounts.recordMisconductReport(f.owner.id, Date.now(), false);
  assert.ok((await f.accounts.getByUserId(f.owner.id))?.profile.banned_until);
  const afterWarning = await f.get(f.owner.id, "/profile/misconducts");
  assert.equal(afterWarning.status, 200);
});

test("history pagination is stable for equal timestamps and cannot expose another account", async t => {
  const f = await fixture(t);
  const ids: string[] = [];
  for (let index = 0; index < 23; index++) ids.push((await f.report(f.owner.id, f.partner.id, index % 2 ? "dismissed" : "open", "2026-11-28T13:00:00.000Z")).id);
  await f.report(f.outsider.id, f.partner.id, "confirmed", "2026-11-28T15:00:00.000Z");
  const first = await (await f.get(f.owner.id, "/profile/misconducts")).json() as { misconducts: Array<{ id: string; action: unknown }>; next_cursor: string };
  assert.equal(first.misconducts.length, 20);
  assert.ok(first.next_cursor);
  assert.ok(first.misconducts.every(row => row.action === null));
  const second = await (await f.get(f.owner.id, "/profile/misconducts?cursor=" + first.next_cursor)).json() as typeof first;
  assert.equal(second.misconducts.length, 3);
  assert.equal(second.next_cursor, null);
  assert.deepEqual([...first.misconducts, ...second.misconducts].map(row => row.id), ids.sort().reverse());
  const foreign = await (await f.get(f.partner.id, "/profile/misconducts?cursor=" + first.next_cursor)).json() as typeof first;
  assert.deepEqual(foreign.misconducts, []);
  for (const cursor of ["invalid!", Buffer.from("{}").toString("base64url"), "a".repeat(513)]) {
    assert.equal((await f.get(f.owner.id, "/profile/misconducts?cursor=" + cursor)).status, 422);
  }
});
