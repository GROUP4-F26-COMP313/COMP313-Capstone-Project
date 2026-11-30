import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { Pool } from "pg";
import { createPostgresRepository } from "../src/repositories/postgres";
import { createPostgresReviewRepository } from "../src/repositories/review.repository";
import { createPostgresCallSessionRepository } from "../src/repositories/callSession.repository";
import { createCallSessionService } from "../src/services/callSession.service";

const databaseUrl = process.env.REPUTATION_TEST_DATABASE_URL;

test("PostgreSQL preserves existing scores, applies defaults and atomically gates every score writer", { skip: !databaseUrl }, async () => {
  const url = new URL(databaseUrl!);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname), "This integration test only accepts a local PostgreSQL server.");
  const schema = `reputation_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: databaseUrl });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}` });
  try {
    const sql = path.resolve("apps/server/sql");
    for (const file of readdirSync(sql).filter(name => /^\d{3}_[a-z0-9_]+\.sql$/.test(name) && name !== "020_reputation_matchmaking.sql").sort()) {
      await pool.query(readFileSync(path.join(sql, file), "utf8"));
    }
    const accounts = createPostgresRepository(pool);
    const account = (name: string) => accounts.createUserWithShell({ email: `${name}@example.test`, username: name, passwordHash: null, googleSubject: null, displayName: name });
    const existing = await account("Existing");
    await pool.query("UPDATE profiles SET weight = 70 WHERE user_id = $1", [existing.user.id]);
    const migration = readFileSync(path.join(sql, "020_reputation_matchmaking.sql"), "utf8");
    await pool.query(migration);
    await pool.query(migration);
    assert.equal((await accounts.getByUserId(existing.user.id))?.profile.weight, 70);
    const fresh = await account("Fresh");
    assert.equal(fresh.profile.weight, 75);
    const defaultId = randomUUID();
    await pool.query("INSERT INTO users (id, email, display_name, created_at) VALUES ($1, 'default@example.test', 'Default', now())", [defaultId]);
    await pool.query("INSERT INTO profiles (user_id) VALUES ($1)", [defaultId]);
    assert.equal((await accounts.getByUserId(defaultId))?.profile.weight, 75);
    await Promise.all([accounts.applyWeightDelta(fresh.user.id, -10), accounts.applyWeightDelta(fresh.user.id, -10)]);
    assert.equal((await accounts.getByUserId(fresh.user.id))?.profile.weight, 55);
    await accounts.applyWeightDelta(fresh.user.id, -5);
    assert.equal((await accounts.getByUserId(fresh.user.id))?.profile.warning_gate_open, true);
    await accounts.acceptGuidelines(fresh.user.id, 1);
    await accounts.applyWeightDelta(fresh.user.id, -10);
    assert.equal((await accounts.getByUserId(fresh.user.id))?.profile.warning_gate_open, false);
    await pool.query(migration);
    assert.equal((await accounts.getByUserId(fresh.user.id))?.profile.warning_gate_open, false, "Re-running migrations must not reopen an accepted warning.");
    const subject = await account("Subject");
    const calls = createCallSessionService(createPostgresCallSessionRepository(pool), accounts);
    const start = new Date("2026-11-26T12:00:00Z");
    const session = await calls.start({ kind: "queue", participants: [{ userId: fresh.user.id }, { userId: subject.user.id }] }, start);
    await calls.end(session.id, new Date(start.getTime() + 60_000));
    await createPostgresReviewRepository(pool).save({ sessionId: session.id, reviewerId: fresh.user.id, subjectId: subject.user.id, rating: 0, tags: ["no-show"], delta: -25, goodSessionBonus: false });
    const afterReview = (await accounts.getByUserId(subject.user.id))!;
    assert.equal(afterReview.profile.weight, 50);
    assert.equal(afterReview.profile.warning_gate_open, true);
    assert.equal(afterReview.profile.banned_until, null);
    await accounts.acceptGuidelines(subject.user.id, 1);
    await accounts.applyWeightDelta(subject.user.id, 1000);
    assert.equal((await accounts.getByUserId(subject.user.id))?.profile.weight, 100);
    await accounts.applyWeightDelta(subject.user.id, -1000);
    assert.equal((await accounts.getByUserId(subject.user.id))?.profile.weight, 0);
    assert.equal((await accounts.getQueueEligibility([subject.user.id]))[0].warning_gate_open, true);
    const reported = await account("Reported");
    await accounts.applyWeightDelta(reported.user.id, -23);
    const filed = await accounts.recordMisconductReport(reported.user.id, Date.now(), true);
    assert.equal(filed?.weight, 48);
    assert.equal(filed?.warning_gate_open, true);
    assert.equal((await accounts.getByUserId(reported.user.id))?.profile.warning_gate_open, true);
    const banned = await account("Banned");
    await pool.query("UPDATE profiles SET weight = 20, warning_gate_open = FALSE, banned_until = now() + interval '1 day' WHERE user_id = $1", [banned.user.id]);
    assert.equal((await accounts.getByUserId(banned.user.id))?.profile.warning_gate_open, false, "The reputation trigger preserves an explicit ban action's warning state.");
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});
