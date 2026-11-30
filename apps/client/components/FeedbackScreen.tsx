"use client";

import { useState, type FormEvent } from "react";
import DashboardIcon from "./DashboardIcon";
import { blockConfirmation } from "../lib/blockConfirmation";
import { offerLeaveGroups } from "../lib/leaveGroupsOffer";
import { EMPTY_FEEDBACK, FEEDBACK_TAGS, RATING_STEPS, TAG_LABELS, normalizeReason, reasonRequired, selectRating, tagsForSubmit, toggleFeedbackTag, validateReason, type FeedbackDraft } from "../lib/feedbackDraft";
import { feedbackForEndedCall, type EndedCall } from "../lib/feedbackScreen";
import type { RecordingClip } from "../lib/recording/recorder";
import { LANGUAGES } from "../lib/languages";

function languageName(tag: string | null) {
  if (!tag) return "N/A";
  return LANGUAGES.find(language => language.tag === tag)?.label ?? tag;
}

function clock(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60).toString().padStart(2, "0")}:${(safe % 60).toString().padStart(2, "0")}`;
}

export default function FeedbackScreen({ call, endReason, clip, clipPending, onDismiss, onQueueAgain, onReported, queuing, canQueueAgain, queueError, initialDraft }: {
  call: EndedCall | null;
  endReason: string;
  clip: RecordingClip | null;
  clipPending: boolean;
  onDismiss: () => void;
  onQueueAgain: () => void;
  onReported: () => void;
  queuing: boolean;
  canQueueAgain: boolean;
  queueError: string;
  initialDraft?: FeedbackDraft;
}) {
  const [draft, setDraft] = useState(initialDraft ?? EMPTY_FEEDBACK);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const [reportId, setReportId] = useState<string | null>(null);
  const [reportError, setReportError] = useState("");
  const [blockUser, setBlockUser] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [blockError, setBlockError] = useState("");
  const ended = feedbackForEndedCall(call) ? call : null;
  if (!ended) return null;
  const partner = ended.partner;
  const name = partner.display_name;
  const sessionId = ended.id;
  const subjectId = partner.id;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.rating === null || !subjectId || submitting || submitted) return;
    const reasonError = validateReason(draft.rating, draft.reason);
    if (reasonError) {
      setSubmitError(reasonError);
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    try {
      const response = await fetch(`/api/calls/${encodeURIComponent(sessionId)}/reviews`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject_id: subjectId,
          rating: draft.rating,
          tags: tagsForSubmit(draft),
          ...(reasonRequired(draft.rating) ? { reason: normalizeReason(draft.reason) } : {}),
        }),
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

  async function storeBlock() {
    if (!blockUser || blocked || !subjectId) return;
    const response = await fetch("/api/blocks", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: subjectId }),
    });
    if (!response.ok) {
      setBlockError("This person could not be blocked.");
      return;
    }
    setBlockError("");
    setBlocked(true);
    offerLeaveGroups(await response.json().catch(() => null));
  }

  async function reportCall() {
    if (!clip || !subjectId || reporting || reported) return;
    setReporting(true);
    setReportError("");
    setBlockError("");
    try {
      let id = reportId;
      let filed = Boolean(id);
      if (!id) {
        const response = await fetch(`/api/calls/${encodeURIComponent(sessionId)}/report`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subject_id: subjectId }),
        });
        const body = await response.json().catch(() => null) as { id?: string; message?: string } | null;
        if (response.status === 409) {
          setReported(true);
          onReported();
          setReportError("You already reported this conversation.");
          await storeBlock();
          return;
        }
        if (!response.ok || !body?.id) {
          setReportError(body?.message || "The report could not be filed.");
          return;
        }
        id = body.id;
        setReportId(id);
        filed = true;
      }
      const upload = await fetch(`/api/calls/${encodeURIComponent(sessionId)}/recordings?purpose=report&report_id=${encodeURIComponent(id)}`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": clip.blob.type || "video/webm",
          "X-Recording-Captured-At": clip.capturedAt,
        },
        body: clip.blob,
      });
      if (!upload.ok) {
        setReportError("The report was filed, but the recording could not be saved.");
        if (filed) await storeBlock();
        return;
      }
      setReported(true);
      onReported();
      await storeBlock();
    } catch {
      setReportError("The report could not be filed.");
    } finally {
      setReporting(false);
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
      <p>Leaving without a report deletes the last minute of this call.</p>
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
                <input type="checkbox" name="tags" value={tag} checked={draft.tags.includes(tag)} onChange={() => setDraft(current => toggleFeedbackTag(current, tag))} />
                <span>{TAG_LABELS[tag]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {reasonRequired(draft.rating) && (
          <label className="call-reason">
            <span>Reason</span>
            <textarea
              name="reason"
              value={draft.reason}
              required
              disabled={submitted}
              aria-invalid={submitError === "A reason is required for a rating under 3."}
              onChange={event => setDraft(current => ({ ...current, reason: event.target.value }))}
            />
            <p>Required for a rating under 3. Choosing No-show or Inappropriate behavior fills this in.</p>
          </label>
        )}
        <button type="submit" className="call-return" disabled={draft.rating === null || !subjectId || submitting || submitted}>{submitted ? "Feedback sent" : submitting ? "Sending…" : "Submit feedback"}</button>
        {submitError && <p className="call-requeue-error" role="alert">{submitError}</p>}
      </form>
      <div className="call-ended-actions">
        {subjectId && (
          <label className="call-tag-option">
            <input type="checkbox" name="block" checked={blockUser} disabled={reporting || reported} onChange={event => setBlockUser(event.target.checked)} />
            <span>Block {name}</span>
          </label>
        )}
        <button type="button" className="call-return" disabled={!clip || clipPending || reporting || reported || !subjectId} onClick={() => { void reportCall(); }}>
          {reported ? "Report sent" : reporting ? "Reporting…" : clipPending ? "Preparing the last minute…" : "Report this call"}
        </button>
      </div>
      {blocked && <p className="call-block-confirm" role="status">{blockConfirmation(name)}</p>}
      {!clipPending && !clip && <p>No recording is available, so this call cannot be reported.</p>}
      {reportError && <p className="call-requeue-error" role="alert">{reportError}</p>}
      {blockError && <p className="call-requeue-error" role="alert">{blockError}</p>}
      <div className="call-ended-actions">
        <button type="button" className="call-return is-secondary" disabled={queuing} onClick={onDismiss}>Back to dashboard <DashboardIcon name="arrow" size={17} /></button>
        <button type="button" className="call-return" disabled={queuing || !canQueueAgain} onClick={onQueueAgain}>{queuing ? "Queuing…" : "Queue again"}<DashboardIcon name="language" size={17} /></button>
      </div>
      {queueError && <p className="call-requeue-error" role="alert">{queueError}</p>}
    </main>
  );
}
