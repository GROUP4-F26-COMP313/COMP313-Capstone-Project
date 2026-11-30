import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createApp } from "../src/app";
import { createMemoryCallSessionRepository } from "../src/repositories/callSession.repository";
import { createMemoryRepository } from "../src/repositories/memory";
import { createMemoryRecordingRepository } from "../src/repositories/recording.repository";
import { createMemoryReportRepository } from "../src/repositories/report.repository";
import { createMemoryReviewRepository } from "../src/repositories/review.repository";
import { createCallSessionService } from "../src/services/callSession.service";
import type { RecordingStorage } from "../src/services/recordingStorage";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

const SECRET = "call-report-test-secret";
const START = Date.parse("2026-10-23T15:00:00.000Z");
const clipFile = readFileSync(join(__dirname, "fixtures", "recording.webm"));

async function fixture(t: TestContext, transcribe?: (reportId: string, objectKey: string) => Promise<string>) {
  const accounts = createMemoryRepository();
  const callSessions = createMemoryCallSessionRepository();
  const calls = createCallSessionService(callSessions, accounts);
  const reviews = createMemoryReviewRepository(accounts);
  const reports = createMemoryReportRepository();
  const uploaded: string[] = [];
  const storage: RecordingStorage = {
    async put(key) { uploaded.push(key); },
    async remove() {},
    async playbackUrl() { return "https://private.example.test/signed"; },
  };
  const app = createApp({
    repository: accounts,
    callSessions,
    reviews,
    reports,
    sessionSecret: SECRET,
    recording: { repository: createMemoryRecordingRepository(), storage },
    transcribeReport: transcribe,
    verifyIdToken: async () => {
      throw new Error("Google sign-in is not used in call report tests.");
    },
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  }));

  function user(name: string, role: "learner" | "admin" = "learner") {
    const row = accounts.seedUser({
      email: `${name.toLowerCase()}@example.com`,
      username: name,
      role,
    });
    return { id: row.id, cookie: signSession(row.id, null, SECRET) };
  }

  async function endedCall(a: string, b: string, seconds = 60, startedAt = START) {
    const session = await calls.start({
      kind: "queue",
      participants: [
        { userId: a, queuedAt: new Date(startedAt - 40_000).toISOString() },
        { userId: b, queuedAt: new Date(startedAt - 10_000).toISOString() },
      ],
    }, new Date(startedAt));
    return calls.end(session.id, new Date(startedAt + seconds * 1000));
  }

  function request(cookie: string | undefined, method: string, path: string, body?: unknown) {
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  return { accounts, calls, reports, uploaded, user, endedCall, request, baseUrl };
}

test("a report from the ended call changes weight once, and a later review does not add the good-session bonus", async (t) => {
  const { accounts, reports, user, endedCall, request } = await fixture(t);
  const ada = user("Ada");
  const ben = user("Ben");
  const outsider = user("Cara");
  const session = await endedCall(ada.id, ben.id);

  const filed = await request(ada.cookie, "POST", `/calls/${session.id}/report`, { subject_id: ben.id });
  const body = await filed.json() as { id: string };
  const subject = await accounts.getByUserId(ben.id);
  assert.equal(filed.status, 201);
  assert.equal(subject?.profile.weight, 70);
  assert.equal(subject?.profile.consecutive_misconduct_reports, 1);
  assert.equal((await reports.find(body.id))?.clip, null);

  const again = await request(ada.cookie, "POST", `/calls/${session.id}/report`, { subject_id: ben.id });
  assert.equal(again.status, 409);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.weight, 70);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.consecutive_misconduct_reports, 1);

  assert.equal((await request(outsider.cookie, "POST", `/calls/${session.id}/report`, { subject_id: ben.id })).status, 403);
  assert.equal((await request(ada.cookie, "POST", `/calls/${session.id}/report`, { subject_id: ada.id })).status, 403);

  const review = await request(ada.cookie, "POST", `/calls/${session.id}/reviews`, { subject_id: ben.id, rating: 5, tags: ["mvp"] });
  assert.equal(review.status, 201);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.weight, 85);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.consecutive_misconduct_reports, 1);
});

