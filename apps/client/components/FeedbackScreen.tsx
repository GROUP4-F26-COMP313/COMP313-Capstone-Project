"use client";

import DashboardIcon from "./DashboardIcon";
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
  const ended = feedbackForEndedCall(call) ? call : null;
  if (!ended) return null;
  const partner = ended.partner;
  const name = partner.display_name;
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
      <div className="call-ended-actions">
        <button type="button" className="call-return is-secondary" disabled={queuing} onClick={onDismiss}>Back to dashboard <DashboardIcon name="arrow" size={17} /></button>
        <button type="button" className="call-return" disabled={queuing || !canQueueAgain} onClick={onQueueAgain}>{queuing ? "Queuing…" : "Queue again"}<DashboardIcon name="language" size={17} /></button>
      </div>
      {queueError && <p className="call-requeue-error" role="alert">{queueError}</p>}
    </main>
  );
}
