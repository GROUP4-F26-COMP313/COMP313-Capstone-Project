"use client";

import { useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";

type Phase = "preparing" | "connecting" | "connected" | "reconnecting" | "ended";
type Media = { audio: boolean; video: boolean; sharing?: boolean };
type Signal = { match_id: string; description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
const RECOVERY_MS = 15_000;

export function usePeerCall(matchId: string, socket: Socket) {
  const [phase, setPhase] = useState<Phase>("preparing");
  const [remaining, setRemaining] = useState(6);
  const [localMedia, setLocalMedia] = useState<Media>({ audio: true, video: true });
  const [remoteMedia, setRemoteMedia] = useState<Media>({ audio: false, video: false });
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [notice, setNotice] = useState("");
  const [endReason, setEndReason] = useState("");
  const [duration, setDuration] = useState(0);
  const [canFlip, setCanFlip] = useState(false);
  const [canShare, setCanShare] = useState(() => typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function");
  const [videoBusy, setVideoBusy] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [mirrorLocal, setMirrorLocal] = useState(true);
  const controls = useRef<{ toggle: (kind: "audio" | "video") => void; hangup: () => void; flip: () => void; share: () => void }>({ toggle() {}, hangup() {}, flip() {}, share() {} });

  useEffect(() => {
    let disposed = false;
    let ended = false;
    let preparing = true;
    let captured = false;
    let joined = false;
    let initiator = false;
    let pc: RTCPeerConnection | undefined;
    let channel: RTCDataChannel | undefined;
    let startedAt = 0;
    let lastHeartbeat = 0;
    let cameraTrack: MediaStreamTrack | undefined;
    let screenTrack: MediaStreamTrack | undefined;
    let cameras: MediaDeviceInfo[] = [];
    let changingVideo = false;
    let preferences: Media = { audio: true, video: true };
    const stream = new MediaStream();
    const incoming = new MediaStream();
    let candidates: RTCIceCandidateInit[] = [];
    let signalChain = Promise.resolve();
    let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
    let setupTimer: ReturnType<typeof setTimeout> | undefined;
    const retries: ReturnType<typeof setTimeout>[] = [];
    const started = Date.now();
    const ownerConnectionId = socket.id;

    function send(name: string, payload: object = {}) {
      if (socket.connected) socket.emit(name, { match_id: matchId, ...payload });
    }

    function clearRecovery() {
      clearTimeout(recoveryTimer);
      recoveryTimer = undefined;
      retries.splice(0).forEach(clearTimeout);
    }

    function stop() {
      clearRecovery();
      clearTimeout(setupTimer);
      clearInterval(tick);
      if (pc) {
        pc.onconnectionstatechange = null;
        pc.onnegotiationneeded = null;
        pc.close();
      }
      stream.getTracks().forEach(track => track.stop());
      if (screenTrack) { screenTrack.onended = null; screenTrack.stop(); }
      incoming.getTracks().forEach(track => track.stop());
    }

    function finish(reason: string, notify = true) {
      if (ended || disposed) return;
      ended = true;
      if (notify) {
        const leave = () => { void fetch("/api/match", {
          method: "DELETE", credentials: "include", keepalive: true,
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ connection_id: ownerConnectionId }),
        }).catch(() => {}); };
        if (socket.connected) socket.timeout(2000).emit("call.hangup", {
          match_id: matchId, reason: reason === "Connection lost. Please try again." ? "connection-lost" : "left",
        }, (error: Error | null, reply?: { ok: boolean }) => { if (error || !reply?.ok) leave(); });
        else leave();
      }
      stop();
      setPhase("ended");
      setEndReason(reason);
      setLocalStream(null);
      setRemoteStream(null);
    }

    function publishMedia() {
      const video = screenTrack ?? cameraTrack;
      const media = {
        audio: preferences.audio && stream.getAudioTracks().some(track => track.readyState === "live"),
        video: Boolean(video?.enabled && video.readyState === "live"),
        sharing: Boolean(screenTrack?.readyState === "live"),
      };
      setCameraEnabled(Boolean(cameraTrack?.enabled && cameraTrack.readyState === "live"));
      const facing = cameraTrack?.getSettings().facingMode;
      const cameraIndex = cameras.findIndex(device => device.deviceId === cameraTrack?.getSettings().deviceId);
      setMirrorLocal(!screenTrack && (facing ? facing !== "environment" : cameraIndex <= 0));
      setLocalMedia(media);
      send("call.media", media);
    }

    async function refreshCameras() {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (disposed || ended) return;
        cameras = devices.filter(device => device.kind === "videoinput" && device.deviceId);
        setCanFlip(cameras.length > 1 && Boolean(cameraTrack));
      } catch { if (!disposed && !ended) setCanFlip(false); }
    }

    async function replaceVideo(track: MediaStreamTrack | null) {
      const sender = pc?.getTransceivers().find(item => item.receiver.track.kind === "video")?.sender;
      if (sender) await sender.replaceTrack(track);
    }

    function updatePreview() {
      const video = screenTrack ?? cameraTrack;
      setLocalStream(new MediaStream([...stream.getAudioTracks(), ...(video ? [video] : [])]));
      publishMedia();
    }

    async function openCamera(deviceId: string) {
      const next = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId } } });
      const track = next.getVideoTracks()[0];
      if (disposed || ended) { next.getTracks().forEach(item => item.stop()); return; }
      try { await replaceVideo(track); }
      catch (error) { next.getTracks().forEach(item => item.stop()); throw error; }
      if (disposed || ended) { next.getTracks().forEach(item => item.stop()); return; }
      cameraTrack = track;
      track.enabled = preferences.video;
      track.onended = () => { if (!disposed && !ended) publishMedia(); };
      stream.addTrack(track);
      updatePreview();
    }

    async function flipCamera() {
      if (ended || disposed || changingVideo || screenTrack || !cameraTrack || cameras.length < 2) return;
      changingVideo = true;
      setVideoBusy(true);
      setNotice("");
      const previousId = cameraTrack.getSettings().deviceId || cameras[0].deviceId;
      const index = cameras.findIndex(device => device.deviceId === previousId);
      const next = cameras[(index + 1) % cameras.length];
      cameraTrack.onended = null;
      cameraTrack.stop();
      stream.removeTrack(cameraTrack);
      cameraTrack = undefined;
      publishMedia();
      try { await openCamera(next.deviceId); }
      catch {
        if (disposed || ended) return;
        try { await openCamera(previousId); }
        catch { if (!disposed && !ended) updatePreview(); }
        if (!disposed && !ended) setNotice("Couldn’t switch cameras. Check camera access and try again.");
      } finally {
        changingVideo = false;
        if (!disposed && !ended) { setVideoBusy(false); void refreshCameras(); join(); }
      }
    }

    async function stopSharing() {
      const previous = screenTrack;
      if (!previous || disposed || ended) return;
      changingVideo = true;
      setVideoBusy(true);
      screenTrack = undefined;
      previous.onended = null;
      try {
        await replaceVideo(cameraTrack ?? null);
        if (cameraTrack) cameraTrack.enabled = preferences.video;
      } catch {
        if (!disposed && !ended) { preferences.video = false; setNotice("Couldn’t restore the camera. Try turning it on again."); }
      } finally {
        previous.stop();
        changingVideo = false;
        if (!disposed && !ended) { updatePreview(); setVideoBusy(false); }
      }
    }

    async function shareScreen() {
      if (ended || disposed || changingVideo) return;
      if (screenTrack) { await stopSharing(); return; }
      if (pc?.connectionState !== "connected") return;
      if (typeof navigator.mediaDevices.getDisplayMedia !== "function") return;
      changingVideo = true;
      setVideoBusy(true);
      setNotice("");
      let display: MediaStream | undefined;
      try {
        display = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (disposed || ended) { display.getTracks().forEach(track => track.stop()); return; }
        const track = display.getVideoTracks()[0];
        await replaceVideo(track);
        if (disposed || ended) { display.getTracks().forEach(item => item.stop()); return; }
        screenTrack = track;
        if (cameraTrack) cameraTrack.enabled = false;
        track.onended = () => { void stopSharing(); };
        updatePreview();
      } catch (error) {
        display?.getTracks().forEach(track => track.stop());
        if (!disposed && !ended && error instanceof DOMException && error.name === "NotSupportedError") {
          setCanShare(false);
          setNotice("Screen sharing isn’t supported in this browser.");
        } else if (!disposed && !ended && !(error instanceof DOMException && error.name === "NotAllowedError")) {
          setNotice("Couldn’t share that screen. Try another tab or window.");
        }
      } finally {
        changingVideo = false;
        if (!disposed && !ended) setVideoBusy(false);
      }
    }

    function join() {
      if (preparing || !captured || changingVideo || joined || ended || !socket.connected) return;
      joined = true;
      publishMedia();
      socket.timeout(5000).emit("call.ready", { match_id: matchId }, (error: Error | null, reply?: { ok: boolean }) => {
        if (disposed || ended) return;
        if (error) { joined = false; recover(); }
        else if (!reply?.ok) finish("This match is no longer available.", false);
      });
    }

    async function offer(restart = false) {
      if (!pc || !initiator || ended || !socket.connected) return;
      try {
        if (restart && pc.signalingState === "have-local-offer") await pc.setLocalDescription({ type: "rollback" });
        if (pc.signalingState !== "stable") return;
        await pc.setLocalDescription(await pc.createOffer({ iceRestart: restart }));
        if (!ended) send("call.signal", { description: pc.localDescription });
      } catch { if (!ended && !disposed) recover(); }
    }

    function recover() {
      if (ended || disposed || preparing || recoveryTimer) return;
      setPhase("reconnecting");
      recoveryTimer = setTimeout(() => finish("Connection lost. Please try again."), RECOVERY_MS);
      send("call.connection", { connected: false });
      for (const delay of [0, 5000]) retries.push(setTimeout(() => void offer(true), delay));
    }

    function recovered() {
      if (ended || disposed || !pc || pc.connectionState !== "connected") return;
      clearTimeout(setupTimer);
      clearRecovery();
      if (!startedAt) startedAt = Date.now();
      lastHeartbeat = Date.now();
      setPhase("connected");
      send("call.connection", { connected: true });
    }

    function attachChannel(next: RTCDataChannel) {
      channel = next;
      next.onopen = () => { lastHeartbeat = Date.now(); };
      next.onclose = () => { if (!ended && !disposed) recover(); };
      next.onmessage = event => {
        lastHeartbeat = Date.now();
        if (event.data === "ping" && next.readyState === "open") next.send("pong");
        if (recoveryTimer && pc?.connectionState === "connected") recovered();
      };
    }

    function startCall(data: { match_id: string; initiator: boolean; media: Media }) {
      if (data.match_id !== matchId || pc || ended || disposed) return;
      initiator = data.initiator;
      setRemoteMedia(data.media);
      pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] });
      if (initiator) {
        for (const kind of ["audio", "video"] as const) {
          const track = stream.getTracks().find(item => item.kind === kind);
          pc.addTransceiver(track ?? kind, { direction: "sendrecv", streams: [stream] });
        }
      } else for (const track of stream.getTracks()) pc.addTrack(track, stream);
      pc.onicecandidate = event => { if (event.candidate) send("call.signal", { candidate: event.candidate.toJSON() }); };
      pc.ontrack = event => {
        if (!incoming.getTrackById(event.track.id)) incoming.addTrack(event.track);
        setRemoteStream(incoming);
      };
      pc.onconnectionstatechange = () => {
        if (pc?.connectionState === "connected") recovered();
        else if (pc?.connectionState === "disconnected" || pc?.connectionState === "failed" || pc?.connectionState === "closed") recover();
      };
      pc.onnegotiationneeded = () => { void offer(); };
      pc.ondatachannel = event => attachChannel(event.channel);
      if (initiator) attachChannel(pc.createDataChannel("call-health"));
    }

    function signal(data: Signal) {
      if (data.match_id !== matchId) return;
      signalChain = signalChain.then(async () => {
        if (!pc || ended || disposed) return;
        if (data.description) {
          await pc.setRemoteDescription(data.description);
          if (data.description.type === "offer") {
            for (const transceiver of pc.getTransceivers()) transceiver.direction = "sendrecv";
          }
          for (const candidate of candidates.splice(0)) await pc.addIceCandidate(candidate);
          if (data.description.type === "offer") {
            await pc.setLocalDescription(await pc.createAnswer());
            if (!ended) send("call.signal", { description: pc.localDescription });
          }
        } else if (data.candidate) {
          if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
          else candidates.push(data.candidate);
        }
      }).catch(() => { if (!ended && !disposed) recover(); });
    }

    function media(data: Media & { match_id: string }) {
      if (data.match_id === matchId && !ended) setRemoteMedia({ audio: data.audio, video: data.video, sharing: data.sharing });
    }
    function reconnecting(data: { match_id: string }) { if (data.match_id === matchId) recover(); }
    function callEnded(data: { match_id: string; reason: string }) {
      if (data.match_id === matchId) finish(data.reason === "connection-lost" ? "Connection lost. Please try again." : "Your partner left the call.", false);
    }
    function connected() {
      if (ended) { send("call.hangup"); return; }
      publishMedia();
      join();
      if (pc) { send("call.connection", { connected: pc.connectionState === "connected" }); void offer(true); }
    }
    function disconnected(reason: string) {
      if (reason === "io server disconnect") finish("Your session ended. Please sign in again.", false);
      else recover();
    }
    function pageLeave() { send("call.hangup"); }

    const tick = setInterval(() => {
      if (preparing && Date.now() - started >= 6000) {
        preparing = false;
        setRemaining(0);
        setPhase("connecting");
        setupTimer = setTimeout(() => finish("The call could not connect. Please try again."), RECOVERY_MS);
        join();
      } else if (preparing) setRemaining(Math.max(0, 6 - Math.floor((Date.now() - started) / 1000)));
      if (startedAt) setDuration(Math.floor((Date.now() - startedAt) / 1000));
      if (channel?.readyState === "open") {
        try { channel.send("ping"); } catch { recover(); }
        if (lastHeartbeat && Date.now() - lastHeartbeat > 4000) recover();
      }
    }, 1000);

    controls.current = {
      toggle(kind) {
        if (kind === "video" && (changingVideo || screenTrack)) return;
        preferences = { ...preferences, [kind]: !preferences[kind] };
        stream.getTracks().filter(track => track.kind === kind).forEach(track => { track.enabled = preferences[kind]; });
        if (kind === "video" && cameraTrack) void replaceVideo(cameraTrack).catch(() => setNotice("The camera couldn’t restart. Try flipping it or rejoining."));
        if (captured) publishMedia();
        else setLocalMedia({ ...preferences });
      },
      hangup: () => finish("You left the call."),
      flip: () => { void flipCamera(); },
      share: () => { void shareScreen(); },
    };

    socket.on("call.start", startCall);
    socket.on("call.signal", signal);
    socket.on("call.media", media);
    socket.on("call.reconnecting", reconnecting);
    socket.on("call.ended", callEnded);
    socket.on("connect", connected);
    socket.on("disconnect", disconnected);
    window.addEventListener("pagehide", pageLeave);

    async function capture(kind: "audio" | "video") {
      try {
        const capturedStream = await navigator.mediaDevices.getUserMedia(kind === "audio" ? { audio: true } : { video: { facingMode: "user" } });
        if (disposed || ended) { capturedStream.getTracks().forEach(track => track.stop()); return; }
        for (const track of capturedStream.getTracks()) {
          track.enabled = preferences[kind];
          if (kind === "video") cameraTrack = track;
          stream.addTrack(track);
          track.onended = () => {
            if (ended || disposed) return;
            publishMedia();
          };
        }
        setLocalStream(stream);
      } catch {
        if (!disposed && !ended) setNotice("Unavailable devices stay off. You can still join the call.");
      }
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      finish("Camera and microphone access requires HTTPS. Open the secure local address.");
    } else {
      void Promise.all([capture("audio"), capture("video")]).then(() => {
        if (disposed || ended) return;
        captured = true;
        publishMedia();
        void refreshCameras();
        join();
      });
    }
    navigator.mediaDevices?.addEventListener("devicechange", refreshCameras);

    return () => {
      disposed = true;
      stop();
      candidates = [];
      socket.off("call.start", startCall);
      socket.off("call.signal", signal);
      socket.off("call.media", media);
      socket.off("call.reconnecting", reconnecting);
      socket.off("call.ended", callEnded);
      socket.off("connect", connected);
      socket.off("disconnect", disconnected);
      window.removeEventListener("pagehide", pageLeave);
      navigator.mediaDevices?.removeEventListener("devicechange", refreshCameras);
    };
  }, [matchId, socket]);

  return {
    phase, remaining, localMedia, remoteMedia, localStream, remoteStream, notice, endReason, duration,
    canFlip, canShare, videoBusy, cameraEnabled, mirrorLocal,
    toggle: (kind: "audio" | "video") => controls.current.toggle(kind),
    hangup: () => controls.current.hangup(),
    flipCamera: () => controls.current.flip(),
    shareScreen: () => controls.current.share(),
  };
}
