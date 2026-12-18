"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import { getGroupCall, GroupCallApiError, leaveGroupCall, setGroupMedia, type GroupParticipant, type GroupSocketEvents } from "./groupCall";
import { createGroupMesh, type GroupMesh, type MeshConnection } from "./groupMesh";
import type { GroupSignalInbox } from "./groupSignalInbox";
import { ICE_SERVERS } from "./iceServers";

export type GroupCallPhase = "preparing" | "live" | "ended";

// Asks for the microphone and camera one at a time, so a missing or denied
// device does not stop the other (same idea as the one-to-one call).
async function captureLocalMedia(): Promise<{ stream: MediaStream; notice: string }> {
  const stream = new MediaStream();
  const missing: string[] = [];
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return { stream, notice: "This browser cannot use the camera or microphone here. You can still see and hear others." };
  }
  for (const [kind, constraints] of [["microphone", { audio: true }], ["camera", { video: { facingMode: "user" } }]] as const) {
    try {
      const captured = await navigator.mediaDevices.getUserMedia(constraints);
      for (const track of captured.getTracks()) stream.addTrack(track);
    } catch {
      missing.push(kind);
    }
  }
  return { stream, notice: missing.length ? `Your ${missing.join(" and ")} could not be used, so others cannot ${missing.length === 2 ? "see or hear" : missing[0] === "camera" ? "see" : "hear"} you.` : "" };
}

