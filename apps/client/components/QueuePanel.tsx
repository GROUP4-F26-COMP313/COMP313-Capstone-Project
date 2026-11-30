"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import DashboardIcon from "@/components/DashboardIcon";
import MultiSelectMenu from "@/components/MultiSelectMenu";
import CallSession from "@/components/CallSession";
import PartnerCard from "@/components/PartnerCard";
import ReputationScore from "@/components/ReputationScore";
import { feedbackForEndedCall, type EndedCall } from "@/lib/feedbackScreen";
import { LANGUAGES, type EditableProfile, type ProficientClaim } from "@/lib/languages";

interface QueueEntry {
  id: string;
  user_id: string;
  target_languages: string[];
  joined_at: string;
  connection_id: string;
}

interface ActiveMatch {
  id: string;
  connection_id: string;
  target_language: string;
  partner: {
    user_id?: string;
    reputation: number;
    display_name: string;
    username: string;
    native_language: string;
    proficient: ProficientClaim[];
    targets: string[];
  };
}

type QueueState =
  | { status: "idle"; entry: null }
  | { status: "waiting"; entry: QueueEntry }
  | { status: "matched"; entry: null; match: ActiveMatch };

interface QueuePanelProps {
  profile: EditableProfile;
  options: { value: string; label: string; code: string; color: string }[];
  onHistoryUpdated: () => void;
  // Shares the live socket so re-request invites can use it.
  onSocket?: (socket: Socket | null) => void;
}

function languageName(tag: string) {
  return LANGUAGES.find(item => item.tag === tag)?.label ?? tag;
}

