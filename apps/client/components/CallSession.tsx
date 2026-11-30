"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Socket } from "socket.io-client";
import { feedbackForEndedCall, type EndedCall } from "@/lib/feedbackScreen";
import { usePeerCall, type ShareSource } from "@/lib/usePeerCall";
import DashboardIcon from "./DashboardIcon";
import FeedbackScreen from "./FeedbackScreen";
import PartnerCard from "./PartnerCard";
import RecordingEvidence from "./RecordingEvidence";
import type { RecordingClip } from "@/lib/recording/recorder";
import { useCallRecording } from "@/lib/recording/useCallRecording";
import AddFriendButton from "./AddFriendButton";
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

function AudioSettings({ devices, microphoneId, speakerId, microphoneBusy, speakerBusy, outputSupported, canRequestOutput, notice, onMicrophone, onSpeaker, onClose }: {
  devices: MediaDeviceInfo[]; microphoneId: string; speakerId: string; microphoneBusy: boolean; speakerBusy: boolean;
  outputSupported: boolean; canRequestOutput: boolean; notice: string;
  onMicrophone: (id: string) => void; onSpeaker: (id?: string) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const microphones = devices.filter(device => device.kind === "audioinput");
  const speakers = devices.filter(device => device.kind === "audiooutput" && device.deviceId !== "default");
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog ref={dialog} className="audio-settings" aria-labelledby="audio-settings-title" onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }} onClick={event => {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.target === event.currentTarget && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) onClose();
  }}>
    <header className="share-picker-heading"><span className="share-picker-eyebrow">MAKE YOURSELF HEARD</span><button type="button" aria-label="Close audio settings" onClick={onClose}><DashboardIcon name="close" size={19} /></button></header>
    <h2 id="audio-settings-title">Your sound, your way.</h2>
    <p>Choose where your voice comes from and where you hear your partner.</p>
    <section><h3><CallIcon kind="audio" />Microphone</h3><div className="audio-device-list" role="radiogroup" aria-label="Microphone">
      {(microphones.length ? microphones : [{ deviceId: "", label: "System default" }]).map((device, index) => <label className="audio-device-option" key={device.deviceId}><input type="radio" name="call-microphone" checked={Boolean(microphoneId) && microphoneId === device.deviceId} disabled={microphoneBusy} onChange={() => onMicrophone(device.deviceId)} /><span>{device.label || `Microphone ${index + 1}`}</span><DashboardIcon name="check" size={16} /></label>)}
    </div></section>
    <section><h3><DashboardIcon name="headphones" size={18} />Speaker</h3><div className="audio-device-list" role="radiogroup" aria-label="Speaker">
      {[{ deviceId: "", label: "System default" }, ...(outputSupported ? speakers : [])].map((device, index) => <label className="audio-device-option" key={device.deviceId}><input type="radio" name="call-speaker" checked={speakerId === device.deviceId} disabled={!outputSupported || speakerBusy} onChange={() => onSpeaker(device.deviceId)} /><span>{device.label || `Speaker ${index + 1}`}</span><DashboardIcon name="check" size={16} /></label>)}
    </div>{canRequestOutput && <button type="button" className="audio-request-output" disabled={speakerBusy} onClick={() => onSpeaker()}>Choose another speaker…</button>}
    {!outputSupported && <p className="audio-settings-help">This browser uses your system speaker. Change it in your device’s sound settings.</p>}</section>
    {notice && <p className="audio-settings-notice" role="status">{notice}</p>}
  </dialog>;
}

function Video({ stream, mirrored = false, label }: { stream: MediaStream | null; mirrored?: boolean; label: string }) {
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
  return <><video ref={video} autoPlay playsInline muted className={mirrored ? "is-mirrored" : ""} aria-label={label} />{blocked && <button className="call-play" type="button" onClick={() => { void video.current?.play().then(() => setBlocked(false)).catch(() => {}); }}>Tap to play</button>}</>;
}

