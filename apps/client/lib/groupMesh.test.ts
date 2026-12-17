import assert from "node:assert/strict";
import test from "node:test";
import type { GroupSignalPayload } from "./groupCall";
import { createGroupMesh, offersTo, planPeers, type GroupMesh, type MeshConnection } from "./groupMesh";

// For the group call mesh responsible for FR-019 using a fake RTCPeerConnection via the pure module to do who-offers, add, remove and routing without a browser.
class FakeConnection implements MeshConnection {
  localDescription: { type: string; sdp: string } | null = null;
  remoteDescription: { type: string; sdp: string } | null = null;
  connectionState = "new";
  onicecandidate: MeshConnection["onicecandidate"] = null;
  ontrack: MeshConnection["ontrack"] = null;
  onconnectionstatechange: (() => void) | null = null;
  closed = false;
  transceivers: { direction: string; source: unknown }[] = [];
  tracks: unknown[] = [];
  candidates: unknown[] = [];
  constructor(readonly owner: string) {}
  addTrack(track: MediaStreamTrack) { this.tracks.push(track); return {}; }
  addTransceiver(source: unknown, init: { direction: "sendrecv" }) { this.transceivers.push({ direction: init.direction, source }); return {}; }
  getTransceivers() { return this.transceivers; }
  async createOffer() { return { type: "offer" as const, sdp: `offer-from-${this.owner}` }; }
  async createAnswer() { return { type: "answer" as const, sdp: `answer-from-${this.owner}` }; }
  async setLocalDescription(description: RTCSessionDescriptionInit) { this.localDescription = { type: description.type, sdp: description.sdp ?? "" }; }
  async setRemoteDescription(description: RTCSessionDescriptionInit) { this.remoteDescription = { type: description.type, sdp: description.sdp ?? "" }; }
  async addIceCandidate(candidate: RTCIceCandidateInit) { this.candidates.push(candidate); }
  close() { this.closed = true; }
}

const settle = async () => { for (let index = 0; index < 20; index++) await new Promise((resolve) => setImmediate(resolve)); };
const stream = { getTracks: () => [{ kind: "audio" }, { kind: "video" }] } as unknown as MediaStream;
const ids = ["a1", "b2", "c3", "d4", "e5"];

function mesh(selfId: string, extra: Partial<Parameters<typeof createGroupMesh>[0]> = {}) {
  const sent: Array<{ to: string; payload: GroupSignalPayload }> = [];
  const connections = new Map<string, FakeConnection>();
  const streams: string[] = [];
  const gone: string[] = [];
  let created = 0;
  const group = createGroupMesh({
    selfId,
    createConnection: () => {
      const connection = new FakeConnection(selfId);
      // Connections are made in order, so the test looks them up by who they are for.
      connections.set(`#${created++}`, connection);
      return connection;
    },
    localStream: () => stream,
    sendSignal: (to, payload) => sent.push({ to, payload }),
    onRemoteStream: (userId) => streams.push(userId),
    onPeerGone: (userId) => gone.push(userId),
    ...extra,
  });
  return { group, sent, connections, streams, gone, all: () => [...connections.values()] };
}

test("only the smaller user id offers, whichever way round it is asked", () => {
  assert.equal(offersTo("a1", "b2"), true);
  assert.equal(offersTo("b2", "a1"), false);
  assert.equal(offersTo("A1", "b2"), true);
  for (const first of ids) for (const second of ids) {
    if (first !== second) assert.notEqual(offersTo(first, second), offersTo(second, first));
  }
});

test("planPeers adds new people, removes those who left, and never plans for yourself", () => {
  assert.deepEqual(planPeers("a1", ["a1", "b2", "c3"], []), { add: ["b2", "c3"], remove: [] });
  assert.deepEqual(planPeers("a1", ["a1", "b2"], ["b2", "c3"]), { add: [], remove: ["c3"] });
  assert.deepEqual(planPeers("a1", ["A1", "B2"], ["b2"]), { add: [], remove: [] });
});

test("one connection per other person, and only the smaller id sends an offer", async () => {
  const smaller = mesh("b2");
  smaller.group.setParticipants(["a1", "b2", "c3", "d4"]);
  await settle();
  assert.equal(smaller.all().length, 3);
  // b2 offers to c3 and d4, and waits for a1's offer.
  assert.deepEqual(smaller.sent.map((row) => [row.to, row.payload.type]).sort(), [["c3", "offer"], ["d4", "offer"]]);
  assert.deepEqual(smaller.group.peerIds().sort(), ["a1", "c3", "d4"]);
  // The offerers send audio and video, the answerer adds its tracks.
  const [forA1, forC3] = smaller.all();
  assert.equal(forA1.tracks.length, 2);
  assert.equal(forA1.transceivers.length, 0);
  assert.equal(forC3.transceivers.length, 2);
});

test("a joiner gets one new connection, and someone who leaves is closed and reported", async () => {
  const mine = mesh("a1");
  mine.group.setParticipants(["a1", "b2"]);
  mine.group.addParticipant("c3");
  mine.group.addParticipant("c3");
  assert.equal(mine.all().length, 2);
  await settle();
  const toB2 = mine.all()[0];
  mine.group.removeParticipant("b2");
  assert.equal(toB2.closed, true);
  assert.deepEqual(mine.gone, ["b2"]);
  assert.deepEqual(mine.group.peerIds(), ["c3"]);
  // Setting the list again drops anyone missing from it.
  mine.group.setParticipants(["a1"]);
  assert.deepEqual(mine.gone, ["b2", "c3"]);
  assert.deepEqual(mine.group.peerIds(), []);
});

