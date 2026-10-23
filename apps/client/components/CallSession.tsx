"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Socket } from "socket.io-client";
import { usePeerCall, type ShareSource } from "@/lib/usePeerCall";
import DashboardIcon from "./DashboardIcon";
import "./call.css";

function CallIcon({ kind, off = false }: { kind: "audio" | "video" | "hangup" | "flip" | "screen" | "window"; off?: boolean }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "audio" && <><rect x="9" y="2" width="6" height="13" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8" /></>}
    {kind === "video" && <><rect x="3" y="5" width="12" height="14" rx="3" /><path d="m15 10 6-4v12l-6-4" /></>}
    {kind === "hangup" && <path d="M3 16c-1-1-1-4 0-5 5-5 13-5 18 0 1 1 1 4 0 5l-5-2v-3a13 13 0 0 0-8 0v3Z" />}
    {kind === "flip" && <><path d="M4 8a8 8 0 0 1 13-3l3 3m0-5v5h-5M20 16a8 8 0 0 1-13 3l-3-3m0 5v-5h5" /><circle cx="12" cy="12" r="3" /></>}
    {kind === "screen" && <><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8m-4-4v4m0-8V7m-3 3 3-3 3 3" /></>}
    {kind === "window" && <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M6 6.5h.01M9 6.5h.01M12 6.5h.01" /></>}
    {off && <path d="m3 3 18 18" strokeWidth="2.2" />}
  </svg>;
}

function SharePicker({ onSelect, onClose }: { onSelect: (source: ShareSource) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog ref={dialog} className="share-picker" aria-labelledby="share-picker-title" onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }} onClick={event => {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.target === event.currentTarget && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) onClose();
  }}>
    <header className="share-picker-heading"><span className="share-picker-eyebrow">A LITTLE MORE TO SHARE</span><button type="button" aria-label="Close sharing menu" onClick={onClose}><DashboardIcon name="close" size={19} /></button></header>
    <h2 id="share-picker-title">Bring your world into the conversation.</h2>
    <p>Choose what you’d like to share. Your camera and microphone stay as you set them.</p>
    <div className="share-picker-options">
      <button type="button" className="share-source-option" aria-label="Entire screen" onClick={() => onSelect("monitor")}><span className="share-source-art" aria-hidden="true"><span className="share-monitor-art"><i /><i /><i /></span></span><strong>Entire screen</strong><span>Everything on one display.</span><span className="share-source-arrow"><DashboardIcon name="arrow" size={17} /></span></button>
      <button type="button" className="share-source-option" aria-label="Application window" onClick={() => onSelect("window")}><span className="share-source-art is-window" aria-hidden="true"><span className="share-window-back" /><span className="share-window-art"><i /><i /><i /><b /></span></span><strong>Application window</strong><span>Just one app, kept in focus.</span><span className="share-source-arrow"><DashboardIcon name="arrow" size={17} /></span></button>
    </div>
    <footer><DashboardIcon name="shield" size={14} /><span>Confirm the screen or window in your browser’s next prompt.</span></footer>
  </dialog>;
}

function Video({ stream, local = false, mirrored = false, label }: { stream: MediaStream | null; local?: boolean; mirrored?: boolean; label: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const element = video.current;
    if (!element || !stream) return;
    let active = true;
    element.srcObject = stream;
    void element.play().then(() => { if (active) setBlocked(false); }).catch(() => { if (active) setBlocked(true); });
    return () => { active = false; element.srcObject = null; };
  }, [stream]);
  return <><video ref={video} autoPlay playsInline muted={local} className={mirrored ? "is-mirrored" : ""} aria-label={label} />{blocked && <button className="call-play" type="button" onClick={() => { void video.current?.play().then(() => setBlocked(false)).catch(() => {}); }}>Tap to play</button>}</>;
}

