import assert from 'node:assert/strict';
import test from './playwrightCase';
import { MAX_BUFFER_BYTES, PacketWindow } from '../apps/client/lib/recording/packet-window';
test('a twenty-minute stream retains only the last minute of encoded packets', () => {
  const ring = new PacketWindow();
  for (let second = 0; second < 1200; second++) ring.add({ timestamp: second, duration: 1, type: second % 2 ? 'delta' : 'key', data: new Uint8Array(1000) });
  const retained = ring.between(1140, 1200);
  assert.equal(retained.length, 60); assert.equal(retained[0].timestamp, 1140); assert.equal(ring.byteLength, 60_000);
});
test('mid-call captures use the requested window and do not stop future recording', () => {
  const ring = new PacketWindow();
  for (let second = 0; second < 300; second++) ring.add({ timestamp: second, duration: 1, type: 'key', data: new Uint8Array(4) });
  const snapshot = ring.between(240, 300);
  assert.equal(snapshot[0].timestamp, 240); assert.equal(snapshot.at(-1)!.timestamp, 299);
  ring.add({ timestamp: 300, duration: 1, type: 'key', data: new Uint8Array(4) });
  assert.equal(snapshot[0].timestamp, 240); assert.equal(ring.between(241, 301).length, 60);
});
test('the byte limit bounds unexpected encoder output and cleanup releases all packets', () => {
  const ring = new PacketWindow();
  for (let i = 0; i < 4; i++) ring.add({ timestamp: i, duration: 1, type: 'key', data: new Uint8Array(MAX_BUFFER_BYTES / 2) });
  assert.equal(ring.byteLength, MAX_BUFFER_BYTES); ring.prune(100); assert.equal(ring.byteLength, 0);
  ring.clear(); assert.deepEqual(ring.between(0, 100), []);
});