test("a report after a good review reverses that bonus, and the post-call clip stays on the report", async (t) => {
  const { accounts, reports, uploaded, user, endedCall, request, baseUrl } = await fixture(t);
  const ada = user("Ada");
  const ben = user("Ben");
  const admin = user("Admin", "admin");
  const startedAt = Date.now() - 20_000;
  const session = await endedCall(ada.id, ben.id, 8, startedAt);
  const reviewed = await request(ada.cookie, "POST", `/calls/${session.id}/reviews`, { subject_id: ben.id, rating: 5, tags: ["mvp"] });
  assert.equal(reviewed.status, 201);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.weight, 89);

  const capturedAt = new Date(startedAt + 8_000).toISOString();
  const filed = await request(ada.cookie, "POST", `/calls/${session.id}/report`, { subject_id: ben.id });
  const body = await filed.json() as { id: string };
  assert.equal(filed.status, 201);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.weight, 85);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.consecutive_misconduct_reports, 1);

  const upload = await fetch(`${baseUrl}/calls/${session.id}/recordings?purpose=report&report_id=${body.id}`, {
    method: "POST",
    headers: {
      Cookie: `${COOKIE_NAME}=${ada.cookie}`,
      "Content-Type": "video/webm",
      "X-Recording-Captured-At": capturedAt,
    },
    body: new Uint8Array(clipFile),
  });
  assert.equal(upload.status, 201);
  const stored = await reports.find(body.id);
  assert.equal(stored?.clip?.object_key, uploaded[0]);
  assert.equal(stored?.transcript_status, "pending");

  const video = await request(admin.cookie, "GET", `/admin/reports/${body.id}/video`);
  assert.equal(video.status, 200);
  assert.equal((await request(ben.cookie, "GET", `/admin/reports/${body.id}/video`)).status, 403);
});

test("reporting the current call stores both people, and the report remains after the reporter leaves", async (t) => {
  const { accounts, calls, reports, uploaded, user, request, baseUrl } = await fixture(t);
  const ada = user("Ada");
  const ben = user("Ben");
  const outsider = user("Cara");
  const admin = user("Admin", "admin");
  const startedAt = Date.now() - 10_000;
  const open = await calls.start({
    kind: "queue",
    participants: [
      { userId: ada.id, queuedAt: new Date(startedAt - 40_000).toISOString() },
      { userId: ben.id, queuedAt: new Date(startedAt - 10_000).toISOString() },
    ],
  }, new Date(startedAt));

  const filed = await request(ada.cookie, "POST", `/calls/${open.id}/report`, { subject_id: ben.id });
  const body = await filed.json() as { id: string };
  assert.equal(filed.status, 201);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.weight, 70);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.consecutive_misconduct_reports, 1);
  assert.equal((await request(ada.cookie, "POST", `/calls/${open.id}/report`, { subject_id: ben.id })).status, 409);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.consecutive_misconduct_reports, 1);
  assert.equal((await request(outsider.cookie, "POST", `/calls/${open.id}/report`, { subject_id: ben.id })).status, 403);
  assert.equal((await request(ada.cookie, "POST", `/calls/${crypto.randomUUID()}/report`, { subject_id: ben.id })).status, 404);

  const upload = await fetch(`${baseUrl}/calls/${open.id}/recordings?purpose=report&report_id=${body.id}`, {
    method: "POST",
    headers: {
      Cookie: `${COOKIE_NAME}=${ada.cookie}`,
      "Content-Type": "video/webm",
      "X-Recording-Captured-At": new Date().toISOString(),
    },
    body: new Uint8Array(clipFile),
  });
  assert.equal(upload.status, 201);
  assert.equal((await reports.find(body.id))?.clip?.object_key, uploaded[0]);
  assert.equal((await request(admin.cookie, "GET", `/admin/reports/${body.id}/video`)).status, 200);

  const later = await calls.start({
    kind: "queue",
    participants: [
      { userId: ada.id, queuedAt: new Date(Date.now() - 40_000).toISOString() },
      { userId: ben.id, queuedAt: new Date(Date.now() - 10_000).toISOString() },
    ],
  });
  const listed = await request(admin.cookie, "GET", "/admin/reports");
  const rows = await listed.json() as { reports: Array<{ id: string; session_id: string; reporter: { id: string }; subject: { id: string } }> };
  const stored = rows.reports.find((row) => row.id === body.id);
  assert.ok(stored);
  assert.equal(stored.reporter.id, ada.id);
  assert.equal(stored.subject.id, ben.id);
  assert.equal(stored.session_id, open.id);
  assert.notEqual(later.id, open.id);

  await calls.end(open.id, new Date());
  const afterLeave = await reports.find(body.id);
  assert.equal(afterLeave?.reporter_id, ada.id);
  assert.equal(afterLeave?.subject_id, ben.id);
  assert.equal(afterLeave?.session_id, open.id);
});

