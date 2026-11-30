import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { Pool } from "pg";
import { createPostgresRepository } from "../src/repositories/postgres";
import { createPostgresReviewRepository } from "../src/repositories/review.repository";
import { createPostgresReportRepository } from "../src/repositories/report.repository";
import { createPostgresCallSessionRepository } from "../src/repositories/callSession.repository";
import { createCallSessionService } from "../src/services/callSession.service";
import { createReportService } from "../src/services/report.service";

const databaseUrl = process.env.REPUTATION_TEST_DATABASE_URL;
test("PostgreSQL derives live tag counts and isolates paginated subject history", { skip: !databaseUrl }, async () => {
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl!).hostname));
  const schema = "reputation_details_" + randomUUID().replaceAll("-", "");
  const admin = new Pool({ connectionString: databaseUrl });
  await admin.query("CREATE SCHEMA " + schema);
  const pool = new Pool({ connectionString: databaseUrl, options: "-c search_path=" + schema });
  try {
    const sql = path.resolve("apps/server/sql");
    for (const file of readdirSync(sql).filter(name => /^\d+.*\.sql$/.test(name)).sort()) await pool.query(readFileSync(path.join(sql, file), "utf8"));
    await pool.query(readFileSync(path.join(sql, "020_reputation_details.sql"), "utf8"));
    const accounts = createPostgresRepository(pool);
    const user = (name: string) => accounts.createUserWithShell({ email: name + "@details.example", username: name, displayName: name, passwordHash: null, googleSubject: null });
    const [owner, partner, outsider] = await Promise.all([user("Owner"), user("Partner"), user("Outsider")]);
    const calls = createCallSessionService(createPostgresCallSessionRepository(pool), accounts);
    const reviews = createPostgresReviewRepository(pool);
    const reports = createPostgresReportRepository(pool);
    const service = createReportService(reports, accounts);
    async function ended(first: string, second: string) {
      const at = new Date("2026-11-28T12:00:00.000Z");
      const call = await calls.start({ kind: "queue", participants: [{ userId: first }, { userId: second }] }, at);
      return calls.end(call.id, new Date(at.getTime() + 60000));
    }
    const call = await ended(owner.user.id, partner.user.id);
    const review = await reviews.save({ sessionId: call.id, reviewerId: owner.user.id, subjectId: partner.user.id, rating: 5, tags: ["mvp", "no-show"], delta: 0, goodSessionBonus: false });
    const secondCall = await ended(partner.user.id, outsider.user.id);
    await reviews.save({ sessionId: secondCall.id, reviewerId: outsider.user.id, subjectId: partner.user.id, rating: 5, tags: ["mvp"], delta: 0, goodSessionBonus: false });
    assert.deepEqual(await reviews.countTagsForSubject(partner.user.id), [{ tag: "mvp", count: 2 }, { tag: "no-show", count: 1 }]);
    assert.deepEqual(await reviews.countTagsForSubject(owner.user.id), []);
    await reviews.removeTag(review.id, "no-show");
    assert.deepEqual(await reviews.countTagsForSubject(partner.user.id), [{ tag: "mvp", count: 2 }]);
    const ids: string[] = [];
    for (let index = 0; index < 23; index++) {
      const session = await ended(owner.user.id, partner.user.id);
      const consequence = (await accounts.recordMisconductReport(owner.user.id, Date.now(), false))!;
      const report = await reports.open({ id: randomUUID(), sessionId: session.id, subjectId: owner.user.id, reporterId: partner.user.id, createdAt: "2026-11-28T13:00:00.000Z", consequence });
      ids.push(report.id);
    }
    const foreignCall = await ended(partner.user.id, outsider.user.id);
    await reports.open({ id: randomUUID(), sessionId: foreignCall.id, subjectId: outsider.user.id, reporterId: partner.user.id, createdAt: "2026-11-28T14:00:00.000Z", consequence: (await accounts.recordMisconductReport(outsider.user.id, Date.now(), false))! });
    const first = await service.ownHistory(owner.user.id, undefined);
    const second = await service.ownHistory(owner.user.id, first.next_cursor);
    assert.equal(first.misconducts.length, 20);
    assert.equal(second.misconducts.length, 3);
    assert.deepEqual([...first.misconducts, ...second.misconducts].map(row => row.id), ids.sort().reverse());
    assert.equal(second.next_cursor, null);
    assert.deepEqual((await service.ownHistory(partner.user.id, first.next_cursor)).misconducts, []);
    assert.deepEqual(Object.keys(first.misconducts[0]).sort(), ["action", "id", "reported_at", "status"]);
  } finally {
    await pool.end();
    await admin.query('DROP SCHEMA "' + schema + '" CASCADE');
    await admin.end();
  }
});