test("offer, answer and candidates are routed to the right side", async () => {
  const answerer = mesh("b2");
  answerer.group.setParticipants(["a1", "b2"]);
  const connection = answerer.all()[0];
  // Candidates before the offer wait for it.
  answerer.group.handleSignal("a1", { type: "candidate", candidate: { candidate: "c1", sdpMid: "0", sdpMLineIndex: 0, usernameFragment: null } });
  await settle();
  assert.equal(connection.candidates.length, 0);

  answerer.group.handleSignal("a1", { type: "offer", sdp: "offer-from-a1" });
  await settle();
  assert.deepEqual(connection.remoteDescription, { type: "offer", sdp: "offer-from-a1" });
  assert.equal(connection.candidates.length, 1);
  assert.deepEqual(answerer.sent.map((row) => [row.to, row.payload.type, (row.payload as { sdp: string }).sdp]), [["a1", "answer", "answer-from-b2"]]);
  answerer.group.handleSignal("a1", { type: "candidate", candidate: { candidate: "c2", sdpMid: "0", sdpMLineIndex: 0, usernameFragment: null } });
  await settle();
  assert.equal(connection.candidates.length, 2);

  const offerer = mesh("a1");
  offerer.group.setParticipants(["a1", "b2"]);
  await settle();
  offerer.group.handleSignal("b2", { type: "answer", sdp: "answer-from-b2" });
  await settle();
  assert.deepEqual(offerer.all()[0].remoteDescription, { type: "answer", sdp: "answer-from-b2" });
});

test("an offer from the wrong side, an answer nobody asked for, and signals from strangers are ignored", async () => {
  const offerer = mesh("a1");
  offerer.group.setParticipants(["a1", "b2"]);
  await settle();
  offerer.sent.length = 0;
  offerer.group.handleSignal("b2", { type: "offer", sdp: "x" });
  offerer.group.handleSignal("a1", { type: "answer", sdp: "x" });
  await settle();
  assert.equal(offerer.all()[0].remoteDescription, null);
  assert.equal(offerer.sent.length, 0);

  const answerer = mesh("b2");
  answerer.group.setParticipants(["a1", "b2"]);
  answerer.group.handleSignal("a1", { type: "answer", sdp: "x" });
  await settle();
  assert.equal(answerer.all()[0].remoteDescription, null);
});

test("a signal that arrives before the person is added is used once they are", async () => {
  const mine = mesh("b2");
  mine.group.setParticipants(["b2"]);
  mine.group.handleSignal("a1", { type: "offer", sdp: "offer-from-a1" });
  assert.equal(mine.all().length, 0);
  mine.group.addParticipant("a1");
  await settle();
  assert.deepEqual(mine.sent.map((row) => [row.to, row.payload.type]), [["a1", "answer"]]);
});

test("remote media and local candidates are passed on, and the answerer's own tracks are sent", async () => {
  const mine = mesh("a1");
  mine.group.setParticipants(["a1", "b2"]);
  await settle();
  const connection = mine.all()[0];
  connection.ontrack?.({ streams: [stream] });
  assert.deepEqual(mine.streams, ["b2"]);
  connection.onicecandidate?.({ candidate: { toJSON: () => ({ candidate: "cand", sdpMid: "0", sdpMLineIndex: 1 }) } });
  connection.onicecandidate?.({ candidate: null });
  assert.deepEqual(mine.sent.at(-1), { to: "b2", payload: { type: "candidate", candidate: { candidate: "cand", sdpMid: "0", sdpMLineIndex: 1, usernameFragment: null } } });
  assert.equal(mine.sent.filter((row) => row.payload.type === "candidate").length, 1);
});

test("closing everything closes each connection and ignores later signals", async () => {
  const mine = mesh("a1");
  mine.group.setParticipants(["a1", "b2", "c3"]);
  await settle();
  mine.group.closeAll();
  assert.ok(mine.all().every((connection) => connection.closed));
  assert.deepEqual(mine.group.peerIds(), []);
  mine.sent.length = 0;
  mine.group.handleSignal("b2", { type: "answer", sdp: "late" });
  mine.group.addParticipant("d4");
  await settle();
  assert.equal(mine.all().length, 2);
  assert.equal(mine.sent.length, 0);
});

test("five people end up with every pair connected and exactly one offer per pair", async () => {
  const meshes = new Map<string, ReturnType<typeof mesh>>();
  const offers: string[] = [];
  for (const id of ids) {
    const person: ReturnType<typeof mesh> = mesh(id, {
      sendSignal: (to, payload) => {
        if (payload.type === "offer") offers.push(`${id}>${to}`);
        meshes.get(to)!.group.handleSignal(id, payload);
      },
    });
    meshes.set(id, person);
  }
  for (const person of meshes.values()) person.group.setParticipants(ids);
  await settle();

  assert.equal(offers.length, 10);
  assert.equal(new Set(offers.map((row) => row.split(">").sort().join("-"))).size, 10);
  for (const [id, person] of meshes) {
    assert.equal(person.all().length, 4, id);
    for (const connection of person.all()) {
      assert.ok(connection.localDescription, id);
      assert.ok(connection.remoteDescription, id);
    }
  }
  const groups: GroupMesh[] = [...meshes.values()].map((person) => person.group);
  groups.forEach((group) => group.closeAll());
});