test("a report during the call keeps the latest minute and sends that file on; a rating keeps nothing", async (t) => {
  const sent: string[] = [];
  const { calls, reports, uploaded, user, request, baseUrl } = await fixture(t, async (reportId, objectKey) => {
    const stored = await reports.find(reportId);
    assert.equal(stored?.clip?.object_key, objectKey);
    assert.ok(stored.clip.duration_seconds > 0 && stored.clip.duration_seconds <= 60.25);
    sent.push(objectKey);
    return "They shouted over the partner.";
  });
  const ada = user("Ada");
  const ben = user("Ben");
  const startedAt = Date.now() - 10_000;
  const open = await calls.start({
    kind: "queue",
    participants: [
      { userId: ada.id, queuedAt: new Date(startedAt - 40_000).toISOString() },
      { userId: ben.id, queuedAt: new Date(startedAt - 10_000).toISOString() },
    ],
  }, new Date(startedAt));

  const filed = await request(ada.cookie, "POST", `/calls/${open.id}/report`, { subject_id: ben.id });
  const body = await filed.json() as { id: string };
  assert.equal(filed.status, 201);
  assert.deepEqual(sent, []);

  const upload = await fetch(`${baseUrl}/calls/${open.id}/recordings?purpose=report&report_id=${body.id}`, {
    method: "POST",
    headers: {
      Cookie: `${COOKIE_NAME}=${ada.cookie}`,
      "Content-Type": "video/webm",
      "X-Recording-Captured-At": new Date().toISOString(),
    },
    body: new Uint8Array(clipFile),
  });
  assert.equal(upload.status, 201);
  assert.deepEqual(sent, [uploaded[0]]);
  const kept = await reports.find(body.id);
  assert.equal(kept?.transcript_status, "ready");
  assert.equal(kept?.transcript_text, "They shouted over the partner.");
  assert.equal(kept?.clip?.object_key, uploaded[0]);

  await calls.end(open.id, new Date());
  const review = await request(ada.cookie, "POST", `/calls/${open.id}/reviews`, {
    subject_id: ben.id,
    rating: 5,
    tags: ["mvp"],
  });
  assert.equal(review.status, 201);
  assert.equal(uploaded.length, 1);
  assert.deepEqual(sent, [uploaded[0]]);
});

test("with no transcriber configured, an uploaded report clip stays pending and the upload succeeds", async (t) => {
  const { calls, reports, uploaded, user, request, baseUrl } = await fixture(t);
  const ada = user("Ada");
  const ben = user("Ben");
  const startedAt = Date.now() - 10_000;
  const open = await calls.start({
    kind: "queue",
    participants: [
      { userId: ada.id, queuedAt: new Date(startedAt - 40_000).toISOString() },
      { userId: ben.id, queuedAt: new Date(startedAt - 10_000).toISOString() },
    ],
  }, new Date(startedAt));

  const filed = await request(ada.cookie, "POST", `/calls/${open.id}/report`, { subject_id: ben.id });
  const body = await filed.json() as { id: string };
  const upload = await fetch(`${baseUrl}/calls/${open.id}/recordings?purpose=report&report_id=${body.id}`, {
    method: "POST",
    headers: {
      Cookie: `${COOKIE_NAME}=${ada.cookie}`,
      "Content-Type": "video/webm",
      "X-Recording-Captured-At": new Date().toISOString(),
    },
    body: new Uint8Array(clipFile),
  });

  assert.equal(upload.status, 201);
  const kept = await reports.find(body.id);
  assert.equal(kept?.clip?.object_key, uploaded[0]);
  assert.equal(kept?.transcript_status, "pending");
  assert.equal(kept?.transcript_text, null);
});

test("when the clip upload fails after the report was filed, the report stays with no clip", async (t) => {
  const { calls, reports, uploaded, user, request, baseUrl } = await fixture(t);
  const ada = user("Ada");
  const ben = user("Ben");
  const startedAt = Date.now() - 10_000;
  const open = await calls.start({
    kind: "queue",
    participants: [
      { userId: ada.id, queuedAt: new Date(startedAt - 40_000).toISOString() },
      { userId: ben.id, queuedAt: new Date(startedAt - 10_000).toISOString() },
    ],
  }, new Date(startedAt));

  const filed = await request(ada.cookie, "POST", `/calls/${open.id}/report`, { subject_id: ben.id });
  const body = await filed.json() as { id: string };
  const upload = await fetch(`${baseUrl}/calls/${open.id}/recordings?purpose=report&report_id=${body.id}`, {
    method: "POST",
    headers: {
      Cookie: `${COOKIE_NAME}=${ada.cookie}`,
      "Content-Type": "video/webm",
      "X-Recording-Captured-At": "not a date",
    },
    body: new Uint8Array(clipFile),
  });

  assert.equal(upload.status, 422);
  assert.deepEqual(uploaded, []);
  const kept = await reports.find(body.id);
  assert.equal(kept?.id, body.id);
  assert.equal(kept?.clip, null);
  assert.equal(kept?.transcript_status, "pending");
});