export default function CallSession({ match, socket, displayName, onDismiss }: {
  match: { id: string; partner: { display_name: string } };
  socket: Socket;
  displayName: string;
  onDismiss: () => void;
}) {
  const call = usePeerCall(match.id, socket);
  const dialog = useRef<HTMLDialogElement>(null);
  const fullscreen = call.phase !== "preparing";
  const [sharePickerOpen, setSharePickerOpen] = useState(false);
  const time = `${Math.floor(call.duration / 60).toString().padStart(2, "0")}:${(call.duration % 60).toString().padStart(2, "0")}`;
  const partner = match.partner.display_name;
  const showingShare = Boolean(call.remoteMedia.sharing || call.localMedia.sharing);
  const mainStream = call.remoteMedia.sharing ? call.remoteScreenStream : call.localMedia.sharing ? call.localScreenStream : call.remoteStream;
  const mainName = call.remoteMedia.sharing ? `${partner} is sharing` : call.localMedia.sharing ? "You’re sharing your screen" : partner;
  useEffect(() => {
    if (!fullscreen) return;
    const element = dialog.current;
    const overflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    return () => { element?.close(); document.body.style.overflow = overflow; };
  }, [fullscreen]);

  const controls = <div className="call-controls" aria-label="Call controls">
    <button type="button" className={!call.localMedia.audio ? "is-off" : ""} aria-label={call.localMedia.audio ? "Mute microphone" : "Unmute microphone"} aria-pressed={!call.localMedia.audio} onClick={() => call.toggle("audio")}><CallIcon kind="audio" off={!call.localMedia.audio} /><span>{call.localMedia.audio ? "Mute" : "Unmute"}</span></button>
    <button type="button" className={!call.cameraEnabled ? "is-off" : ""} aria-label={call.cameraEnabled ? "Turn camera off" : "Turn camera on"} aria-pressed={!call.cameraEnabled} disabled={call.videoBusy} onClick={() => call.toggle("video")}><CallIcon kind="video" off={!call.cameraEnabled} /><span>{call.cameraEnabled ? "Camera on" : "Camera off"}</span></button>
    {call.canFlip && <button type="button" aria-label="Flip camera" disabled={call.videoBusy || (fullscreen && call.phase !== "connected")} onClick={call.flipCamera}><CallIcon kind="flip" /><span>Flip</span></button>}
    {fullscreen && call.canShare && <button type="button" className={call.localMedia.sharing ? "is-sharing" : ""} aria-label={call.localMedia.sharing ? "Stop sharing screen" : "Share screen"} aria-pressed={Boolean(call.localMedia.sharing)} disabled={call.videoBusy || (!call.localMedia.sharing && call.phase !== "connected")} onClick={() => { if (call.localMedia.sharing) call.shareScreen(); else setSharePickerOpen(true); }}><CallIcon kind="screen" /><span>{call.localMedia.sharing ? "Stop sharing" : "Share"}</span></button>}
    {fullscreen && <button type="button" className="call-hangup" aria-label="Hang up" onClick={call.hangup}><CallIcon kind="hangup" /><span>End call</span></button>}
  </div>;

  if (!fullscreen) return <div className="call-preparation">
    <div className="match-room-bar">
      <div className="match-room-status" role="status"><span className="match-room-icon"><DashboardIcon name="video" size={18} /></span><div><strong>Joining room in {call.remaining}…</strong><span>Get comfortable. Choose how you’ll join.</span></div></div>
      <div className="match-room-track" aria-hidden="true"><span /></div>
    </div>
    {controls}
    {call.notice && <p className="call-device-notice" role="status">{call.notice}</p>}
  </div>;

  return createPortal(<dialog ref={dialog} className="call-screen" aria-labelledby="call-title" onCancel={event => event.preventDefault()}>
    <div className="call-shell">
      <header className="call-header"><span className="call-brand">hola<span>there.</span></span><span className="call-private"><DashboardIcon name="shield" size={14} /> Direct peer-to-peer</span><time aria-label="Call duration">{time}</time></header>
      {call.phase === "ended" ? <main className="call-ended">
        <div className="call-ended-icon"><CallIcon kind="hangup" /></div>
        <span className="call-eyebrow">UNTIL YOUR NEXT HELLO</span>
        <h1 id="call-title">Call ended</h1>
        <p>{call.endReason}</p>
        <span className="call-final-duration">Conversation duration · {time}</span>
        <button type="button" className="call-return" onClick={onDismiss}>Back to dashboard <DashboardIcon name="arrow" size={17} /></button>
      </main> : <>
        <main className={`call-stage ${showingShare ? "has-presentation" : ""}`}>
          <h1 id="call-title" className="call-screen-title">Conversation with {partner}</h1>
          <div className={`call-remote ${showingShare ? "is-sharing" : ""} ${!showingShare && (!call.remoteMedia.video || !call.remoteStream) ? "camera-off" : ""}`}>
            <Video stream={mainStream} local={showingShare} label={showingShare ? "Shared screen" : `${partner} video`} />
            {!showingShare && (!call.remoteMedia.video || !call.remoteStream) && <div className="call-camera-placeholder"><span className="call-avatar">{Array.from(partner.trim())[0]?.toUpperCase() ?? "?"}</span><h2>{partner}</h2><p>{call.phase === "connecting" ? "Waiting for your partner…" : "Camera is off"}</p></div>}
            <div className="call-partner-label"><span className="call-live-dot" /><strong>{mainName}</strong>{showingShare && <span className="call-sharing-label"><CallIcon kind="screen" />Sharing screen</span>}{!showingShare && !call.remoteMedia.audio && <><CallIcon kind="audio" off /><span>Mic off</span></>}</div>
          </div>
          {showingShare && <div className={`call-local call-partner-camera ${!call.remoteMedia.video ? "camera-off" : ""}`}>
            <Video stream={call.remoteStream} label={`${partner} video`} />
            {!call.remoteMedia.video && <div className="call-local-placeholder"><CallIcon kind="video" off /><span>Camera is off</span></div>}
            <span className="call-you">{partner}{!call.remoteMedia.audio && " · Mic off"}</span>
          </div>}
          <div className={`call-local ${!call.localMedia.video ? "camera-off" : ""}`}>
            <Video stream={call.localStream} local mirrored={call.mirrorLocal} label="Your video" />
            {!call.localMedia.video && <div className="call-local-placeholder"><CallIcon kind="video" off /><span>Camera is off</span></div>}
            <span className="call-you">{displayName} <small>(you)</small></span>
          </div>
          {call.phase !== "connected" && <div className="call-connection-status" role="status"><span className="call-spinner" /><strong>{call.phase === "reconnecting" ? "Reconnecting…" : "Connecting your call…"}</strong><span>{call.phase === "reconnecting" ? "Trying to bring you back. Up to 15 seconds." : "Finding a direct connection to your partner."}</span></div>}
        </main>
        <footer className="call-footer"><div className="call-footer-copy"><strong>A little conversation. A bigger world.</strong><span>{call.notice || "Just you and your language partner."}</span></div>{controls}<span className="call-mobile-status" role="status">{call.phase === "connected" ? "You’re connected" : call.phase === "reconnecting" ? "Reconnecting…" : "Connecting…"}</span></footer>
        {sharePickerOpen && <SharePicker onClose={() => setSharePickerOpen(false)} onSelect={source => { setSharePickerOpen(false); call.shareScreen(source); }} />}
      </>}
    </div>
  </dialog>, document.body);
}
