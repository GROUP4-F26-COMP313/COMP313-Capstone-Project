import type { GroupSignalPayload } from "./groupCall";

// The call setup for a group, with no browser APIs of its own: the browser
// objects come in through options, so it can be tested with fakes.
// Mesh: one connection per other person, so 5 people means 4 each.

// Only one side of each pair makes the offer, so the two never offer at once:
// the one with the smaller user id.
export function offersTo(selfId: string, otherId: string): boolean {
  return selfId.toLowerCase() < otherId.toLowerCase();
}

// Which connections to open and close to match the people now in the group.
export function planPeers(selfId: string, participantIds: Iterable<string>, current: Iterable<string>) {
  const self = selfId.toLowerCase();
  const wanted = new Set([...participantIds].map((id) => id.toLowerCase()));
  wanted.delete(self);
  const have = new Set([...current].map((id) => id.toLowerCase()));
  return {
    add: [...wanted].filter((id) => !have.has(id)),
    remove: [...have].filter((id) => !wanted.has(id)),
  };
}

// The part of RTCPeerConnection used here.
export interface MeshConnection {
  addTrack(track: MediaStreamTrack, stream: MediaStream): unknown;
  addTransceiver(trackOrKind: MediaStreamTrack | "audio" | "video", init: { direction: "sendrecv"; streams: MediaStream[] }): unknown;
  getTransceivers(): { direction: string }[];
  createOffer(): Promise<RTCSessionDescriptionInit>;
  createAnswer(): Promise<RTCSessionDescriptionInit>;
  setLocalDescription(description: RTCSessionDescriptionInit): Promise<void>;
  setRemoteDescription(description: RTCSessionDescriptionInit): Promise<void>;
  addIceCandidate(candidate: RTCIceCandidateInit): Promise<void>;
  readonly localDescription: { type: string; sdp: string } | null;
  readonly remoteDescription: unknown;
  readonly connectionState: string;
  onicecandidate: ((event: { candidate: { toJSON(): RTCIceCandidateInit } | null }) => void) | null;
  ontrack: ((event: { streams: readonly MediaStream[] }) => void) | null;
  onconnectionstatechange: (() => void) | null;
  close(): void;
}

export interface MeshOptions {
  selfId: string;
  createConnection: () => MeshConnection;
  // The local camera and microphone, if any were allowed.
  localStream: () => MediaStream | null;
  sendSignal: (toUserId: string, payload: GroupSignalPayload) => void;
  onRemoteStream: (userId: string, stream: MediaStream) => void;
  onPeerGone: (userId: string) => void;
  onPeerState?: (userId: string, state: string) => void;
  onError?: (userId: string, error: unknown) => void;
}

interface Peer {
  connection: MeshConnection;
  makesOffer: boolean;
  chain: Promise<void>;
  waiting: RTCIceCandidateInit[];
}

// Signals from someone not in the list yet are kept briefly, because "joined"
// and their first offer can arrive in either order.
const MAX_WAITING_SIGNALS = 50;

