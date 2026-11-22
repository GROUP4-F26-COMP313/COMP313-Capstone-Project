import assert from "node:assert/strict";
import test, { type TestContext } from "./playwrightCase";
import { createMatchRepository, type MatchParticipant } from "../apps/server/src/repositories/match.repository";
import { createQueueRepository } from "../apps/server/src/repositories/queue.repository";
import { createQueueService } from "../apps/server/src/services/queue.service";
import { createCallService } from "../apps/server/src/services/call.service";

function fixture(t: TestContext) {
  const matches = createMatchRepository();
  const queue = createQueueService(createQueueRepository(), matches);
  const calls = createCallService(matches, queue);
  const person = (name: string): MatchParticipant => ({
    id: name, user_id: name, connection_id: `${name}-tab`, target_languages: ["fr"], target_language: "fr", joined_at: new Date().toISOString(),
    profile: { display_name: name, username: name, native_language: "en", proficient: [], targets: ["fr"] },
  });
  const match = matches.add(person("ada"), person("bea"));
  queue.connect("ada-tab", "ada", "ada-token");
  queue.connect("bea-tab", "bea", "bea-token");
  const sent: Array<{ to: string; name: string; data: Record<string, unknown> }> = [];
  calls.events.on("send", (to, name, data) => sent.push({ to, name, data }));
  t.after(() => calls.close());
  const data = { match_id: match.id };
  function start() {
    calls.ready("ada", "ada-tab", data);
    calls.ready("bea", "bea-tab", data);
    sent.length = 0;
  }
  return { matches, queue, calls, match, sent, data, start };
}

test("only both matched owning tabs can start, with one offerer and the saved media choices", ({ t }) => {
  const f = fixture(t);
  f.calls.media("ada", "ada-tab", { ...f.data, audio: false, video: false });
  f.sent.length = 0;
  f.calls.ready("ada", "ada-tab", f.data);
  assert.equal(f.sent.length, 0);
  f.calls.ready("bea", "bea-tab", f.data);
  assert.deepEqual(f.sent.map(event => [event.to, event.name, event.data.initiator]), [["ada-tab", "call.start", true], ["bea-tab", "call.start", false]]);
  assert.deepEqual(f.sent[1].data.media, { audio: false, video: false });
  f.calls.ready("ada", "ada-tab", f.data);
  assert.equal(f.sent.length, 2);
});

test("outsiders, other tabs, and stale match ids cannot signal, change media, or hang up", ({ t }) => {
  const f = fixture(t);
  f.start();
  for (const [user, tab, id] of [["outsider", "outsider-tab", f.match.id], ["ada", "ada-other-tab", f.match.id], ["ada", "ada-tab", "old-match"]]) {
    assert.throws(() => f.calls.ready(user, tab, { match_id: id }));
    assert.throws(() => f.calls.media(user, tab, { match_id: id, audio: true, video: true }));
    assert.throws(() => f.calls.signal(user, tab, { match_id: id, description: { type: "offer", sdp: "test" } }));
    assert.throws(() => f.calls.hangup(user, tab, { match_id: id }));
    assert.throws(() => f.calls.connection(user, tab, { match_id: id, connected: false }));
  }
  assert.equal(f.sent.length, 0);
  assert.equal(f.matches.get("ada")?.id, f.match.id);
});

test("SDP and ICE are forwarded only to the partner with no caller-supplied destination", ({ t }) => {
  const f = fixture(t);
  assert.throws(() => f.calls.signal("ada", "ada-tab", { ...f.data, description: { type: "offer", sdp: "test" } }));
  f.start();
  f.calls.signal("ada", "ada-tab", { ...f.data, description: { type: "offer", sdp: "test-sdp", to: "outsider" } });
  f.calls.signal("bea", "bea-tab", { ...f.data, candidate: { candidate: "candidate:test", sdpMid: "0", sdpMLineIndex: 0 } });
  assert.deepEqual(f.sent.map(event => event.to), ["bea-tab", "ada-tab"]);
  assert.deepEqual(f.sent[0].data.description, { type: "offer", sdp: "test-sdp" });
  for (const message of [{ description: { type: "rollback", sdp: "x" } }, { description: { type: "offer", sdp: "x".repeat(65_536) } }, { candidate: { candidate: 5 } }, { candidate: { candidate: "x", sdpMLineIndex: -1 } }]) {
    assert.throws(() => f.calls.signal("ada", "ada-tab", { ...f.data, ...message }));
  }
  assert.equal(f.sent.length, 2);
});

