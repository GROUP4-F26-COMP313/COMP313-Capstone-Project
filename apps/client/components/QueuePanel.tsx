"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import DashboardIcon from "@/components/DashboardIcon";
import SelectMenu from "@/components/SelectMenu";
import { LANGUAGES, type EditableProfile } from "@/lib/languages";

interface QueueEntry {
  id: string;
  user_id: string;
  target_language: string;
  joined_at: string;
  connection_id: string;
}

type QueueState = { status: "idle"; entry: null } | { status: "waiting"; entry: QueueEntry };

interface QueuePanelProps {
  profile: EditableProfile;
  language: string;
  onLanguageChange: (language: string) => void;
  options: { value: string; label: string; detail: string; code: string; color: string }[];
}

export default function QueuePanel({ profile, language, onLanguageChange, options }: QueuePanelProps) {
  const socketRef = useRef<Socket | null>(null);
  const joinButtonRef = useRef<HTMLButtonElement>(null);
  const leaveButtonRef = useRef<HTMLButtonElement>(null);
  const syncRef = useRef<() => Promise<void>>(async () => {});
  const [connectionId, setConnectionId] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueueState | null>(null);
  const [action, setAction] = useState<"POST" | "DELETE" | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);
  const entry = queue?.entry;
  const pending = action !== null;
  const waiting = Boolean(entry);
  const animated = waiting || action === "POST";
  const targetLanguage = entry?.target_language ?? language;
  const targetName = LANGUAGES.find(item => item.tag === targetLanguage)?.label ?? "your language";
  const greeting = targetLanguage === "es" ? "¡hola!" : targetLanguage === "fr" ? "salut!" : "hello!";
  const connected = connectionId !== null;
  const ownsEntry = Boolean(entry && entry.connection_id === connectionId);
  const joinedAt = entry?.joined_at;
  const nativeName = LANGUAGES.find(item => item.tag === profile.native_language)?.label;
  const elapsed = entry ? Math.max(0, Math.floor((now - Date.parse(entry.joined_at)) / 1000)) : 0;
  const elapsedLabel = `${Math.floor(elapsed / 60).toString().padStart(2, "0")}:${(elapsed % 60).toString().padStart(2, "0")}`;

  useEffect(() => {
    const socket = io({ path: "/api/socket.io", addTrailingSlash: false, withCredentials: true });
    socketRef.current = socket;
    let active = true;
    let requestSequence = 0;

    async function syncQueue() {
      const sequence = ++requestSequence;
      try {
        const response = await fetch("/api/queue", { credentials: "include", cache: "no-store" });
        if (!response.ok) throw new Error("Could not load queue status.");
        const state: QueueState = await response.json();
        if (active && socket.connected && sequence === requestSequence) {
          setNow(Date.now());
          setQueue(state);
          setError("");
        }
      } catch {
        if (active && sequence === requestSequence) {
          setQueue(null);
          setError("We couldn’t check the queue. Try reconnecting.");
        }
      }
    }

    syncRef.current = syncQueue;
    socket.on("connect", () => {
      setConnectionId(socket.id ?? null);
      setQueue(null);
      void syncQueue();
    });
    socket.on("queue.state", (state: QueueState) => {
      // A live update is newer than any status request already in flight.
      requestSequence++;
      setNow(Date.now());
      setQueue(state);
      setError("");
    });
    socket.on("disconnect", () => {
      requestSequence++;
      setConnectionId(null);
      setQueue(null);
    });
    socket.on("connect_error", () => {
      setConnectionId(null);
      setQueue(null);
      setError("The live connection is unavailable. Reconnecting…");
    });

    return () => {
      active = false;
      syncRef.current = async () => {};
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!joinedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [joinedAt]);

  async function updateQueue(method: "POST" | "DELETE") {
    const socket = socketRef.current;
    if (!socket?.connected || !socket.id || pending) return;
    setAction(method);
    setError("");
    try {
      const response = await fetch("/api/queue", {
        method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connection_id: socket.id, ...(method === "POST" ? { target_language: language } : {}) }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        await syncRef.current();
        throw new Error(body?.message || "We couldn’t update the queue. Please try again.");
      }
      await syncRef.current();
      window.requestAnimationFrame(() => {
        (method === "POST" ? leaveButtonRef : joinButtonRef).current?.focus({ preventScroll: true });
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn’t update the queue. Please try again.");
    } finally {
      setAction(null);
    }
  }

  return (
    <section className={`practice-card animated-practice ${animated ? "is-queuing" : ""} ${waiting ? "has-entry" : ""}`} aria-labelledby="practice-title">
      <div className="practice-topline">
        <span className="section-kicker"><span className="tiny-spark">✦</span> YOUR NEXT CONVERSATION</span>
        <span className="one-to-one"><DashboardIcon name="video" size={14} />1-to-1 practice</span>
      </div>
      <div className="conversation-art" aria-hidden="true">
        <div className="conversation-glow" />
        <div className="orbit orbit-one" /><div className="orbit orbit-two" />
        <span className="orbit-traveler" />
        <span className="art-dot dot-one" /><span className="art-dot dot-two" /><span className="art-spark">✧</span>
        <div className="speech speech-front">
          <span className="speech-greeting">hello.</span>
          <span className="speech-typing"><i /><i /><i /></span>
          <span className="speech-smile">⌣</span>
        </div>
        <div className="speech speech-back">{greeting}</div><span className="art-plus">+</span>
      </div>

      <div className="practice-copy-stage">
        <div className="practice-content practice-copy-idle" aria-hidden={waiting}>
          <h2 id={!waiting ? "practice-title" : undefined}>A conversation can change your day.</h2>
          <p>Meet someone who speaks your language.<br />And help them discover yours.</p>
        </div>
        <div className="practice-content practice-copy-waiting" aria-hidden={!waiting}>
          <h2 id={waiting ? "practice-title" : undefined}>Make room for a new hello.</h2>
          <p>You’re in the {targetName} practice queue.<br />Settle in. Stay curious. Make yourself comfortable.</p>
        </div>
      </div>

      <div className="queue-form">
        <div className="queue-label-row">
          <label id="target-language-label" htmlFor="target-language">I want to practice</label>
          <span className="queue-timer" aria-hidden={!waiting}><DashboardIcon name="clock" size={12} /><time aria-label="Time in queue">{elapsedLabel}</time></span>
        </div>
        <div className="queue-controls">
          <SelectMenu id="target-language" labelId="target-language-label" value={targetLanguage} onChange={onLanguageChange} options={options} placeholder="N/A — add a target language" disabled={waiting || pending} />
          <div className="queue-action-slot">
            <button ref={joinButtonRef} className="join-button" onClick={() => void updateQueue("POST")} inert={waiting} aria-hidden={waiting} disabled={!connected || !queue || pending || !language || !nativeName || !profile.username}>
              {action === "POST" ? <span className="queue-button-spinner" aria-hidden="true" /> : <DashboardIcon name="video" />}{action === "POST" ? "Joining…" : "Join queue"}<DashboardIcon name="arrow" size={18} />
            </button>
            <button ref={leaveButtonRef} className="leave-queue-button" onClick={() => void updateQueue("DELETE")} inert={!waiting} aria-hidden={!waiting} disabled={!ownsEntry || pending || !connected}>
              {action === "DELETE" ? "Leaving…" : "Leave queue"}<DashboardIcon name="close" size={14} />
            </button>
          </div>
        </div>
        <div className="queue-status-line" role="status" aria-live="polite">
          <span className={`status-dot ${waiting ? "queue-pulse" : ""}`} />
          <span>{waiting ? "Waiting in the queue" : action === "POST" ? "Getting your spot ready…" : !connected ? "Connecting to the queue…" : !queue ? "Checking your queue status…" : "Ready for a little conversation?"}</span>
        </div>
        <div className="queue-caption-slot">
          <p>{waiting && !ownsEntry ? "Your queue is open in another tab. Leave from that tab." : "Partner matching is coming soon."}</p>
        </div>
        <div className="queue-feedback">
          {error && <p className="queue-error" role="alert">{error}</p>}
          {connected && !queue && !pending && <button className="text-button queue-retry" onClick={() => void syncRef.current()}>Check queue status</button>}
        </div>
        <div className="queue-footnote">
          {nativeName ? <span>Your {nativeName} can help someone, too.</span> : <Link href="/profile">Add your native language in your profile.</Link>}
        </div>
        {!profile.targets.length && <p className="target-hint"><Link href="/profile">Choose a target language in your profile <DashboardIcon name="arrow" size={13} /></Link></p>}
      </div>
      <div className="practice-bottom"><DashboardIcon name="shield" size={15} /><span>One person. An open mind. A shared conversation.</span></div>
    </section>
  );
}
