import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { createApp } from "../src/app";
import { createMemoryRepository } from "../src/repositories/memory";
import { createMemoryReportRepository } from "../src/repositories/report.repository";
import { createMemoryReviewRepository } from "../src/repositories/review.repository";
import type { RecordingStorage } from "../src/services/recordingStorage";
import { COOKIE_NAME, signSession } from "../src/utils/sessionCookie";
import type { FiledConsequence } from "../src/utils/misconductRules";

const SECRET = "report-test-secret";

async function fixture(t: TestContext, transcribe?: (reportId: string) => Promise<string>) {
  const accounts = createMemoryRepository();
  const reports = createMemoryReportRepository();
  const reviews = createMemoryReviewRepository(accounts);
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
    reviews,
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

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  async function receive(
    reporterId: string,
    subjectId: string,
    transcript: { status: "pending" | "ready" | "failed"; text: string | null },
    consequence: FiledConsequence = {
      weight: 70,
      misconduct_count: 0,
      outcome: "weight",
      banned_until: null,
      warning_gate_open: false,
      weight_delta: 0,
      prior_weight: 70,
      prior_misconduct_count: 0,
      prior_warning_gate_open: false,
      prior_banned_until: null,
      prior_guidelines_version_accepted: null,
      prior_guidelines_accepted_at: null,
    },
    clipExpiresAt = expiresAt,
  ) {
    const id = randomUUID();
    const sessionId = randomUUID();
    const objectKey = `report/${sessionId}/${id}.webm`;
    await reports.save({
      id,
      sessionId,
      reporterId,
      subjectId,
      createdAt: new Date().toISOString(),
      clip: { object_key: objectKey, duration_seconds: 42, size_bytes: 1200, expires_at: clipExpiresAt },
      transcriptStatus: transcript.status,
      transcriptText: transcript.text,
      consequence,
    });
    return { id, sessionId, objectKey };
  }

  return { accounts, reports, reviews, signed, user, request, receive };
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

test("Confirming the report leaves the weight and count unchanged from the values set at filing", async (t) => {
  const { accounts, user, request, receive } = await fixture(t);
  const ada = user("Ada");
  const ben = user("Ben");
  const cara = user("Cara");
  const reporter = user("Reporter");
  const low = user("Low");
  const admin = user("Admin", "admin");
  const filedAt = Date.parse("2026-11-26T15:00:00.000Z");
  const filed = await accounts.recordMisconductReport(ben.id, filedAt, true);
  assert.ok(filed);
  const report = await receive(ada.id, ben.id, { status: "ready", text: "Ben left." }, filed);

  const confirmed = await request(admin.cookie, "POST", `/admin/reports/${report.id}/confirm`);
  const body = await confirmed.json() as {
    report: { decision: string; consequence: { weight: number; misconduct_count: number; outcome: string } };
  };
  const subject = await accounts.getByUserId(ben.id);
  assert.equal(confirmed.status, 200);
  assert.equal(body.report.decision, "confirmed");
  assert.equal(body.report.consequence.outcome, "weight");
  assert.equal(body.report.consequence.weight, 66);
  assert.equal(body.report.consequence.misconduct_count, 1);
  assert.equal(subject?.profile.weight, 66);
  assert.equal(subject?.profile.consecutive_misconduct_reports, 1);
  assert.equal(subject?.profile.warning_gate_open, false);
  assert.equal(subject?.profile.banned_until, null);
  assert.equal((await request(ada.cookie, "POST", `/admin/reports/${report.id}/confirm`)).status, 403);

  await request(admin.cookie, "POST", `/admin/reports/${report.id}/confirm`);
  const repeated = await accounts.getByUserId(ben.id);
  assert.equal(repeated?.profile.weight, 66);
  assert.equal(repeated?.profile.consecutive_misconduct_reports, 1);

  await accounts.applyWeightDelta(cara.id, -52);
  const warned = await accounts.recordMisconductReport(cara.id, filedAt, false);
  assert.equal(warned?.outcome, "warning");
  const warningReport = await receive(ada.id, cara.id, { status: "pending", text: null }, warned ?? undefined);
  const warningResponse = await request(admin.cookie, "POST", `/admin/reports/${warningReport.id}/confirm`);
  const warningBody = await warningResponse.json() as { report: { consequence: { outcome: string; weight: number; misconduct_count: number } } };
  const caraAfter = await accounts.getByUserId(cara.id);
  assert.equal(warningResponse.status, 200);
  assert.equal(warningBody.report.consequence.outcome, "warning");
  assert.equal(warningBody.report.consequence.weight, 18);
  assert.equal(warningBody.report.consequence.misconduct_count, 0);
  assert.equal(caraAfter?.profile.weight, 18);
  assert.equal(caraAfter?.profile.consecutive_misconduct_reports, 0);
  assert.equal(caraAfter?.profile.warning_gate_open, true);

  await accounts.applyWeightDelta(reporter.id, 10);
  await accounts.applyWeightDelta(low.id, -58);
  const abusiveReport = await receive(reporter.id, ben.id, { status: "ready", text: "A clip." }, filed);
  const abusive = await request(admin.cookie, "POST", `/admin/reports/${abusiveReport.id}/abusive`);
  assert.equal(abusive.status, 200);
  assert.equal((await accounts.getByUserId(reporter.id))?.profile.weight, 20);
  assert.equal((await accounts.getByUserId(reporter.id))?.profile.warning_gate_open, true);
  assert.equal((await accounts.getByUserId(reporter.id))?.profile.guidelines_version_accepted, null);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.weight, 66);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.consecutive_misconduct_reports, 1);

  const lowReport = await receive(low.id, cara.id, { status: "ready", text: "Another clip." }, warned ?? undefined);
  assert.equal((await request(admin.cookie, "POST", `/admin/reports/${lowReport.id}/abusive`)).status, 200);
  assert.equal((await accounts.getByUserId(low.id))?.profile.weight, 12);
  assert.equal((await accounts.getByUserId(cara.id))?.profile.weight, 18);
  assert.equal((await accounts.getByUserId(cara.id))?.profile.consecutive_misconduct_reports, 0);
});