// For group call media responsible for FR-019 using one RTCPeerConnection per other person via signal relay callbacks to do offers, answers and candidates.
export function createGroupMesh(options: MeshOptions) {
  const self = options.selfId.toLowerCase();
  const peers = new Map<string, Peer>();
  const participants = new Set<string>();
  const early = new Map<string, GroupSignalPayload[]>();
  let closed = false;

  function enqueue(userId: string, peer: Peer, work: () => Promise<void>) {
    peer.chain = peer.chain.then(async () => {
      if (closed || peers.get(userId) !== peer) return;
      await work();
    }).catch((error) => options.onError?.(userId, error));
  }

  async function flush(peer: Peer) {
    for (const candidate of peer.waiting.splice(0)) await peer.connection.addIceCandidate(candidate);
  }

  function open(userId: string) {
    if (peers.has(userId) || closed) return;
    const connection = options.createConnection();
    const peer: Peer = { connection, makesOffer: offersTo(self, userId), chain: Promise.resolve(), waiting: [] };
    peers.set(userId, peer);

    connection.onicecandidate = (event) => {
      if (event.candidate) options.sendSignal(userId, { type: "candidate", candidate: normalise(event.candidate.toJSON()) });
    };
    connection.ontrack = (event) => {
      const [stream] = event.streams;
      if (stream) options.onRemoteStream(userId, stream);
    };
    connection.onconnectionstatechange = () => options.onPeerState?.(userId, connection.connectionState);

    const local = options.localStream();
    if (peer.makesOffer) {
      for (const kind of ["audio", "video"] as const) {
        const track = local?.getTracks().find((item) => item.kind === kind);
        connection.addTransceiver(track ?? kind, { direction: "sendrecv", streams: local ? [local] : [] });
      }
      enqueue(userId, peer, async () => {
        await connection.setLocalDescription(await connection.createOffer());
        const description = connection.localDescription;
        if (description) options.sendSignal(userId, { type: "offer", sdp: description.sdp });
      });
    } else if (local) {
      for (const track of local.getTracks()) connection.addTrack(track, local);
    }

    for (const payload of early.get(userId) ?? []) route(userId, peer, payload);
    early.delete(userId);
  }

  function close(userId: string) {
    const peer = peers.get(userId);
    early.delete(userId);
    if (!peer) return;
    peers.delete(userId);
    peer.connection.onicecandidate = null;
    peer.connection.ontrack = null;
    peer.connection.onconnectionstatechange = null;
    peer.connection.close();
    options.onPeerGone(userId);
  }

  function route(userId: string, peer: Peer, payload: GroupSignalPayload) {
    const { connection } = peer;
    if (payload.type === "candidate") {
      const { candidate } = payload;
      enqueue(userId, peer, async () => {
        if (connection.remoteDescription) await connection.addIceCandidate(candidate);
        else peer.waiting.push(candidate);
      });
      return;
    }
    const { sdp } = payload;
    if (payload.type === "offer") {
      // Only the other side of the pair may offer.
      if (peer.makesOffer) return;
      enqueue(userId, peer, async () => {
        await connection.setRemoteDescription({ type: "offer", sdp });
        for (const transceiver of connection.getTransceivers()) transceiver.direction = "sendrecv";
        await flush(peer);
        await connection.setLocalDescription(await connection.createAnswer());
        const description = connection.localDescription;
        if (description) options.sendSignal(userId, { type: "answer", sdp: description.sdp });
      });
    } else {
      // An answer only means something to the side that offered.
      if (!peer.makesOffer) return;
      enqueue(userId, peer, async () => {
        await connection.setRemoteDescription({ type: "answer", sdp });
        await flush(peer);
      });
    }
  }

  return {
    // Match the connections to the people in the group now.
    setParticipants(ids: Iterable<string>) {
      const list = [...ids].map((id) => id.toLowerCase());
      participants.clear();
      for (const id of list) if (id !== self) participants.add(id);
      const plan = planPeers(self, list, peers.keys());
      for (const id of plan.remove) close(id);
      for (const id of plan.add) open(id);
    },
    addParticipant(id: string) {
      const userId = id.toLowerCase();
      if (userId === self || closed) return;
      participants.add(userId);
      open(userId);
    },
    removeParticipant(id: string) {
      const userId = id.toLowerCase();
      participants.delete(userId);
      close(userId);
    },
    // A relayed offer, answer or candidate from someone in the group.
    handleSignal(fromUserId: string, payload: GroupSignalPayload) {
      const userId = fromUserId.toLowerCase();
      if (closed || userId === self) return;
      const peer = peers.get(userId);
      if (peer) return route(userId, peer, payload);
      if (participants.has(userId)) return;
      const waiting = early.get(userId) ?? [];
      if (waiting.length < MAX_WAITING_SIGNALS && early.size < 8) early.set(userId, [...waiting, payload]);
    },
    peerIds: () => [...peers.keys()],
    closeAll() {
      for (const id of [...peers.keys()]) close(id);
      early.clear();
      participants.clear();
      closed = true;
    },
  };
}

export type GroupMesh = ReturnType<typeof createGroupMesh>;

function normalise(init: RTCIceCandidateInit) {
  return {
    candidate: init.candidate ?? "",
    sdpMid: init.sdpMid ?? null,
    sdpMLineIndex: init.sdpMLineIndex ?? null,
    usernameFragment: init.usernameFragment ?? null,
  };
}
