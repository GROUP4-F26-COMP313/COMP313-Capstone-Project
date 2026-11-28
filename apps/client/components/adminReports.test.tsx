import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReportList, ReportScreen } from "./adminReports";
import type { AdminReport } from "../lib/adminReport";

const report: AdminReport = {
  id: "report-1",
  session_id: "session-1",
  created_at: "2026-11-25T15:04:00.000Z",
  reporter: { id: "ada", display_name: "Ada" },
  subject: { id: "ben", display_name: "Ben" },
  clip: { duration_seconds: 42, size_bytes: 1200, expires_at: "2026-12-02T15:04:00.000Z" },
  transcript: { status: "failed", text: null },
  decision: "open",
  consequence: {
    weight: 18,
    misconduct_count: 0,
    outcome: "warning",
    banned_until: null,
    warning_gate_open: true,
    weight_delta: 0,
  },
  removable_tags: [{ id: "review-1:no-show", tag: "no-show", delta: -10 }],
  reporter_history: [
    { id: "report-1", session_id: "session-1", subject_id: "ben", subject_display_name: "Ben", created_at: "2026-11-25T15:04:00.000Z" },
    { id: "report-2", session_id: "session-2", subject_id: "cara", subject_display_name: "Cara", created_at: "2026-11-20T12:00:00.000Z" },
  ],
};

test("the admin report list and report page show the clip, and a failed transcript keeps a retry", () => {
  const list = renderToStaticMarkup(createElement(ReportList, { reports: [report] }));
  assert.match(list, /Ben/);
  assert.match(list, /Reported by Ada/);
  assert.match(list, /Transcription failed/);
  assert.match(list, /Retained clip · 42s/);
  assert.match(list, /href="\/admin\/reports\/report-1"/);

  const page = renderToStaticMarkup(createElement(ReportScreen, {
    report,
    videoUrl: "https://private.example.test/signed",
    videoError: "",
    onRetry() {},
    retrying: false,
    retryError: "",
    onConfirm() {},
    onAbusive() {},
    onDismiss() {},
    deciding: false,
    decisionError: "",
    selectedTagIds: ["review-1:no-show"],
    onToggleTag() {},
  }));
  assert.match(page, /Retained clip/);
  assert.match(page, /<video[^>]*src="https:\/\/private.example.test\/signed"/);
  assert.match(page, /Transcription failed\. The video stays available\./);
  assert.match(page, /Retry transcription/);
  assert.match(page, /Warning/);
  assert.match(page, /They must accept the guidelines again/);
  assert.match(page, /Weight is 18/);
  assert.match(page, /Confirm report/);
  assert.match(page, /Dismiss report/);
  assert.match(page, /no-show/);
  assert.match(page, /Mark abusive/);
  assert.match(page, /Reports from Ada/);
  assert.match(page, /Cara/);
  assert.match(page, /href="\/admin\/reports\/report-2"/);
});