export default function QueuePanel({ profile, options, onHistoryUpdated, onSocket }: QueuePanelProps) {
  const router = useRouter();
  const socketRef = useRef<Socket | null>(null);
  const joinButtonRef = useRef<HTMLButtonElement>(null);
  const leaveButtonRef = useRef<HTMLButtonElement>(null);
  const leaveMatchButtonRef = useRef<HTMLButtonElement>(null);
  const syncRef = useRef<() => Promise<QueueState | undefined>>(async () => undefined);
  const [languages, setLanguages] = useState<string[]>(profile.targets);
  const [connectionId, setConnectionId] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueueState | null>(null);
  const [call, setCall] = useState<{ match: ActiveMatch; socket: Socket } | null>(null);
  const [feedback, setFeedback] = useState<EndedCall | null>(null);
  const callMatchId = useRef<string | null>(null);
  const feedbackGeneration = useRef(0);
  const [action, setAction] = useState<"join" | "leave-queue" | "leave-match" | null>(null);
  // For the partner pop-up responsible for which profile is open using the partner username via state to do reset it when the match changes
  const [profileFor, setProfileFor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);
  const entry = queue?.status === "waiting" ? queue.entry : null;
  const match = queue?.status === "matched" ? queue.match : call?.match ?? null;
  const pending = action !== null;
  const waiting = entry !== null;
  const matched = match !== null;
  const animated = waiting || action === "join";
  const selectedLanguages = entry?.target_languages ?? languages;
  const targetNames = selectedLanguages.map(languageName).join(" or ");
  const greeting = selectedLanguages[0] === "es" ? "¡hola!" : selectedLanguages[0] === "fr" ? "salut!" : "hello!";
  const connected = connectionId !== null;
  const ownsEntry = Boolean(entry && entry.connection_id === connectionId);
  const ownsMatch = Boolean(match && match.connection_id === connectionId);
  const joinedAt = entry?.joined_at;
  const nativeName = profile.native_language ? languageName(profile.native_language) : null;
  const elapsed = entry ? Math.max(0, Math.floor((now - Date.parse(entry.joined_at)) / 1000)) : 0;
  const elapsedLabel = `${Math.floor(elapsed / 60).toString().padStart(2, "0")}:${(elapsed % 60).toString().padStart(2, "0")}`;

  useEffect(() => {
    const socket = io({ path: "/api/socket.io", addTrailingSlash: false, withCredentials: true });
    socketRef.current = socket;
    onSocket?.(socket);
    let active = true;
    let requestSequence = 0;

    function receive(state: QueueState) {
      setNow(Date.now());
      setQueue(state);
      setError("");
      if (state.status === "matched" && state.match.connection_id === socket.id) {
        if (callMatchId.current !== state.match.id) {
          feedbackGeneration.current += 1;
          setFeedback(null);
        }
        callMatchId.current = state.match.id;
        setCall(current => current?.match.id === state.match.id ? current : { match: state.match, socket });
      }
    }

    async function openFeedback(matchId: string, sessionId: string) {
      const generation = feedbackGeneration.current;
      try {
        const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, { credentials: "include", cache: "no-store" });
        if (!active || !response.ok || generation !== feedbackGeneration.current || callMatchId.current !== matchId) return;
        const body = await response.json() as { call?: EndedCall | null };
        const screen = feedbackForEndedCall(body.call) ? body.call : null;
        if (!active || !screen || generation !== feedbackGeneration.current || callMatchId.current !== matchId) return;
        setFeedback(screen);
      } catch {
        // No ended call to show. The hang-up screen stays as it is, and nothing is stored.
      }
    }

    async function syncQueue() {
      const sequence = ++requestSequence;
      try {
        const response = await fetch("/api/queue", { credentials: "include", cache: "no-store" });
        if (!response.ok) throw new Error("Could not load queue status.");
        const state: QueueState = await response.json();
        if (active && socket.connected && sequence === requestSequence) {
          receive(state);
          return state;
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
      void syncQueue();
      onHistoryUpdated();
    });
    socket.on("queue.state", (state: QueueState) => {
      requestSequence++;
      receive(state);
    });
    socket.on("queue.restricted", (reason: { error_code: string; message: string }) => {
      setError(reason.message);
      if (reason.error_code === "GUIDELINES_REQUIRED") router.replace("/guidelines");
    });
    socket.on("call.history.updated", (payload: { match_id?: unknown; session_id?: unknown }) => {
      onHistoryUpdated();
      if (typeof payload?.match_id === "string" && typeof payload.session_id === "string") {
        void openFeedback(payload.match_id, payload.session_id);
      }
    });
    socket.on("disconnect", () => {
      requestSequence++;
      setConnectionId(null);
      setQueue(current => current?.status === "matched" ? current : null);
    });
    socket.on("connect_error", () => {
      setConnectionId(null);
      setQueue(current => current?.status === "matched" ? current : null);
      setError("The live connection is unavailable. Reconnecting…");
    });

    return () => {
      active = false;
      syncRef.current = async () => undefined;
      socket.disconnect();
      socketRef.current = null;
      onSocket?.(null);
    };
  }, [onHistoryUpdated, router, onSocket]);

  useEffect(() => {
    if (!joinedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [joinedAt]);

  async function updateQueue(nextAction: "join" | "leave-queue" | "leave-match") {
    const socket = socketRef.current;
    if (!socket?.connected || !socket.id || pending || (nextAction === "join" && !languages.length)) return;
    setAction(nextAction);
    setError("");
    let state: QueueState | undefined;
    try {
      const response = await fetch(nextAction === "leave-match" ? "/api/match" : "/api/queue", {
        method: nextAction === "join" ? "POST" : "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connection_id: socket.id, ...(nextAction === "join" ? { target_languages: languages } : {}) }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        if (body?.error_code === "GUIDELINES_REQUIRED") {
          router.replace("/guidelines");
          return;
        }
        await syncRef.current();
        throw new Error(body?.message || "We couldn’t update your status. Please try again.");
      }
      state = await syncRef.current();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn’t update your status. Please try again.");
    } finally {
      setAction(null);
    }
    if (state) window.requestAnimationFrame(() => {
      const button = state.status === "matched" ? leaveMatchButtonRef : state.status === "waiting" ? leaveButtonRef : joinButtonRef;
      button.current?.focus({ preventScroll: true });
    });
    return state;
  }

  function leaveCall() {
    feedbackGeneration.current += 1;
    callMatchId.current = null;
    setFeedback(null);
    setCall(null);
    void syncRef.current();
  }

  async function queueAgain() {
    if (!call) return;
    const previousMatchId = call.match.id;
    const state = await updateQueue("join");
    if (state) {
      feedbackGeneration.current += 1;
      callMatchId.current = null;
      setFeedback(null);
      setCall(current => current?.match.id === previousMatchId ? null : current);
    }
  }

  return (
    <section className={`practice-card animated-practice ${animated ? "is-queuing" : ""} ${waiting ? "has-entry" : ""} ${matched ? "has-match" : ""}`} aria-labelledby={matched ? "partner-title" : "practice-title"}>
      <div className="practice-topline">
        <span className="section-kicker"><span className="tiny-spark">✦</span> YOUR NEXT CONVERSATION</span>
        <span className="one-to-one"><DashboardIcon name="language" size={14} />1-to-1 practice</span>
      </div>
      <div className="practice-body-stage">
        <div className="practice-queue-stage" aria-hidden={matched} inert={matched}>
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
              <p>Looking for someone to practice {targetNames} with.<br />Someone whose language goals fit yours, too.</p>
            </div>
          </div>

          <div className="queue-form">
            <div className="queue-label-row">
              <span id="target-language-label">I want to practice</span>
              <span className="queue-timer" aria-hidden={!waiting}><DashboardIcon name="clock" size={12} /><time aria-label="Time in queue">{elapsedLabel}</time></span>
            </div>
            <div className="queue-controls">
              <MultiSelectMenu value={selectedLanguages} options={options} onChange={setLanguages} disabled={waiting || matched || pending} />
              <div className="queue-action-slot">
                <button ref={joinButtonRef} className="join-button" onClick={() => void updateQueue("join")} inert={waiting} aria-hidden={waiting} disabled={!connected || !queue || pending || !languages.length || !nativeName || !profile.username}>
                  {action === "join" ? <span className="queue-button-spinner" aria-hidden="true" /> : <DashboardIcon name="language" />}{action === "join" ? "Joining…" : "Join queue"}<DashboardIcon name="arrow" size={18} />
                </button>
                <button ref={leaveButtonRef} className="leave-queue-button" onClick={() => void updateQueue("leave-queue")} inert={!waiting} aria-hidden={!waiting} disabled={!ownsEntry || pending || !connected}>
                  {action === "leave-queue" ? "Leaving…" : "Leave queue"}<DashboardIcon name="close" size={14} />
                </button>
              </div>
            </div>
            <div className="queue-status-line" role="status" aria-live="polite">
              <span className={`status-dot ${waiting ? "queue-pulse" : ""}`} />
              <span>{waiting ? "Waiting for a compatible partner" : action === "join" ? "Getting your spot ready…" : !connected ? "Connecting to the queue…" : !queue ? "Checking your queue status…" : !languages.length ? "Choose at least one language to join." : "Ready for a little conversation?"}</span>
            </div>
            <div className="queue-caption-slot">
              <p>{waiting && !ownsEntry ? "Your queue is open in another tab. Leave from that tab." : "We only match people who speak a language the other wants to practice. No time limit."}</p>
            </div>
            <div className="queue-footnote">
              {nativeName ? <span>Your {nativeName} can help someone, too.</span> : <Link href="/profile">Add your native language in your profile.</Link>}
            </div>
            {!profile.targets.length && <p className="target-hint"><Link href="/profile">Choose a target language in your profile <DashboardIcon name="arrow" size={13} /></Link></p>}
          </div>
        </div>

        {match && <div className="partner-stage" role="status" aria-live="polite">
          <div className="partner-found-mark" aria-hidden="true"><DashboardIcon name="check" size={25} /></div>
          <div className="practice-content">
            <span className="partner-eyebrow">YOUR LANGUAGES ALIGN</span>
            <h2 id="partner-title">Partner found</h2>
            <p>You’re practicing {languageName(match.target_language)}.<br />You both speak a language the other wants to learn.</p>
          </div>
          <div className="partner-card">
            <div className="partner-heading"><span className="partner-avatar" aria-hidden="true">{Array.from(match.partner.display_name.trim())[0]?.toUpperCase() || "?"}</span><div><span>MEET YOUR PARTNER</span><h3>{match.partner.display_name}</h3></div><button type="button" className="partner-profile-button" aria-label={`View profile of ${match.partner.display_name}`} aria-haspopup="dialog" onClick={() => setProfileFor(match.partner.username)}>View profile</button></div>
            <dl className="partner-details">
              <div><dt>Reputation</dt><dd><ReputationScore value={match.partner.reputation} /></dd></div>
              <div><dt>Native language</dt><dd>{languageName(match.partner.native_language)}</dd></div>
              <div><dt>Also speaks</dt><dd>{match.partner.proficient.length ? <ul className="partner-proficient">{match.partner.proficient.map(claim => <li key={claim.language}><strong>{languageName(claim.language)}</strong><span>{claim.claimed_cefr}</span><span className={claim.verified ? "partner-verified" : "partner-unverified"}>{claim.verified ? "Verified" : "Unverified"}</span></li>)}</ul> : "N/A"}</dd></div>
              <div><dt>Wants to practice</dt><dd>{match.partner.targets.map(languageName).join(", ") || "N/A"}</dd></div>
            </dl>
          </div>
          <PartnerCard username={match.partner.username} open={profileFor === match.partner.username} onClose={() => setProfileFor(null)} />
          {call && <CallSession key={call.match.id} match={call.match} socket={call.socket} displayName={profile.display_name} feedback={feedback} onDismiss={leaveCall} onQueueAgain={() => { void queueAgain(); }} queuing={pending} canQueueAgain={connected && queue?.status === "idle" && languages.length > 0} queueError={error} />}
          <button ref={leaveMatchButtonRef} className="leave-match-button" onClick={() => void updateQueue("leave-match")} disabled={!ownsMatch || pending || !connected}>{action === "leave-match" ? "Leaving…" : "Leave match"}<DashboardIcon name="close" size={14} /></button>
          <p className="partner-caption">{!ownsMatch ? "Your match is open in another tab. Leave from that tab." : "Your call starts automatically. You can leave at any time."}</p>
        </div>}
      </div>
      <div className="queue-feedback">
        {error && <p className="queue-error" role="alert">{error}</p>}
        {connected && !queue && !pending && <button className="text-button queue-retry" onClick={() => void syncRef.current()}>Check queue status</button>}
      </div>
      <div className="practice-bottom"><DashboardIcon name="shield" size={15} /><span>One person. An open mind. A shared conversation.</span></div>
    </section>
  );
}
