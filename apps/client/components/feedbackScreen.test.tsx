import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import FeedbackScreen from "./FeedbackScreen";
import type { EndedCall } from "../lib/feedbackScreen";

const ended: EndedCall = {
  id: "call-1",
  kind: "queue",
  started_at: "2026-10-23T14:00:00.000Z",
  ended_at: "2026-10-23T14:12:34.000Z",
  duration_seconds: 754,
  connected: true,
  path: "direct",
  partner: { display_name: "Ben", native_language: "en", proficient: ["es"], targets: ["fr"] },
};

function markup(call: EndedCall | null) {
  return renderToStaticMarkup(createElement(FeedbackScreen, {
    call,
    endReason: "You left the call.",
    onDismiss() {},
    onQueueAgain() {},
    queuing: false,
    canQueueAgain: true,
    queueError: "",
  }));
}

test("ending a call opens the feedback screen for the other participant", () => {
  const screen = markup(ended);
  assert.match(screen, /How was your time with Ben\?/);
  assert.match(screen, /Leaving now saves nothing/);
  assert.match(screen, /Conversation duration · 12:34/);
  assert.match(screen, /Native language · English/);
  assert.doesNotMatch(screen, /<form/i);
  assert.match(screen, /Back to dashboard/);
});

test("opening the feedback screen with no ended call does not", () => {
  assert.equal(markup(null), "");
  assert.equal(markup({ ...ended, ended_at: null }), "");
  assert.equal(markup({ ...ended, partner: null }), "");
});