test("camera and mic status reaches only the partner and invalid state is rejected", ({ t }) => {
  const f = fixture(t);
  f.calls.media("ada", "ada-tab", { ...f.data, audio: true, video: false });
  assert.deepEqual(f.sent, [{ to: "bea-tab", name: "call.media", data: { ...f.data, audio: true, video: false } }]);
  assert.throws(() => f.calls.media("ada", "ada-tab", { ...f.data, audio: "yes", video: true }));
  f.calls.media("ada", "ada-tab", { ...f.data, audio: true, video: true, sharing: true });
  assert.deepEqual(f.sent[1].data, { ...f.data, audio: true, video: true, sharing: true });
  assert.throws(() => f.calls.media("ada", "ada-tab", { ...f.data, audio: true, video: true, sharing: "yes" }));
});

test("a brief loss preserves the match and recovery cancels its deadline", ({ t }) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(t);
  f.start();
  f.calls.connection("ada", "ada-tab", { ...f.data, connected: false });
  t.mock.timers.tick(14_999);
  assert.equal(f.queue.getState("ada").status, "matched");
  f.calls.connection("ada", "ada-tab", { ...f.data, connected: true });
  t.mock.timers.tick(30_000);
  assert.equal(f.queue.getState("bea").status, "matched");
  assert.equal(f.sent.filter(event => event.name === "call.ended").length, 0);
});

test("15 seconds of loss ends both users, and repeat failures do not extend the timeout", ({ t }) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(t);
  f.start();
  f.calls.connection("ada", "ada-tab", { ...f.data, connected: false });
  t.mock.timers.tick(10_000);
  f.calls.connection("ada", "ada-tab", { ...f.data, connected: false });
  t.mock.timers.tick(5000);
  assert.equal(f.queue.getState("ada").status, "idle");
  assert.equal(f.queue.getState("bea").status, "idle");
  assert.deepEqual(f.sent.filter(event => event.name === "call.ended").map(event => [event.to, event.data.reason]), [["ada-tab", "connection-lost"], ["bea-tab", "connection-lost"]]);
});

test("hangup ends both immediately and cancels pending recovery", ({ t }) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(t);
  f.start();
  f.calls.connection("bea", "bea-tab", { ...f.data, connected: false });
  f.calls.hangup("ada", "ada-tab", f.data);
  t.mock.timers.tick(30_000);
  assert.equal(f.queue.getState("bea").status, "idle");
  assert.equal(f.sent.filter(event => event.name === "call.ended").length, 2);
  assert.throws(() => f.calls.signal("bea", "bea-tab", { ...f.data, description: { type: "answer", sdp: "late" } }));
});

test("a recovered owning socket keeps the match; another tab cannot resume it", ({ t }) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture(t);
  assert.equal(f.calls.disconnect("ada", "ada-tab"), true);
  f.queue.disconnect("ada-tab", true);
  f.calls.resume("ada", "other-tab");
  t.mock.timers.tick(14_000);
  f.queue.connect("ada-tab", "ada", "ada-token");
  f.calls.resume("ada", "ada-tab");
  t.mock.timers.tick(10_000);
  assert.equal(f.queue.getState("ada").status, "matched");
});

test("logout also ends a match whose socket is temporarily offline", ({ t }) => {
  const f = fixture(t);
  f.calls.disconnect("ada", "ada-tab");
  f.queue.disconnect("ada-tab", true);
  f.queue.logout("ada-token");
  assert.equal(f.queue.getState("bea").status, "idle");
});