test("After dismiss, the subject's weight and count match their pre-report values", async (t) => {
  const { accounts, reviews, user, request, receive } = await fixture(t);
  const ada = user("Ada");
  const ben = user("Ben");
  const cara = user("Cara");
  const ned = user("Ned");
  const admin = user("Admin", "admin");
  const filedAt = Date.parse("2026-11-26T16:00:00.000Z");
  const before = await accounts.getByUserId(ben.id);
  const filed = await accounts.recordMisconductReport(ben.id, filedAt, true);
  assert.ok(before && filed);
  const report = await receive(ada.id, ben.id, { status: "failed", text: null }, filed);

  const dismissed = await request(admin.cookie, "POST", `/admin/reports/${report.id}/dismiss`, { remove_tag_ids: [] });
  const body = await dismissed.json() as { report: { decision: string; consequence: { weight: number; misconduct_count: number } } };
  const subject = await accounts.getByUserId(ben.id);
  assert.equal(dismissed.status, 200);
  assert.equal(body.report.decision, "dismissed");
  assert.equal(subject?.profile.weight, before.profile.weight);
  assert.equal(subject?.profile.consecutive_misconduct_reports, before.profile.consecutive_misconduct_reports);
  assert.equal(subject?.profile.weight, 70);
  assert.equal(subject?.profile.consecutive_misconduct_reports, 0);
  assert.equal(subject?.profile.banned_until, null);

  await request(admin.cookie, "POST", `/admin/reports/${report.id}/dismiss`);
  const repeated = await accounts.getByUserId(ben.id);
  assert.equal(repeated?.profile.weight, 70);
  assert.equal(repeated?.profile.consecutive_misconduct_reports, 0);
  const clip = await request(admin.cookie, "GET", `/admin/reports/${report.id}/video`);
  assert.equal(clip.status, 200);
  assert.equal((await clip.json()).url, "https://private.example.test/signed");
  assert.equal((await request(ada.cookie, "POST", `/admin/reports/${report.id}/dismiss`)).status, 403);
  assert.equal((await request(ada.cookie, "GET", `/admin/reports/${report.id}/video`)).status, 403);

  await accounts.acceptGuidelines(cara.id, 1);
  await accounts.recordMisconductReport(cara.id, filedAt, false);
  const warned = await accounts.recordMisconductReport(cara.id, filedAt, false);
  assert.equal(warned?.outcome, "warning");
  assert.equal(warned?.misconduct_count, 0);
  assert.equal(warned?.prior_misconduct_count, 1);
  const warningReport = await receive(ada.id, cara.id, { status: "pending", text: null }, warned ?? undefined);
  assert.equal((await request(admin.cookie, "POST", `/admin/reports/${warningReport.id}/dismiss`)).status, 200);
  const caraAfter = await accounts.getByUserId(cara.id);
  assert.equal(caraAfter?.profile.weight, 70);
  assert.equal(caraAfter?.profile.consecutive_misconduct_reports, 1);
  assert.equal(caraAfter?.profile.warning_gate_open, false);
  assert.equal(caraAfter?.profile.guidelines_version_accepted, 1);

  const nedBefore = await accounts.getByUserId(ned.id);
  const nedFiled = await accounts.recordMisconductReport(ned.id, filedAt, false);
  assert.ok(nedBefore && nedFiled);
  const tagged = await receive(ada.id, ned.id, { status: "ready", text: "Ned left." }, nedFiled);
  const review = await reviews.save({
    sessionId: tagged.sessionId,
    reviewerId: ada.id,
    subjectId: ned.id,
    rating: 3,
    tags: ["no-show"],
    delta: -10,
    goodSessionBonus: false,
  });
  const tagDismiss = await request(admin.cookie, "POST", `/admin/reports/${tagged.id}/dismiss`, {
    remove_tag_ids: [`${review.id}:no-show`],
  });
  assert.equal(tagDismiss.status, 200);
  const nedAfter = await accounts.getByUserId(ned.id);
  assert.equal(nedAfter?.profile.weight, nedBefore.profile.weight);
  assert.equal(nedAfter?.profile.consecutive_misconduct_reports, nedBefore.profile.consecutive_misconduct_reports);
  assert.equal((await reviews.find(tagged.sessionId, ada.id, ned.id))?.tags.includes("no-show"), false);

  const kept = await accounts.recordMisconductReport(ben.id, filedAt, false);
  const confirmed = await receive(ada.id, ben.id, { status: "ready", text: "Still there." }, kept ?? undefined);
  assert.equal((await request(admin.cookie, "POST", `/admin/reports/${confirmed.id}/confirm`)).status, 200);
  const refused = await request(admin.cookie, "POST", `/admin/reports/${confirmed.id}/dismiss`);
  assert.equal(refused.status, 409);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.weight, kept?.weight);
  assert.equal((await accounts.getByUserId(ben.id))?.profile.consecutive_misconduct_reports, kept?.misconduct_count);
});

