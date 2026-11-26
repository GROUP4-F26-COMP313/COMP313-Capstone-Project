import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { createApp } from "../src/app";
import { createMemoryRepository } from "../src/repositories/memory";
import { createMemoryReportRepository } from "../src/repositories/report.repository";
import type { RecordingStorage } from "../src/services/recordingStorage";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";

const SECRET = "report-test-secret";

async function fixture(t: TestContext, transcribe?: (reportId: string) => Promise<string>) {
  const accounts = createMemoryRepository();
  const reports = createMemoryReportRepository();
  const signed: { key: string; seconds: number; download: boolean }[] = [];
  const storage: RecordingStorage = {
    async put() {},
    async remove() {},
    async playbackUrl(key, seconds, download) {
      signed.push({ key, seconds, download });
      return "https://private.example.test/signed";
    },
  };
  const app = createApp({
    repository: accounts,
    reports,
    transcribeReport: transcribe,
    sessionSecret: SECRET,
    recording: { repository: { async insert() {}, async find() { return null; } }, storage },
    verifyIdToken: async () => {
      throw new Error("Google sign-in is not used in report tests.");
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

  function request(cookie: string | undefined, method: string, path: string) {
    return fetch(`${baseUrl}${path}`, {
      method,
      headers: cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {},
    });
  }

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  async function receive(reporterId: string, subjectId: string, transcript: { status: "pending" | "ready" | "failed"; text: string | null }) {
    const id = randomUUID();
    const sessionId = randomUUID();
    const objectKey = `report/${sessionId}/${id}.webm`;
    await reports.save({
      id,
      sessionId,
      reporterId,
      subjectId,
      createdAt: new Date().toISOString(),
      clip: { object_key: objectKey, duration_seconds: 42, size_bytes: 1200, expires_at: expiresAt },
      transcriptStatus: transcript.status,
      transcriptText: transcript.text,
    });
    return { id, sessionId, objectKey };
  }

  return { reports, signed, user, request, receive };
}

test("list reports for an admin, including the retained clip and transcript, and refuse the clip to a learner", async (t) => {
  const { user, request, receive } = await fixture(t);
  const ada = user("Ada");
  const ben = user("Ben");
  const cara = user("Cara");
  const admin = user("Admin", "admin");
  const ready = await receive(ada.id, ben.id, { status: "ready", text: "Ben left the call early." });
  const failed = await receive(ada.id, cara.id, { status: "failed", text: null });

  const listed = await request(admin.cookie, "GET", "/admin/reports");
  const body = await listed.json() as {
    reports: Array<{
      id: string;
      reporter: { display_name: string };
      subject: { display_name: string };
      clip: { duration_seconds: number; size_bytes: number } | null;
      transcript: { status: string; text: string | null };
      reporter_history: Array<{ id: string; subject_display_name: string }>;
    }>;
  };
  const saved = body.reports.find((report) => report.id === ready.id);
  const broken = body.reports.find((report) => report.id === failed.id);

  assert.equal(listed.status, 200);
  assert.equal(saved?.reporter.display_name, "Ada");
  assert.equal(saved?.subject.display_name, "Ben");
  assert.equal(saved?.clip?.duration_seconds, 42);
  assert.equal(saved?.clip?.size_bytes, 1200);
  assert.equal(saved?.transcript.status, "ready");
  assert.equal(saved?.transcript.text, "Ben left the call early.");
  assert.deepEqual(
    saved?.reporter_history.map((item) => item.subject_display_name).sort(),
    ["Ben", "Cara"],
  );
  assert.equal(broken?.transcript.status, "failed");
  assert.equal(broken?.transcript.text, null);
  assert.equal(broken?.clip?.duration_seconds, 42);
  assert.equal(JSON.stringify(body).includes("object_key"), false);
  assert.equal(JSON.stringify(body).includes("url"), false);
  assert.equal(JSON.stringify(body).includes(".webm"), false);

  const learner = await request(ada.cookie, "GET", `/admin/reports/${ready.id}/video`);
  const learnerBody = await learner.text();
  assert.equal(learner.status, 403);
  assert.equal(JSON.parse(learnerBody).error_code, "NOT_ADMIN");
  assert.equal(learnerBody.includes("private.example.test"), false);
  assert.equal(learnerBody.includes(".webm"), false);
  assert.equal((await request(undefined, "GET", `/admin/reports/${ready.id}/video`)).status, 401);
  assert.equal((await request(ada.cookie, "GET", "/admin/reports")).status, 403);
});

test("an admin can open the clip and a learner cannot, and a failed transcript keeps the video", async (t) => {
  let outcome = "They shouted over the partner.";
  const { reports, signed, user, request, receive } = await fixture(t, async () => {
    if (outcome === "fail") throw new Error("TurboScribe failed");
    return outcome;
  });
  const ada = user("Ada");
  const ben = user("Ben");
  const admin = user("Admin", "admin");
  const report = await receive(ada.id, ben.id, { status: "failed", text: null });

  const opened = await request(admin.cookie, "GET", `/admin/reports/${report.id}/video`);
  const clip = await opened.json() as { id: string; url: string; duration_seconds: number };
  assert.equal(opened.status, 200);
  assert.equal(clip.id, report.id);
  assert.equal(clip.url, "https://private.example.test/signed");
  assert.equal(clip.duration_seconds, 42);
  assert.equal(signed[0]?.key, report.objectKey);
  assert.equal(signed[0]?.download, false);
  assert.equal(JSON.stringify(clip).includes(report.objectKey), false);

  const refused = await request(ben.cookie, "GET", `/admin/reports/${report.id}/video`);
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).error_code, "NOT_ADMIN");
  assert.equal(signed.length, 1);

  outcome = "fail";
  const failedRetry = await request(admin.cookie, "POST", `/admin/reports/${report.id}/transcript`);
  assert.equal(failedRetry.status, 502);
  assert.equal((await failedRetry.json()).error_code, "TRANSCRIPT_FAILED");
  assert.equal((await reports.find(report.id))?.clip?.object_key, report.objectKey);
  assert.equal((await reports.find(report.id))?.transcript_status, "failed");
  const stillThere = await request(admin.cookie, "GET", `/admin/reports/${report.id}/video`);
  assert.equal(stillThere.status, 200);
  assert.equal((await stillThere.json()).url, "https://private.example.test/signed");

  outcome = "They shouted over the partner.";
  const retried = await request(admin.cookie, "POST", `/admin/reports/${report.id}/transcript`);
  const saved = await retried.json() as { report: { transcript: { status: string; text: string }; clip: { duration_seconds: number } } };
  assert.equal(retried.status, 200);
  assert.equal(saved.report.transcript.status, "ready");
  assert.equal(saved.report.transcript.text, "They shouted over the partner.");
  assert.equal(saved.report.clip.duration_seconds, 42);
  assert.equal((await reports.find(report.id))?.clip?.object_key, report.objectKey);
  assert.equal((await request(ada.cookie, "POST", `/admin/reports/${report.id}/transcript`)).status, 403);
});
