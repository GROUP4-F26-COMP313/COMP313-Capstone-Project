"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Socket } from "socket.io-client";
import {
  acceptInvite,
  declineInvite,
  InviteApiError,
  sendInvite,
  type IncomingInvite,
  type InviteOutcome,
} from "@/lib/invites";

// Re-request invites (19.1 call, 19.3 accept, 19.2 decline). They work while the
// dashboard is open, because the call screen and its socket live there.
// Accepting starts the call through the normal match flow: the queue panel
// receives the match and opens the call screen.

interface CallInviteValue {
  callAgain: (sessionId: string, name: string) => void;
}

const CallInviteContext = createContext<CallInviteValue | null>(null);

// Null outside the dashboard, where calling someone again is not offered.
export function useCallInvite() {
  return useContext(CallInviteContext);
}

type Outgoing =
  | { status: "calling"; inviteId: string | null; name: string; expiresAt: number }
  | { status: "ended"; name: string; message: string };

function secondsLeft(expiresAt: number, now: number) {
  return Math.max(0, Math.ceil((expiresAt - now) / 1000));
}

const buttonBase = "rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-60";

export function CallInviteProvider({ socket, children }: { socket: Socket | null; children: ReactNode }) {
  const [outgoing, setOutgoing] = useState<Outgoing | null>(null);
  const [incoming, setIncoming] = useState<IncomingInvite | null>(null);
  const [answering, setAnswering] = useState(false);
  const [incomingError, setIncomingError] = useState("");
  const [now, setNow] = useState(() => Date.now());

  // Countdown for whichever prompt is showing.
  const ticking = outgoing?.status === "calling" || incoming !== null;
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [ticking]);

  // "No response" and errors fade out on their own.
  useEffect(() => {
    if (outgoing?.status !== "ended") return;
    const timer = window.setTimeout(() => setOutgoing(null), 6000);
    return () => window.clearTimeout(timer);
  }, [outgoing]);

  useEffect(() => {
    if (!socket) return;
    function received(invite: IncomingInvite) {
      setIncomingError("");
      setNow(Date.now());
      setIncoming(invite);
    }
    function closed(payload: { invite_id?: string }) {
      setIncoming((current) => (current && current.invite_id === payload?.invite_id ? null : current));
    }
    function result(payload: { invite_id?: string; outcome?: InviteOutcome }) {
      setOutgoing((current) => {
        if (current?.status !== "calling" || (current.inviteId && current.inviteId !== payload?.invite_id)) return current;
        // Accepted: the call screen opens from the match itself.
        if (payload.outcome === "accepted") return null;
        return { status: "ended", name: current.name, message: `${current.name} didn’t answer.` };
      });
    }
    socket.on("invite.received", received);
    socket.on("invite.closed", closed);
    socket.on("invite.result", result);
    return () => {
      socket.off("invite.received", received);
      socket.off("invite.closed", closed);
      socket.off("invite.result", result);
    };
  }, [socket]);

  const callAgain = useCallback((sessionId: string, name: string) => {
    if (!socket?.connected || !socket.id) {
      setOutgoing({ status: "ended", name, message: "Reconnecting… try again in a moment." });
      return;
    }
    setNow(Date.now());
    setOutgoing({ status: "calling", inviteId: null, name, expiresAt: Date.now() + 30_000 });
    sendInvite(sessionId, socket.id)
      .then((sent) => {
        setOutgoing((current) =>
          current?.status === "calling" && current.inviteId === null
            ? { ...current, inviteId: sent.invite_id, expiresAt: Date.parse(sent.expires_at) }
            : current,
        );
      })
      .catch((error: unknown) => {
        const message = error instanceof InviteApiError && error.status === 429
          ? `You called ${name} recently. Try again in a few minutes.`
          : error instanceof Error ? error.message : "Calling is temporarily unavailable.";
        setOutgoing({ status: "ended", name, message });
      });
  }, [socket]);

  async function answer(accept: boolean) {
    if (!incoming || answering) return;
    setAnswering(true);
    setIncomingError("");
    try {
      if (accept) {
        if (!socket?.id) throw new Error("Reconnecting… try again in a moment.");
        await acceptInvite(incoming.invite_id, socket.id);
      } else {
        await declineInvite(incoming.invite_id);
      }
      setIncoming(null);
    } catch {
      setIncomingError("This call is no longer available.");
      window.setTimeout(() => setIncoming(null), 3000);
    } finally {
      setAnswering(false);
    }
  }

  const incomingName = incoming?.from.display_name || incoming?.from.username || "A previous partner";

  return (
    <CallInviteContext.Provider value={{ callAgain }}>
      {children}
      {incoming && (
        <div
          role="alertdialog"
          aria-labelledby="call-invite-title"
          className="fixed bottom-6 right-6 z-50 w-[min(22rem,calc(100%-2rem))] rounded-2xl border border-[#e3d7c6] bg-[#fffdf8] p-5 text-[#1c1915] shadow-[0_18px_50px_rgba(58,36,16,0.18)]"
        >
          <h2 id="call-invite-title" className="font-serif text-xl font-medium">
            {incomingName} wants to talk again
          </h2>
          <p className="mt-1 text-sm text-[#6e655c]">
            {incomingError || `Answer within ${secondsLeft(Date.parse(incoming.expires_at), now)} seconds.`}
          </p>
          {!incomingError && (
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className={buttonBase}
                style={{ background: "#486e42", color: "#fff" }}
                disabled={answering}
                onClick={() => void answer(true)}
              >
                Accept
              </button>
              <button
                type="button"
                className={`${buttonBase} border border-[#e3d7c6]`}
                style={{ background: "transparent", color: "#1c1915" }}
                disabled={answering}
                onClick={() => void answer(false)}
              >
                Decline
              </button>
            </div>
          )}
        </div>
      )}
      {outgoing && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full border border-[#e3d7c6] bg-[#fffdf8] px-5 py-3 text-sm text-[#1c1915] shadow-[0_18px_50px_rgba(58,36,16,0.18)]"
        >
          {outgoing.status === "calling"
            ? `Calling ${outgoing.name}… ${secondsLeft(outgoing.expiresAt, now)}s`
            : outgoing.message}
        </div>
      )}
    </CallInviteContext.Provider>
  );
}
