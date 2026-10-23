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
  const syncRef = useRef<() => Promise<void>>(async () => {});
  const [connectionId, setConnectionId] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueueState | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);
  const entry = queue?.entry;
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
    setPending(true);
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
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn’t update the queue. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="queue-form">
      <label id="target-language-label" htmlFor="target-language">I want to practice</label>
      <div className="queue-controls">
        <SelectMenu id="target-language" labelId="target-language-label" value={entry?.target_language ?? language} onChange={onLanguageChange} options={options} placeholder="N/A — add a target language" disabled={Boolean(entry) || pending} />
        {!entry && <button className="join-button" onClick={() => void updateQueue("POST")} disabled={!connected || !queue || pending || !language || !nativeName || !profile.username}><DashboardIcon name="video" />{pending ? "Joining…" : "Join queue"}<DashboardIcon name="arrow" size={18} /></button>}
      </div>
      {entry ? (
        <div className="queue-waiting" aria-label="Queue status">
          <div className="queue-waiting-heading"><span><span className="status-dot" />Waiting in the queue</span><time aria-label="Time in queue">{elapsedLabel}</time></div>
          <p role="status">You are in the queue. Partner matching is coming soon.</p>
          {!ownsEntry && <p className="queue-owner-note">Your queue is open in another tab. Leave from that tab.</p>}
          <button className="leave-queue-button" onClick={() => void updateQueue("DELETE")} disabled={!ownsEntry || pending || !connected}>{pending ? "Leaving…" : "Leave queue"}<DashboardIcon name="close" size={14} /></button>
        </div>
      ) : (
        <p className="queue-connection-note" role="status">{!connected ? "Connecting to the queue…" : !queue ? "Checking your queue status…" : "Ready when you are. Partner matching is coming soon."}</p>
      )}
      {error && <p className="queue-error" role="alert">{error}</p>}
      {connected && !queue && !pending && <button className="text-button queue-retry" onClick={() => void syncRef.current()}>Check queue status</button>}
      <div className="queue-footnote">
        {nativeName ? <span>Your {nativeName} can help someone, too.</span> : <Link href="/profile">Add your native language in your profile.</Link>}
      </div>
      {!profile.targets.length && <p className="target-hint"><Link href="/profile">Choose a target language in your profile <DashboardIcon name="arrow" size={13} /></Link></p>}
    </div>
  );
}