export default function CallSession({ match, socket, displayName, feedback, onDismiss, onQueueAgain, queuing, canQueueAgain, queueError }: {
  match: {
    id: string;
    partner: {
      user_id?: string;
      display_name: string;
      username: string;
    };
  };
  socket: Socket;
  displayName: string;
  feedback: EndedCall | null;
  onDismiss: () => void;
  onQueueAgain: () => void;
  queuing: boolean;
  canQueueAgain: boolean;
  queueError: string;
}) {
  const call = usePeerCall(match.id, socket, match.partner.user_id);
  const holdBuffer = useRef(false);
  holdBuffer.current = call.phase === "ended";
  const recording = useCallRecording(call.phase === "connected" || call.phase === "reconnecting", {
    local: call.localStream, remote: call.remoteStream,
    localScreen: call.localScreenStream, remoteScreen: call.remoteScreenStream,
    localName: displayName, remoteName: match.partner.display_name,
    localVideoEnabled: call.localMedia.video, remoteVideoEnabled: call.remoteMedia.video,
    localSharing: Boolean(call.localMedia.sharing), remoteSharing: Boolean(call.remoteMedia.sharing),
  }, holdBuffer);
  const [heldClip, setHeldClip] = useState<RecordingClip | null | undefined>(undefined);
  const readHeld = useRef(recording.held);
  readHeld.current = recording.held;
  useEffect(() => {
    if (call.phase !== "ended") return;
    let cancelled = false;
    void readHeld.current().then((clip) => { if (!cancelled) setHeldClip(clip); });
    return () => { cancelled = true; };
  }, [call.phase]);
  const [evidenceCapture, setEvidenceCapture] = useState<Promise<RecordingClip> | null>(null);
  const [reportToast, setReportToast] = useState<{ message: string; id: number } | null>(null);
  useEffect(() => {
    if (!reportToast) return;
    const timeout = setTimeout(() => setReportToast(null), 6000);
    return () => clearTimeout(timeout);
  }, [reportToast]);
  function openReport() {
    const capture = recording.capture();
    // The dialog displays any capture error; attach a handler immediately.
    void capture.catch(() => {});
    setEvidenceCapture(capture);
  }
  function closeReport() {
    setEvidenceCapture(null);
    void recording.resume();
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const fullscreen = call.phase !== "preparing";
  const [sharePickerOpen, setSharePickerOpen] = useState(false);
  const [audioSettingsOpen, setAudioSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [speakerId, setSpeakerId] = useState("");
  const [speakerBusy, setSpeakerBusy] = useState(false);
  const [speakerNotice, setSpeakerNotice] = useState("");
  const [audioBlocked, setAudioBlocked] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const [outputSupported] = useState(() => typeof HTMLMediaElement !== "undefined" && typeof HTMLMediaElement.prototype.setSinkId === "function");
  const [canRequestOutput] = useState(() => typeof navigator !== "undefined" && typeof (navigator.mediaDevices as MediaDevices & { selectAudioOutput?: unknown })?.selectAudioOutput === "function");
  const time = `${Math.floor(call.duration / 60).toString().padStart(2, "0")}:${(call.duration % 60).toString().padStart(2, "0")}`;
  const partner = match.partner.display_name;
  const showingShare = Boolean(call.remoteMedia.sharing || call.localMedia.sharing);
  const mainStream = call.remoteMedia.sharing ? call.remoteScreenStream : call.localMedia.sharing ? call.localScreenStream : call.remoteStream;
  const mainName = call.remoteMedia.sharing ? `${partner} is sharing` : call.localMedia.sharing ? "You’re sharing your screen" : partner;
  useEffect(() => {
    const element = audio.current;
    if (!element) return;
    let active = true;
    element.srcObject = call.remoteStream;
    if (call.remoteStream) void element.play().then(() => { if (active) setAudioBlocked(false); }).catch(() => { if (active) setAudioBlocked(true); });
    return () => { active = false; element.srcObject = null; };
  }, [call.remoteStream, fullscreen]);

  async function selectSpeaker(deviceId?: string) {
    const element = audio.current;
    if (!element || !outputSupported || speakerBusy) return;
    setSpeakerBusy(true);
    setSpeakerNotice("");
    try {
      let id = deviceId ?? "";
      const devices = navigator.mediaDevices as MediaDevices & { selectAudioOutput?: (options?: { deviceId?: string }) => Promise<MediaDeviceInfo> };
      if (devices.selectAudioOutput && deviceId !== "") id = (await devices.selectAudioOutput(deviceId ? { deviceId } : undefined)).deviceId;
      await element.setSinkId(id);
      setSpeakerId(id);
      call.refreshDevices();
    } catch {
      setSpeakerNotice("Couldn’t switch speakers. Your previous output is unchanged.");
    } finally { setSpeakerBusy(false); }
  }
  useEffect(() => {
    if (!fullscreen) return;
    const element = dialog.current;
    const overflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    return () => { element?.close(); document.body.style.overflow = overflow; };
  }, [fullscreen]);

  const controls = <div className="call-controls" aria-label="Call controls">
    <div className={`call-audio-group ${fullscreen && call.desktop ? "has-settings" : ""}`}>
    <button type="button" className={!call.localMedia.audio ? "is-off" : ""} aria-label={call.localMedia.audio ? "Mute microphone" : "Unmute microphone"} aria-pressed={!call.localMedia.audio} onClick={() => call.toggle("audio")}><CallIcon kind="audio" off={!call.localMedia.audio} /><span>{call.localMedia.audio ? "Mute" : "Unmute"}</span></button>
    {fullscreen && call.desktop && <button type="button" className="call-audio-toggle" aria-label="Audio settings" aria-haspopup="dialog" aria-expanded={audioSettingsOpen} onClick={() => { call.refreshDevices(); setAudioSettingsOpen(true); }}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m7 14 5-5 5 5" /></svg></button>}
    </div>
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
      <audio ref={audio} autoPlay aria-label="Partner audio" />
      {reportToast && <div className="call-toast" role="status" aria-live="polite">{reportToast.message}</div>}
      <header className="call-header"><span className="call-brand">hola<span>there.</span></span><span className="call-private"><DashboardIcon name="shield" size={14} /> Direct peer-to-peer</span><time aria-label="Call duration">{time}</time>{call.phase !== "ended" && <button type="button" className="call-report" aria-label="Report" title={recording.message || "Report this user"} disabled={!recording.ready || call.phase !== "connected" || !match.partner.user_id} onClick={openReport}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M5 22V3m0 0h13l-3 5 3 5H5" /></svg><span>Report</span></button>}</header>
      {call.phase === "ended" ? feedbackForEndedCall(feedback) ? <FeedbackScreen call={feedback} endReason={call.endReason} clip={heldClip ?? null} clipPending={heldClip === undefined} onDismiss={() => { recording.discardHeld(); setHeldClip(null); onDismiss(); }} onQueueAgain={() => { recording.discardHeld(); setHeldClip(null); onQueueAgain(); }} onReported={() => { recording.discardHeld(); setHeldClip(null); }} queuing={queuing} canQueueAgain={canQueueAgain} queueError={queueError} /> : <main className="call-ended">
        <div className="call-ended-icon"><CallIcon kind="hangup" /></div>
        <span className="call-eyebrow">UNTIL YOUR NEXT HELLO</span>
        <h1 id="call-title">Call ended</h1>
        <p>{call.endReason}</p>
        <span className="call-final-duration">Conversation duration · {time}</span>
        <div className="call-ended-actions">
          <button type="button" className="call-return is-secondary" disabled={queuing} onClick={() => { recording.discardHeld(); setHeldClip(null); onDismiss(); }}>Back to dashboard <DashboardIcon name="arrow" size={17} /></button>
          <button type="button" className="call-return" disabled={queuing || !canQueueAgain} onClick={() => { recording.discardHeld(); setHeldClip(null); onQueueAgain(); }}>{queuing ? "Queuing…" : "Queue again"}<DashboardIcon name="language" size={17} /></button>
        </div>
        {queueError && <p className="call-requeue-error" role="alert">{queueError}</p>}
      </main> : <>
        <main className={`call-stage ${showingShare ? "has-presentation" : ""}`}>
          <h1 id="call-title" className="call-screen-title">Conversation with {partner}</h1>
          <div className={`call-remote ${showingShare ? "is-sharing" : ""} ${!showingShare && (!call.remoteMedia.video || !call.remoteStream) ? "camera-off" : ""}`}>
            <Video stream={mainStream} label={showingShare ? "Shared screen" : `${partner} video`} />
            {!showingShare && (!call.remoteMedia.video || !call.remoteStream) && <div className="call-camera-placeholder"><span className="call-avatar">{Array.from(partner.trim())[0]?.toUpperCase() ?? "?"}</span><h2>{partner}</h2><p>{call.phase === "connecting" ? "Waiting for your partner…" : "Camera is off"}</p></div>}
            <div className="call-partner-label">
              <span className="call-live-dot" />
              <strong>{mainName}</strong>

              <button
                type="button"
                className="call-profile-button"
                aria-label={`View profile of ${partner}`}
                aria-haspopup="dialog"
                onClick={() => setProfileOpen(true)}
              >
                View profile
              </button>

              {match.partner.user_id && (
                <AddFriendButton
                  key={`${match.id}:${match.partner.user_id}`}
                  userId={match.partner.user_id}
                  connected={call.phase === "connected"}
                />
              )}

              {showingShare && (
                <span className="call-sharing-label">
                  <CallIcon kind="screen" />
                  Sharing screen
                </span>
              )}

              {!showingShare && !call.remoteMedia.audio && (
                <>
                  <CallIcon kind="audio" off />
                  <span>Mic off</span>
                </>
              )}
            </div>
          </div>
          {showingShare && <div className={`call-local call-partner-camera ${!call.remoteMedia.video ? "camera-off" : ""}`}>
            <Video stream={call.remoteStream} label={`${partner} video`} />
            {!call.remoteMedia.video && <div className="call-local-placeholder"><CallIcon kind="video" off /><span>Camera is off</span></div>}
            <span className="call-you">{partner}{!call.remoteMedia.audio && " · Mic off"}</span>
          </div>}
          <div className={`call-local ${!call.localMedia.video ? "camera-off" : ""}`}>
            <Video stream={call.localStream} mirrored={call.mirrorLocal} label="Your video" />
            {!call.localMedia.video && <div className="call-local-placeholder"><CallIcon kind="video" off /><span>Camera is off</span></div>}
            <span className="call-you">{displayName} <small>(you)</small></span>
          </div>
          {call.phase !== "connected" && <div className="call-connection-status" role="status"><span className="call-spinner" /><strong>{call.phase === "reconnecting" ? "Reconnecting…" : "Connecting your call…"}</strong><span>{call.phase === "reconnecting" ? "Trying to bring you back. Up to 15 seconds." : "Finding a direct connection to your partner."}</span></div>}
        </main>
        <footer className="call-footer"><div className="call-footer-copy"><strong>A little conversation. A bigger world.</strong><span>{call.notice || "Just you and your language partner."}</span></div>{controls}{audioBlocked ? <button type="button" className="call-enable-audio" onClick={() => { void audio.current?.play().then(() => setAudioBlocked(false)).catch(() => {}); }}>Tap to hear your partner</button> : <span className="call-mobile-status" role="status">{call.phase === "connected" ? "You’re connected" : call.phase === "reconnecting" ? "Reconnecting…" : "Connecting…"}</span>}</footer>
        {sharePickerOpen && <SharePicker onClose={() => setSharePickerOpen(false)} onSelect={source => { setSharePickerOpen(false); call.shareScreen(source); }} />}
        {audioSettingsOpen && <AudioSettings devices={call.audioDevices} microphoneId={call.microphoneId} speakerId={speakerId} microphoneBusy={call.audioBusy} speakerBusy={speakerBusy} outputSupported={outputSupported} canRequestOutput={outputSupported && canRequestOutput} notice={speakerNotice || call.audioNotice} onMicrophone={call.selectMicrophone} onSpeaker={deviceId => { void selectSpeaker(deviceId); }} onClose={() => setAudioSettingsOpen(false)} />}
        {recording.message && <p className="recording-warning" role="status">{recording.message}</p>}
        {evidenceCapture && match.partner.user_id && <RecordingEvidence matchId={match.id} subjectId={match.partner.user_id} subjectName={partner} capture={evidenceCapture} onClose={closeReport} onSubmitted={(_blocked, leave, clipSaved) => {
          // Blocking always leaves, so staying means the report was sent without a block.
          if (leave) { setEvidenceCapture(null); call.hangup(); return; }
          setReportToast({ message: clipSaved ? "Report evidence saved." : "Report sent. The recording couldn’t be saved.", id: Date.now() });
          closeReport();
        }} />}
        <PartnerCard
          username={match.partner.username}
          open={profileOpen}
          onClose={() => setProfileOpen(false)}
          blockTarget={match.partner.user_id ? { user_id: match.partner.user_id } : undefined}
          blockEndsCall
          onBlocked={() => { setProfileOpen(false); call.hangup(); }}
        />
      </>}
    </div>
  </dialog>, document.body);
}