// For the group call screen responsible for FR-019 media using the group routes, the group.* socket events and one RTCPeerConnection per other person via createGroupMesh to do the call itself.
// `initial` is the snapshot when the group became ready. Refresh membership
// before negotiating so a join that happened before mounting is included.
export function useGroupCall({
  groupId,
  initial,
  selfId,
  getSocket,
  signalInbox,
  onEnded,
}: {
  groupId: string;
  initial: { participants: GroupParticipant[] };
  selfId: string;
  getSocket: () => Socket | null;
  signalInbox: GroupSignalInbox;
  onEnded: (reason: "left" | "ended") => void;
}) {
  const [phase, setPhase] = useState<GroupCallPhase>("preparing");
  const [participants, setParticipants] = useState<GroupParticipant[]>(initial.participants);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [notice, setNotice] = useState("");
  const controls = useRef<{ toggle: (field: "muted" | "camera_off") => void; leave: () => void }>({ toggle: () => {}, leave: () => {} });
  const onEndedRef = useRef(onEnded);
  useEffect(() => { onEndedRef.current = onEnded; });

  useEffect(() => {
    const found = getSocket();
    if (!found) return;
    const socket: Socket = found;
    const self = selfId.toLowerCase();
    let disposed = false;
    let finished = false;
    let mesh: GroupMesh | null = null;
    let local: MediaStream | null = null;
    const members = new Set(initial.participants.map((row) => row.user_id.toLowerCase()));
    const membershipChanges: { userId: string; joined: boolean }[] = [];
    const mediaChanges = new Map<string, Pick<GroupParticipant, "muted" | "camera_off">>();
    let stopSignals = () => {};

    function teardown() {
      stopSignals();
      mesh?.closeAll();
      mesh = null;
      local?.getTracks().forEach((track) => track.stop());
      local = null;
      setLocalStream(null);
      setRemoteStreams({});
    }

    function finish(reason: "left" | "ended") {
      if (finished) return;
      finished = true;
      teardown();
      signalInbox.clear(groupId);
      setPhase("ended");
      onEndedRef.current(reason);
    }

    function patch(userId: string, change: Partial<GroupParticipant>) {
      setParticipants((current) => current.map((row) => (row.user_id === userId ? { ...row, ...change } : row)));
    }

    async function start() {
      const captured = await captureLocalMedia();
      if (disposed || finished) { captured.stream.getTracks().forEach((track) => track.stop()); return; }
      local = captured.stream;
      setLocalStream(captured.stream);
      setNotice(captured.notice);
      let snapshot;
      try {
        snapshot = await getGroupCall(groupId);
      } catch (error) {
        if (disposed || finished) return;
        if (error instanceof GroupCallApiError && error.status === 404) finish("ended");
        else setNotice("The group call could not be loaded. Leave and try again.");
        return;
      }
      if (disposed || finished) return;
      const latest = new Map(snapshot.participants.map(row => [row.user_id.toLowerCase(), row]));
      // Events may be newer than the in-flight membership response.
      for (const { userId, joined } of membershipChanges) {
        if (!joined) latest.delete(userId);
        else if (!latest.has(userId)) latest.set(userId, { user_id: userId, muted: false, camera_off: false });
      }
      for (const [userId, change] of mediaChanges) {
        const row = latest.get(userId);
        if (row) latest.set(userId, { ...row, ...change });
      }
      members.clear();
      for (const userId of latest.keys()) members.add(userId);
      setParticipants([...latest.values()]);
      mesh = createGroupMesh({
        selfId: self,
        createConnection: () => new RTCPeerConnection({ iceServers: ICE_SERVERS }) as unknown as MeshConnection,
        localStream: () => local,
        sendSignal: (toUserId, payload) => { if (socket.connected) socket.emit("group.signal", { group_id: groupId, to_user_id: toUserId, payload }); },
        onRemoteStream: (userId, stream) => setRemoteStreams((current) => ({ ...current, [userId]: stream })),
        onPeerGone: (userId) => setRemoteStreams((current) => { const next = { ...current }; delete next[userId]; return next; }),
      });
      mesh.setParticipants(members);
      // Subscribing after capture leaves the queue intact if Strict Mode
      // cancels the first effect while a device permission request is pending.
      stopSignals = signalInbox.subscribe(groupId, signal => mesh?.handleSignal(signal.from_user_id, signal.payload));
      membershipChanges.length = 0;
      mediaChanges.clear();
      setPhase("live");
      // A missing device is shown to the others as off.
      const muted = captured.stream.getAudioTracks().length === 0;
      const cameraOff = captured.stream.getVideoTracks().length === 0;
      if (muted || cameraOff) {
        void setGroupMedia(groupId, { muted, camera_off: cameraOff }).catch(() => {});
        patch(self, { muted, camera_off: cameraOff });
      }
    }

    const onJoined = ({ group_id, user_id }: GroupSocketEvents["group.joined"]) => {
      if (group_id !== groupId) return;
      const userId = user_id.toLowerCase();
      members.add(userId);
      if (!mesh) membershipChanges.push({ userId, joined: true });
      mesh?.addParticipant(user_id);
      setParticipants(current => current.some(row => row.user_id === userId) ? current : [...current, { user_id: userId, muted: false, camera_off: false }]);
    };
    const onLeft = ({ group_id, user_id }: GroupSocketEvents["group.left"]) => {
      if (group_id !== groupId) return;
      members.delete(user_id.toLowerCase());
      if (!mesh) membershipChanges.push({ userId: user_id.toLowerCase(), joined: false });
      mesh?.removeParticipant(user_id);
      setParticipants((current) => current.filter((row) => row.user_id !== user_id));
    };
    const onMedia = ({ group_id, user_id, muted, camera_off }: GroupSocketEvents["group.media"]) => {
      if (group_id !== groupId) return;
      if (!mesh) mediaChanges.set(user_id.toLowerCase(), { muted, camera_off });
      patch(user_id, { muted, camera_off });
    };
    const onEnd = ({ group_id }: GroupSocketEvents["group.ended"]) => {
      if (group_id === groupId) finish("ended");
    };
    socket.on("group.joined", onJoined);
    socket.on("group.left", onLeft);
    socket.on("group.media", onMedia);
    socket.on("group.ended", onEnd);

    // Closing the tab leaves the group, so nobody stays in it as a ghost.
    const pageLeave = () => { if (!finished) navigator.sendBeacon?.(`/api/group-calls/${encodeURIComponent(groupId)}/leave`); };
    window.addEventListener("pagehide", pageLeave);

    controls.current = {
      toggle(field) {
        if (!local || finished) return;
        const tracks = field === "muted" ? local.getAudioTracks() : local.getVideoTracks();
        if (tracks.length === 0) return;
        const off = tracks.some((track) => track.enabled);
        tracks.forEach((track) => { track.enabled = !off; });
        patch(self, { [field]: off });
        void setGroupMedia(groupId, { [field]: off }).catch(() => setNotice("Your change could not be sent to the others."));
      },
      leave() {
        if (finished) return;
        void leaveGroupCall(groupId).catch(() => {}).finally(() => finish("left"));
      },
    };

    void start();

    return () => {
      disposed = true;
      socket.off("group.joined", onJoined);
      socket.off("group.left", onLeft);
      socket.off("group.media", onMedia);
      socket.off("group.ended", onEnd);
      window.removeEventListener("pagehide", pageLeave);
      teardown();
    };
    // The group, the person and the socket do not change during a call.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, selfId, signalInbox]);

  const me = participants.find((row) => row.user_id.toLowerCase() === selfId.toLowerCase());
  return {
    phase,
    participants,
    localStream,
    remoteStreams,
    notice,
    muted: me?.muted ?? false,
    cameraOff: me?.camera_off ?? false,
    toggleMute: useCallback(() => controls.current.toggle("muted"), []),
    toggleCamera: useCallback(() => controls.current.toggle("camera_off"), []),
    leave: useCallback(() => controls.current.leave(), []),
  };
}
