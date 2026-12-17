"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import {
  GROUP_INVITE_WINDOW_SECONDS,
  GroupCallApiError,
  MAX_GROUP_INVITEES,
  acceptGroupInvite,
  declineGroupInvite,
  getGroupCall,
  leaveGroupCall,
  listenToGroupCall,
  sendGroupInvites,
  setGroupMedia,
  type GroupEndReason,
  type GroupInviteOutcome,
  type GroupInviteReceived,
  type GroupSnapshot,
} from "@/lib/groupCall";
import "./groupInvitePanel.css";

export interface GroupFriend {
  id: string;
  name: string;
}

interface Outgoing {
  groupId: string;
  expiresAt: number;
  invitees: { inviteId: string; userId: string }[];
}

const endedText: Record<GroupEndReason, string> = {
  too_few_participants: "The group call ended because fewer than two people were left.",
  no_response: "No one answered, so the group call did not start.",
};

function secondsLeft(expiresAt: number, now: number) {
  return Math.max(0, Math.ceil((expiresAt - now) / 1000));
}

// Invites, answers and membership for a group call. It does not carry audio or
// video: the call screen is not built yet (docs/group-call-handoff.md).
export default function GroupInvitePanel({
  friends,
  currentUserId,
}: {
  friends: GroupFriend[];
  currentUserId: string;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [outgoing, setOutgoing] = useState<Outgoing | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, GroupInviteOutcome>>({});
  const [group, setGroup] = useState<GroupSnapshot | null>(null);
  const [incoming, setIncoming] = useState<GroupInviteReceived | null>(null);
  const [endedMessage, setEndedMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const groupId = useRef<string | null>(null);
  const socketRef = useRef<Socket | null>(null);

  const nameOf = useCallback(
    (userId: string) =>
      userId === currentUserId
        ? "You"
        : (friends.find((friend) => friend.id === userId)?.name ?? "Friend"),
    [friends, currentUserId],
  );

  const inGroup = group !== null && group.state !== "ended";

  // Live updates arrive on the signed-in user's socket.
  useEffect(() => {
    const socket = io({ path: "/api/socket.io", addTrailingSlash: false, withCredentials: true });
    socketRef.current = socket;

    function refresh(id: string) {
      getGroupCall(id).then(setGroup).catch(() => {});
    }

    const stop = listenToGroupCall(socket, {
      "group.invite.received": (invite) => setIncoming(invite),
      "group.invite.closed": ({ invite_id }) =>
        setIncoming((current) => (current?.invite_id === invite_id ? null : current)),
      "group.invite.result": ({ user_id, outcome }) =>
        setOutcomes((current) => ({ ...current, [user_id]: outcome })),
      "group.ready": (snapshot) => {
        groupId.current = snapshot.group_id;
        setGroup(snapshot);
        setEndedMessage("");
      },
      "group.joined": ({ group_id }) => refresh(group_id),
      "group.left": ({ group_id }) => refresh(group_id),
      "group.media": ({ user_id, muted, camera_off }) =>
        setGroup((current) =>
          current && {
            ...current,
            participants: current.participants.map((row) =>
              row.user_id === user_id ? { ...row, muted, camera_off } : row,
            ),
          },
        ),
      "group.ended": ({ group_id, reason }) => {
        if (groupId.current !== group_id) return;
        // The sender's list stays on screen, so "no response" can be read.
        setGroup(null);
        setEndedMessage(endedText[reason]);
      },
    });

    return () => {
      stop();
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  // One clock for both countdowns.
  const counting = (outgoing !== null && !inGroup && !endedMessage) || incoming !== null;
  useEffect(() => {
    if (!counting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [counting]);

  function problem(caught: unknown) {
    if (caught instanceof GroupCallApiError) return caught.message;
    return "Something went wrong. Try again.";
  }

  async function start() {
    if (busy || selected.length === 0) return;
    setBusy(true);
    setError("");
    setEndedMessage("");
    setOutcomes({});
    try {
      const sent = await sendGroupInvites(selected);
      groupId.current = sent.group_id;
      setNow(Date.now());
      setOutgoing({
        groupId: sent.group_id,
        expiresAt: Date.parse(sent.expires_at),
        invitees: sent.invites.map((row) => ({ inviteId: row.invite_id, userId: row.user_id })),
      });
    } catch (caught) {
      setError(problem(caught));
    } finally {
      setBusy(false);
    }
  }

  async function answer(accept: boolean) {
    if (!incoming || busy) return;
    setBusy(true);
    setError("");
    try {
      if (accept) {
        const snapshot = await acceptGroupInvite(incoming.invite_id);
        groupId.current = snapshot.group_id;
        setGroup(snapshot);
        setEndedMessage("");
      } else {
        await declineGroupInvite(incoming.invite_id);
      }
      setIncoming(null);
    } catch (caught) {
      setError(problem(caught));
      setIncoming(null);
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    if (!group || busy) return;
    setBusy(true);
    setError("");
    try {
      await leaveGroupCall(group.group_id);
      setGroup(null);
      setOutgoing(null);
      setOutcomes({});
      setEndedMessage("You left the group call.");
    } catch (caught) {
      setError(problem(caught));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(field: "muted" | "camera_off") {
    const me = group?.participants.find((row) => row.user_id === currentUserId);
    if (!group || !me || busy) return;
    setError("");
    try {
      setGroup(await setGroupMedia(group.group_id, { [field]: !me[field] }));
    } catch (caught) {
      setError(problem(caught));
    }
  }

  function pick(id: string) {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : current.length < MAX_GROUP_INVITEES
          ? [...current, id]
          : current,
    );
  }

  const waiting = outgoing !== null && !inGroup && !endedMessage;
  const finished = outgoing !== null && !inGroup && endedMessage !== "";
  const invitees = outgoing?.invitees ?? [];
  const left = outgoing ? secondsLeft(outgoing.expiresAt, now) : 0;
  const me = group?.participants.find((row) => row.user_id === currentUserId);

  return (
    <section className="card group-invite-panel" aria-label="Group call">
      <div className="card-heading">
        <div>
          <h2>Group call</h2>
          <p>
            Invite 1 to {MAX_GROUP_INVITEES} friends. Each has {GROUP_INVITE_WINDOW_SECONDS} seconds to
            answer.
          </p>
        </div>
      </div>

      {incoming && (
        <div className="group-invite-incoming" role="alertdialog" aria-label="Group call invite">
          <p>
            <strong>{incoming.from.display_name}</strong> invited you to a group call
            {" "}({secondsLeft(Date.parse(incoming.expires_at), now)}s left).
          </p>
          <button type="button" disabled={busy} onClick={() => void answer(true)}>Accept</button>
          <button type="button" disabled={busy} onClick={() => void answer(false)}>Decline</button>
        </div>
      )}

      {error && <p className="friends-error" role="alert">{error}</p>}
      {endedMessage && !inGroup && <p className="friends-message" role="status">{endedMessage}</p>}

      {!inGroup && !waiting && !finished && (
        <>
          <fieldset className="group-invite-friends">
            <legend>Choose friends ({selected.length} of {MAX_GROUP_INVITEES})</legend>
            {friends.map((friend) => {
              const checked = selected.includes(friend.id);
              return (
                <label key={friend.id}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && selected.length >= MAX_GROUP_INVITEES}
                    onChange={() => pick(friend.id)}
                  />
                  {friend.name}
                </label>
              );
            })}
          </fieldset>
          <button
            type="button"
            className="text-button"
            disabled={busy || selected.length === 0}
            onClick={() => void start()}
          >
            Start group call
          </button>
        </>
      )}

      {(waiting || finished) && (
        <div className="group-invite-waiting" aria-live="polite">
          {waiting && <p>{left > 0 ? `Waiting for answers… ${left}s` : "Time is up."}</p>}
          <ul>
            {invitees.map((row) => {
              const outcome = outcomes[row.userId];
              return (
                <li key={row.userId}>
                  {nameOf(row.userId)}:{" "}
                  {outcome === "accepted"
                    ? "joined"
                    : outcome === "no_response" || left === 0 || finished
                      ? "no response"
                      : "waiting"}
                </li>
              );
            })}
          </ul>
          {finished && (
            <button type="button" className="text-button" onClick={() => { setOutgoing(null); setOutcomes({}); setEndedMessage(""); setSelected([]); }}>
              Start another
            </button>
          )}
        </div>
      )}

      {inGroup && group && (
        <div className="group-invite-call">
          <p>
            {group.state === "ready" ? "Group call ready" : "Inviting"} · {group.participants.length} of{" "}
            {group.max_participants} people
          </p>
          <ul aria-label="Participants">
            {group.participants.map((row) => (
              <li key={row.user_id}>
                {nameOf(row.user_id)}: {row.muted ? "muted" : "mic on"}, {row.camera_off ? "camera off" : "camera on"}
              </li>
            ))}
          </ul>
          {invitees.some((row) => outcomes[row.userId] === "no_response") && (
            <ul aria-label="No response">
              {invitees.filter((row) => outcomes[row.userId] === "no_response").map((row) => (
                <li key={row.userId}>{nameOf(row.userId)}: no response</li>
              ))}
            </ul>
          )}
          <p className="group-invite-note">Audio and video are not connected yet.</p>
          <div className="group-invite-actions">
            <button type="button" disabled={busy || !me} onClick={() => void toggle("muted")}>
              {me?.muted ? "Unmute" : "Mute"}
            </button>
            <button type="button" disabled={busy || !me} onClick={() => void toggle("camera_off")}>
              {me?.camera_off ? "Camera on" : "Camera off"}
            </button>
            <button type="button" className="group-invite-leave" disabled={busy} onClick={() => void leave()}>
              Leave
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
