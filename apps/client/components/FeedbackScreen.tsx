"use client";

import { useState, type FormEvent } from "react";
import DashboardIcon from "./DashboardIcon";
import { EMPTY_FEEDBACK, FEEDBACK_TAGS, RATING_STEPS, TAG_LABELS, selectRating, toggleTag } from "../lib/feedbackDraft";
import { feedbackForEndedCall, type EndedCall } from "../lib/feedbackScreen";
import { LANGUAGES } from "../lib/languages";

function languageName(tag: string | null) {
  if (!tag) return "N/A";
  return LANGUAGES.find(language => language.tag === tag)?.label ?? tag;
}

function clock(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60).toString().padStart(2, "0")}:${(safe % 60).toString().padStart(2, "0")}`;
}

export default function FeedbackScreen({ call, endReason, onDismiss, onQueueAgain, queuing, canQueueAgain, queueError }: {
  call: EndedCall | null;
  endReason: string;
  onDismiss: () => void;
  onQueueAgain: () => void;
  queuing: boolean;
  canQueueAgain: boolean;
  queueError: string;
}) {
  const [draft, setDraft] = useState(EMPTY_FEEDBACK);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const ended = feedbackForEndedCall(call) ? call : null;
  if (!ended) return null;
  const partner = ended.partner;
  const name = partner.display_name;
  const sessionId = ended.id;
  const subjectId = partner.id;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.rating === null || !subjectId || submitting || submitted) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      const response = await fetch(`/api/calls/${encodeURIComponent(sessionId)}/reviews`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject_id: subjectId, rating: draft.rating, tags: draft.tags }),
      });
      if (response.status === 409) {
        setSubmitted(true);
        setSubmitError("You already sent feedback for this conversation.");
        return;
      }
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { message?: string } | null;
        setSubmitError(body?.message || "Feedback could not be saved.");
        return;
      }
      setSubmitted(true);
    } catch {
      setSubmitError("Feedback could not be saved.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="call-ended call-feedback" aria-labelledby="call-title">
      <span className="call-eyebrow">A MOMENT FOR FEEDBACK</span>
      <h1 id="call-title">How was your time with {name}?</h1>
      <p className="call-feedback-partner">
        <strong>{name}</strong>
        <span>Native language · {languageName(partner.native_language)}</span>
      </p>
      <p>{endReason}</p>
      <p>Leaving now saves nothing.</p>
      <span className="call-final-duration">Conversation duration · {clock(ended.duration_seconds)}</span>
      <form className="call-feedback-form" aria-label={`Feedback for ${name}`} onSubmit={event => { void submit(event); }}>
        <fieldset disabled={submitted}>
          <legend>Rating</legend>
          <div className="call-rating-options" role="radiogroup" aria-label="Rating">
            {RATING_STEPS.map(step => (
              <label className="call-rating-option" key={step}>
                <input type="radio" name="rating" value={step} checked={draft.rating === step} onChange={() => setDraft(current => selectRating(current, step))} />
                <span>{step}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset disabled={submitted}>
          <legend>Tags</legend>
          <div className="call-tag-options">
            {FEEDBACK_TAGS.map(tag => (
              <label className="call-tag-option" key={tag}>
                <input type="checkbox" name="tags" value={tag} checked={draft.tags.includes(tag)} onChange={() => setDraft(current => toggleTag(current, tag))} />
                <span>{TAG_LABELS[tag]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <button type="submit" className="call-return" disabled={draft.rating === null || !subjectId || submitting || submitted}>{submitted ? "Feedback sent" : submitting ? "Sending…" : "Submit feedback"}</button>
        {submitError && <p className="call-requeue-error" role="alert">{submitError}</p>}
      </form>
      <div className="call-ended-actions">
        <button type="button" className="call-return is-secondary" disabled={queuing} onClick={onDismiss}>Back to dashboard <DashboardIcon name="arrow" size={17} /></button>
        <button type="button" className="call-return" disabled={queuing || !canQueueAgain} onClick={onQueueAgain}>{queuing ? "Queuing…" : "Queue again"}<DashboardIcon name="language" size={17} /></button>
      </div>
      {queueError && <p className="call-requeue-error" role="alert">{queueError}</p>}
    </main>
  );
}
