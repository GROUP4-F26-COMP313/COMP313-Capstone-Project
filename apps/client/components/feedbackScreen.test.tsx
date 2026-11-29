import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import FeedbackScreen from "./FeedbackScreen";
import { blockConfirmation } from "../lib/blockConfirmation";
import { selectRating, selectTag } from "../lib/feedbackDraft";
import { selectRating, selectTag, tagsForSubmit, toggleFeedbackTag, validateReason, type FeedbackDraft } from "../lib/feedbackDraft";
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

function markup(call: EndedCall | null, clipPending = false, initialDraft?: FeedbackDraft) {
  return renderToStaticMarkup(createElement(FeedbackScreen, {
    call,
    initialDraft,
    endReason: "You left the call.",
    clip: clipPending ? null : {
      blob: new Blob(),
      duration: 42,
      capturedAt: "2026-10-23T14:12:34.000Z",
      startedAt: "2026-10-23T14:11:52.000Z",
    },
    clipPending,
    onDismiss() {},
    onQueueAgain() {},
    onReported() {},
    queuing: false,
    canQueueAgain: true,
    queueError: "",
  }));
}

test("ending a call opens the feedback screen for the other participant", () => {
  const screen = markup(ended);
  assert.match(screen, /How was your time with Ben\?/);
  assert.match(screen, /Leaving without a report deletes the last minute of this call/);
  assert.match(screen, /Report this call/);
  assert.doesNotMatch(screen, /No recording is available/);
  assert.match(screen, /Conversation duration · 12:34/);
  assert.match(screen, /Native language · English/);
  assert.match(screen, /Back to dashboard/);
});

test("a half-step rating and a tag can be selected, and a note field is absent", () => {
  const selected = selectTag(selectRating({ rating: null, tags: [], reason: "" }, 2.5), "good-partner");
  assert.deepEqual(selected, { rating: 2.5, tags: ["good-partner"], reason: "" });
  assert.throws(() => selectTag(selected, "good-partner"), /Repeated tag/);
  assert.throws(() => selectTag(selected, "not-a-tag"), /Unknown tag/);
  assert.throws(() => selectRating(selected, 0.2), /steps of 0\.5/);

  const screen = markup(ended);
  assert.match(screen, /type="radio"[^>]*value="2\.5"|value="2\.5"[^>]*type="radio"/);
  assert.match(screen, /type="checkbox"[^>]*value="good-partner"|value="good-partner"[^>]*type="checkbox"/);
  for (const tag of ["mvp", "conversation-starter", "no-show", "inappropriate-behavior"]) {
    assert.match(screen, new RegExp(`value="${tag}"`));
  }
  assert.match(screen, /value="0"/);
  assert.match(screen, /value="5"/);
  assert.doesNotMatch(screen, /<textarea/i);
  assert.doesNotMatch(screen, /name="note"/i);
  assert.doesNotMatch(screen, /type="text"/i);
});

test("the report screen offers a separate block, and the confirmation names that block", () => {
  const withPartner = markup({
    ...ended,
    partner: { ...ended.partner!, id: "00000000-0000-4000-8000-000000000002" },
  });
  assert.match(withPartner, /name="block"/);
  assert.match(withPartner, /Block Ben/);
  assert.equal(blockConfirmation("Ben"), "Ben is blocked. You will not be matched with them again.");
  assert.doesNotMatch(markup(ended), /name="block"/);
});

test("the report control waits until the last minute is ready", () => {
  const waiting = markup(ended, true);
  assert.match(waiting, /Preparing the last minute/);
  assert.match(waiting, /disabled/);
});

test("a rating under 3 asks for a reason and can fill it from a known tag", () => {
  const low = markup(ended, false, { rating: 2, tags: [], reason: "" });
  assert.match(low, /<textarea[^>]*name="reason"/);
  assert.match(low, /Required for a rating under 3/);
  const neutral = markup(ended, false, { rating: 3, tags: [], reason: "No-show" });
  assert.doesNotMatch(neutral, /<textarea/i);
  assert.equal(validateReason(2, "   "), "A reason is required for a rating under 3.");
  assert.equal(validateReason(2, "They left early"), "");
  assert.equal(validateReason(3, ""), "");

  const filled = toggleFeedbackTag({ rating: 2, tags: [], reason: "" }, "no-show");
  assert.deepEqual(filled, { rating: 2, tags: ["no-show"], reason: "No-show" });
  const edited = toggleFeedbackTag({ ...filled, reason: "No-show\nThey left" }, "inappropriate-behavior");
  assert.equal(edited.reason, "No-show\nThey left\nInappropriate behavior");
  assert.deepEqual(tagsForSubmit({ rating: 2, tags: [], reason: "No-show" }), ["no-show"]);
  assert.deepEqual(tagsForSubmit({ rating: 2, tags: [], reason: "They left early" }), []);
});

test("opening the feedback screen with no ended call does not", () => {
  assert.equal(markup(null), "");
  assert.equal(markup({ ...ended, ended_at: null }), "");
  assert.equal(markup({ ...ended, partner: null }), "");
});
