"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import CallHistoryRow from "@/components/CallHistoryRow";
import DashboardIcon from "@/components/DashboardIcon";
import { fetchCallHistory, type CallHistoryEntry } from "@/lib/callHistory";
import "../dashboard/dashboard.css";
import "./history.css";

type LoadState = { status: "loading" } | { status: "error" } | { status: "ok"; sessions: CallHistoryEntry[] };

export default function HistoryPage() {
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchCallHistory(controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        if (result.status === "unauthenticated") {
          router.replace("/");
          return;
        }
        setState(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: "error" });
      });
    return () => controller.abort();
  }, [router, attempt]);

  return (
    <div className="holathere-dashboard history-page">
      <header className="history-page-header">
        <Link className="brand" href="/dashboard" aria-label="HolaThere dashboard">
          <span className="brand-mark">h<span>“</span></span>
          <span>hola<span className="brand-there">there</span><span className="brand-dot">.</span></span>
        </Link>
        <Link className="text-button" href="/dashboard">Back to dashboard</Link>
      </header>

      <main>
        <section className="history-card card" aria-labelledby="history-page-title" aria-busy={state.status === "loading"}>
          <div className="card-heading">
            <div>
              <h1 id="history-page-title">Your conversations</h1>
              <p>Every call you’ve had, newest first.</p>
            </div>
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

          {state.status === "ok" && state.sessions.length === 0 ? (
            <div className="history-empty">
              <div className="empty-conversation-art" aria-hidden="true"><span /><span /><span /></div>
              <h3>No conversations yet.</h3>
              <p>Find a partner from your dashboard to start your first one.</p>
            </div>
          ) : null}

          {state.status === "ok" && state.sessions.length ? (
            <ul className="conversation-list" aria-label="Your conversations">
              {state.sessions.map(entry => <CallHistoryRow key={entry.id} entry={entry} />)}
            </ul>
          ) : null}

          <div className="history-footer">
            <span className="sample-caption">Showing up to your 50 most recent conversations.</span>
            <span><DashboardIcon name="headphones" size={14} />A little practice, a real connection.</span>
          </div>
        </section>
      </main>
    </div>
  );
}
