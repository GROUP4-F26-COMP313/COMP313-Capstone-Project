import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import FeedbackTags from "./FeedbackTags";
import MisconductHistory from "./MisconductHistory";

test("partner feedback groups positive and negative tags with counts and a useful empty state", () => {
  const tags = renderToStaticMarkup(createElement(FeedbackTags, { tags: [
    { tag: "mvp", count: 3, sentiment: "positive" },
    { tag: "no-show", count: 1, sentiment: "negative" },
  ] }));
  for (const text of ["Positive tags", "Negative tags", "MVP", "No-show", 'aria-label="3 reviews"']) assert.ok(tags.includes(text));
  assert.match(renderToStaticMarkup(createElement(FeedbackTags, { tags: [] })), /No feedback tags yet/);
});

test("conduct history distinguishes allegations and closed reports from confirmed actions", () => {
  const html = renderToStaticMarkup(createElement(MisconductHistory, { entries: [
    { id: "pending-report", reported_at: "2026-11-28T12:00:00Z", status: "open", action: null },
    { id: "confirmed-report", reported_at: "2026-11-27T12:00:00Z", status: "confirmed", action: "warning" },
    { id: "dismissed-report", reported_at: "2026-11-26T12:00:00Z", status: "dismissed", action: "ban" },
    { id: "rejected-report", reported_at: "2026-11-25T12:00:00Z", status: "abusive", action: null },
  ] }));
  for (const text of ["Under review", "Confirmed", "Dismissed", "Rejected", "Warning issued"]) assert.ok(html.includes(text));
  assert.doesNotMatch(html, /24-hour suspension issued/);
  assert.match(renderToStaticMarkup(createElement(MisconductHistory, { entries: [] })), /No reports about your account/);
});
