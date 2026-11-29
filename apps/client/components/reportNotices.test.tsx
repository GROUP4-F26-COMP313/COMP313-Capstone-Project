import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReportNoticeList, reportNoticeText, type ReportNoticeItem } from "./ReportNotices";

function markup(notices: ReportNoticeItem[]) {
  return renderToStaticMarkup(createElement(ReportNoticeList, {
    notices,
    onRead() {},
    pendingId: null,
    error: "",
  }));
}

test("a waiting report update names the admin outcome", () => {
  assert.equal(reportNoticeText("dismissed"), "An admin dismissed your report.");
  assert.equal(reportNoticeText("warned"), "An admin warned the person you reported.");
  assert.equal(reportNoticeText("banned"), "An admin banned the person you reported for 24 hours.");
  const page = markup([
    { id: "1", report_id: "a", outcome: "dismissed", created_at: "2026-11-28T20:00:00.000Z" },
    { id: "2", report_id: "b", outcome: "warned", created_at: "2026-11-28T20:01:00.000Z" },
    { id: "3", report_id: "c", outcome: "banned", created_at: "2026-11-28T20:02:00.000Z" },
  ]);
  assert.match(page, /Report updates/);
  assert.match(page, /An admin dismissed your report/);
  assert.match(page, /An admin warned the person you reported/);
  assert.match(page, /An admin banned the person you reported for 24 hours/);
  assert.match(page, /Got it/);
});

test("no waiting update leaves the page clear", () => {
  assert.equal(markup([]), "");
});