test("an offline reporter finds the admin outcome the next time they open the app", async (t) => {
  const { user, request, receive } = await fixture(t);
  const ada = user("Ada");
  const ben = user("Ben");
  const cara = user("Cara");
  const admin = user("Admin", "admin");
  const dismissedReport = await receive(ada.id, ben.id, { status: "pending", text: null });

  assert.equal((await request(admin.cookie, "POST", `/admin/reports/${dismissedReport.id}/dismiss`, { remove_tag_ids: [] })).status, 200);
  const waiting = await request(ada.cookie, "GET", "/report-notices");
  const waitingBody = await waiting.json() as { notices: Array<{ id: string; report_id: string; outcome: string }> };
  assert.equal(waiting.status, 200);
  assert.equal(waitingBody.notices.length, 1);
  assert.equal(waitingBody.notices[0].report_id, dismissedReport.id);
  assert.equal(waitingBody.notices[0].outcome, "dismissed");
  const subjectView = await request(ben.cookie, "GET", "/report-notices");
  assert.deepEqual((await subjectView.json()).notices, []);
  assert.equal((await request(undefined, "GET", "/report-notices")).status, 401);

  await request(admin.cookie, "POST", `/admin/reports/${dismissedReport.id}/dismiss`);
  const repeated = await request(ada.cookie, "GET", "/report-notices");
  assert.equal((await repeated.json() as { notices: unknown[] }).notices.length, 1);

  const noticeId = waitingBody.notices[0].id;
  assert.equal((await request(ben.cookie, "POST", `/report-notices/${noticeId}/read`)).status, 404);
  assert.equal((await request(ada.cookie, "POST", `/report-notices/${noticeId}/read`)).status, 204);
  assert.deepEqual((await (await request(ada.cookie, "GET", "/report-notices")).json()).notices, []);

  const weightReport = await receive(ada.id, cara.id, { status: "pending", text: null });
  assert.equal((await request(admin.cookie, "POST", `/admin/reports/${weightReport.id}/confirm`)).status, 200);
  assert.deepEqual((await (await request(ada.cookie, "GET", "/report-notices")).json()).notices, []);

  const warning = await receive(ada.id, ben.id, { status: "pending", text: null }, {
    weight: 18, misconduct_count: 0, outcome: "warning", banned_until: null, warning_gate_open: true,
    weight_delta: -4, prior_weight: 22, prior_misconduct_count: 1, prior_warning_gate_open: false,
    prior_banned_until: null, prior_guidelines_version_accepted: 1, prior_guidelines_accepted_at: null,
  });
  assert.equal((await request(admin.cookie, "POST", `/admin/reports/${warning.id}/confirm`)).status, 200);
  const warned = await (await request(ada.cookie, "GET", "/report-notices")).json() as { notices: Array<{ report_id: string; outcome: string }> };
  assert.equal(warned.notices.length, 1);
  assert.equal(warned.notices[0].report_id, warning.id);
  assert.equal(warned.notices[0].outcome, "warned");

  const ban = await receive(cara.id, ben.id, { status: "pending", text: null }, {
    weight: 5, misconduct_count: 3, outcome: "ban", banned_until: new Date(Date.now() + 86_400_000).toISOString(),
    warning_gate_open: false, weight_delta: -4, prior_weight: 9, prior_misconduct_count: 2, prior_warning_gate_open: false,
    prior_banned_until: null, prior_guidelines_version_accepted: null, prior_guidelines_accepted_at: null,
  });
  assert.equal((await request(admin.cookie, "POST", `/admin/reports/${ban.id}/confirm`)).status, 200);
  const banned = await (await request(cara.cookie, "GET", "/report-notices")).json() as { notices: Array<{ outcome: string }> };
  assert.deepEqual(banned.notices.map((notice) => notice.outcome), ["banned"]);

  const abusive = await receive(ada.id, cara.id, { status: "ready", text: "A clip." });
  assert.equal((await request(admin.cookie, "POST", `/admin/reports/${abusive.id}/abusive`)).status, 200);
  const afterAbusive = await (await request(ada.cookie, "GET", "/report-notices")).json() as { notices: Array<{ outcome: string }> };
  assert.deepEqual(afterAbusive.notices.map((notice) => notice.outcome), ["warned"]);
});

test("an expired clip is refused by the admin video route", async (t) => {
  const { signed, user, request, receive } = await fixture(t);
  const ada = user("Ada");
  const ben = user("Ben");
  const admin = user("Admin", "admin");
  const expired = await receive(ada.id, ben.id, { status: "ready", text: "Old clip." }, undefined, new Date(Date.now() - 1000).toISOString());

  const response = await request(admin.cookie, "GET", `/admin/reports/${expired.id}/video`);
  const text = await response.text();

  assert.equal(response.status, 410);
  assert.equal(JSON.parse(text).error_code, "RECORDING_EXPIRED");
  assert.equal(text.includes("private.example.test"), false);
  assert.equal(signed.length, 0);
});
