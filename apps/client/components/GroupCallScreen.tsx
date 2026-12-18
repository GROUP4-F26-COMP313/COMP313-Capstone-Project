"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Socket } from "socket.io-client";
import { MAX_GROUP_PARTICIPANTS, type GroupParticipant } from "@/lib/groupCall";
import { useGroupCall } from "@/lib/useGroupCall";
import type { GroupSignalInbox } from "@/lib/groupSignalInbox";
import "./call.css";
import "./groupCallScreen.css";

function Icon({ kind, off = false }: { kind: "audio" | "video" | "hangup"; off?: boolean }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "audio" && <><rect x="9" y="2" width="6" height="13" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8" /></>}
    {kind === "video" && <><rect x="3" y="5" width="12" height="14" rx="3" /><path d="m15 10 6-4v12l-6-4" /></>}
    {kind === "hangup" && <path d="M3 16c-1-1-1-4 0-5 5-5 13-5 18 0 1 1 1 4 0 5l-5-2v-3a13 13 0 0 0-8 0v3Z" />}
    {off && <path d="m3 3 18 18" strokeWidth="2.2" />}
  </svg>;
}

function Tile({ name, stream, local, participant }: { name: string; stream: MediaStream | null; local: boolean; participant: GroupParticipant }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (video.current && video.current.srcObject !== stream) video.current.srcObject = stream;
  }, [stream]);
  const showCamera = Boolean(stream) && !participant.camera_off;
  return <div className={`group-tile ${showCamera ? "" : "camera-off"} ${local ? "is-local" : ""}`} aria-label={`${name}${participant.muted ? ", muted" : ""}${participant.camera_off ? ", camera off" : ""}`}>
    {/* Remote audio plays through this element, so it stays even when the picture is hidden. */}
    <video ref={video} autoPlay playsInline muted={local} className={local ? "is-mirrored" : ""} aria-label={`${name} video`} />
    {!showCamera && <div className="group-tile-placeholder"><span className="call-avatar">{Array.from(name.trim())[0]?.toUpperCase() ?? "?"}</span><p>{stream || local ? "Camera is off" : "Connecting…"}</p></div>}
    <div className="group-tile-label">
      <span className="group-tile-name">{name}</span>
      {participant.muted && <span className="group-tile-badge" title="Muted"><Icon kind="audio" off /> Muted</span>}
      {participant.camera_off && <span className="group-tile-badge" title="Camera off"><Icon kind="video" off /> Camera off</span>}
    </div>
  </div>;
}

function clock(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

// A full-screen group call for up to 5 people, one tile each. Written
// against the one-to-one call screen's styles.
export default function GroupCallScreen({ groupId, initial, selfId, nameOf, getSocket, signalInbox, onEnded }: {
  groupId: string;
  initial: { participants: GroupParticipant[] };
  selfId: string;
  nameOf: (userId: string) => string;
  getSocket: () => Socket | null;
  signalInbox: GroupSignalInbox;
  onEnded: (reason: "left" | "ended") => void;
}) {
  const call = useGroupCall({ groupId, initial, selfId, getSocket, signalInbox, onEnded });
  const dialog = useRef<HTMLDialogElement>(null);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const element = dialog.current;
    const overflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    return () => { element?.close(); document.body.style.overflow = overflow; };
  }, []);

  const live = call.phase === "live";
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [live]);

  const self = selfId.toLowerCase();
  const tiles = [...call.participants].sort((a, b) => Number(b.user_id.toLowerCase() === self) - Number(a.user_id.toLowerCase() === self));

  return createPortal(<dialog ref={dialog} className="call-screen group-call-screen" aria-labelledby="group-call-title" onCancel={(event) => event.preventDefault()}>
    <div className="call-shell">
      <header className="call-header">
        <span className="call-brand">hola<span>there.</span></span>
        <span className="call-private">Group call · {call.participants.length} of {MAX_GROUP_PARTICIPANTS} people</span>
        <time aria-label="Call duration">{clock(seconds)}</time>
      </header>
      <main className="call-stage">
        <h1 id="group-call-title" className="call-screen-title">Group call with {call.participants.length} people</h1>
        <div className="group-grid" data-count={Math.min(tiles.length, MAX_GROUP_PARTICIPANTS)}>
          {tiles.map((row) => {
            const local = row.user_id.toLowerCase() === self;
            return <Tile key={row.user_id} name={local ? "You" : nameOf(row.user_id)} local={local} participant={row}
              stream={local ? call.localStream : (call.remoteStreams[row.user_id.toLowerCase()] ?? null)} />;
          })}
        </div>
      </main>
      {call.notice && <p className="call-device-notice" role="status">{call.notice}</p>}
      <footer className="group-call-footer">
        <div className="call-controls" aria-label="Call controls">
          <button type="button" className={call.muted ? "is-off" : ""} aria-label={call.muted ? "Unmute microphone" : "Mute microphone"} aria-pressed={call.muted} disabled={!live} onClick={call.toggleMute}><Icon kind="audio" off={call.muted} /><span>{call.muted ? "Unmute" : "Mute"}</span></button>
          <button type="button" className={call.cameraOff ? "is-off" : ""} aria-label={call.cameraOff ? "Turn camera on" : "Turn camera off"} aria-pressed={call.cameraOff} disabled={!live} onClick={call.toggleCamera}><Icon kind="video" off={call.cameraOff} /><span>{call.cameraOff ? "Camera off" : "Camera on"}</span></button>
          <button type="button" className="call-hangup" aria-label="Leave group call" onClick={call.leave}><Icon kind="hangup" /><span>Leave</span></button>
        </div>
      </footer>
    </div>
  </dialog>, document.body);
}
