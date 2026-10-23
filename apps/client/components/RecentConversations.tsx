"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import CallHistoryRow from "@/components/CallHistoryRow";
import DashboardIcon from "@/components/DashboardIcon";
import { fetchCallHistory, type CallHistoryEntry } from "@/lib/callHistory";

const PREVIEW_COUNT = 4;

type LoadState = { status: "loading" } | { status: "error" } | { status: "ok"; sessions: CallHistoryEntry[] };

// The "Recent conversations" card on the dashboard. The full list is /history.
export default function RecentConversations() {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchCallHistory(controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        // The dashboard page already sends signed-out visitors to sign-in.
        setState(result.status === "ok" ? result : { status: "error" });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "error" });
      });
    return () => controller.abort();
  }, [attempt]);

  const sessions = state.status === "ok" ? state.sessions : [];

  return (
    <section className="history-card card" id="history" aria-labelledby="history-title" aria-busy={state.status === "loading"}>
      <div className="card-heading">
        <div><h2 id="history-title">Recent conversations</h2><p>Your latest language exchanges.</p></div>
        {sessions.length ? (
          <Link className="text-button" href="/history">View all<DashboardIcon name="arrow" size={14} /></Link>
        ) : null}
      </div>

      {state.status === "loading" ? <p className="sample-caption" role="status">Loading your conversations…</p> : null}

      {state.status === "error" ? (
        <div className="history-empty">
          <p role="alert">We couldn’t load your conversations.</p>
          <button className="text-button" onClick={() => { setState({ status: "loading" }); setAttempt(attempt + 1); }}>
            Try again
          </button>
        </div>
      ) : null}

      {state.status === "ok" && sessions.length === 0 ? (
        <div className="history-empty">
          <div className="empty-conversation-art" aria-hidden="true"><span /><span /><span /></div>
          <h3>Room for a new connection.</h3>
          <p>Your conversations will appear here after your first call.</p>
        </div>
      ) : null}

      {sessions.length ? (
        <ul className="conversation-list" aria-label="Recent conversations">
          {sessions.slice(0, PREVIEW_COUNT).map(entry => <CallHistoryRow key={entry.id} entry={entry} />)}
        </ul>
      ) : null}

      <div className="history-footer"><span className="sample-caption">Your conversations, all in one place.</span><span><DashboardIcon name="headphones" size={14} />A little practice, a real connection.</span></div>
    </section>
  );
}
