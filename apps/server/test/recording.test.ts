import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test, { type TestContext } from 'node:test';
import { createApp } from '../src/app';
import { createMemoryRepository } from '../src/repositories/memory';
import { createMemoryCallSessionRepository } from '../src/repositories/callSession.repository';
import { createMemoryRecordingRepository, type RecordingRepository } from '../src/repositories/recording.repository';
import { createRecordingService, inspectRecording, RETENTION_MS, type RecordingOptions } from '../src/services/recording.service';
import type { RecordingStorage } from '../src/services/recordingStorage';
import { COOKIE_NAME, signSession } from '../src/utils/sessionCookie';
const file = readFileSync(join(__dirname, 'fixtures', 'recording.webm'));
const SECRET = 'recording-tests-only';

async function fixture(t: TestContext, overrides: Partial<RecordingOptions> = {}) {
  const accounts = createMemoryRepository(), sessions = createMemoryCallSessionRepository();
  const first = accounts.seedUser({ username: 'First', email: 'first@example.com', role: 'learner' });
  const second = accounts.seedUser({ username: 'Second', email: 'second@example.com', role: 'learner' });
  const outsider = accounts.seedUser({ username: 'Other', email: 'other@example.com', role: 'learner' });
  const admin = accounts.seedUser({ username: 'AdminRecording', email: 'adminrecording@example.com', role: 'admin' });
  const session = await sessions.create({ kind: 'queue', startedAt: new Date(Date.now() - 5000).toISOString(), participants: [first, second].map(user => ({ userId: user.id, queuedAt: null })) });
  const uploaded: string[] = [], removed: string[] = [], signed: { key: string; seconds: number; download: boolean }[] = [];
  const storage: RecordingStorage = { async put(key) { uploaded.push(key); }, async remove(key) { removed.push(key); }, async playbackUrl(key, seconds, download) { signed.push({ key, seconds, download }); return 'https://private.example.test/signed'; } };
  const options: RecordingOptions = { repository: createMemoryRecordingRepository(), storage, allowDevelopmentUploads: true, ...overrides };
  const server = createServer(createApp({ repository: accounts, callSessions: sessions, sessionSecret: SECRET, verifyIdToken: async () => { throw Error('Unused'); }, recording: options }));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const request = (user: { id: string } | null, method: string, path: string, body?: Buffer, contentType = 'video/webm') => fetch(base + path, {
    method, headers: { ...(user ? { Cookie: `${COOKIE_NAME}=${signSession(user.id, null, SECRET)}` } : {}), 'Content-Type': contentType, 'X-Recording-Captured-At': new Date().toISOString() }, ...(body ? { body: new Uint8Array(body) } : {}),
  });
  const path = `/calls/${session.id}/recordings?purpose=development`;
  return { first, second, outsider, admin, session, sessions, options, uploaded, removed, signed, request, path };
}
test('actual WebM fixture is inspected without trusting client duration headers', async () => { const duration = await inspectRecording(file); assert.ok(duration >= 1 && duration < 2); });
test('participant saves one private media object and metadata, then only an admin can obtain playback', async t => {
  const f = await fixture(t);
  const saved = await f.request(f.first, 'POST', f.path, file); assert.equal(saved.status, 201);
  const result = await saved.json() as { id: string; expires_at: string };
  const row = await f.options.repository.find(result.id); assert.ok(row);
  assert.equal(row.captured_by, f.first.id); assert.equal(row.report_id, null); assert.equal(row.purpose, 'development');
  assert.equal(Date.parse(row.expires_at) - Date.parse(row.uploaded_at), RETENTION_MS);
  assert.equal(f.uploaded[0], row.object_key); assert.equal('url' in result, false);
  for (const user of [f.first, f.second, f.outsider]) assert.equal((await f.request(user, 'GET', `/recordings/${result.id}/playback`)).status, 403);
  assert.equal((await f.request(null, 'GET', `/recordings/${result.id}/playback`)).status, 401);
  const playback = await f.request(f.admin, 'GET', `/recordings/${result.id}/playback?download=1`);
  assert.equal(playback.status, 200); assert.equal(f.signed[0].download, true); assert.ok(f.signed[0].seconds <= 300);
});
test('unauthenticated and unrelated accounts cannot upload', async t => {
  const f = await fixture(t);
  assert.equal((await f.request(null, 'POST', f.path, file)).status, 401);
  assert.equal((await f.request(f.outsider, 'POST', f.path, file)).status, 403);
  assert.equal(f.uploaded.length, 0);
});
test('development uploads are explicitly opt-in', async t => {
  const f = await fixture(t, { allowDevelopmentUploads: false });
  assert.equal((await f.request(f.first, 'POST', f.path, file)).status, 403); assert.equal(f.uploaded.length, 0);
});
test('a supplied report UUID cannot bypass the future server-side report authorizer', async t => {
  const f = await fixture(t);
  assert.equal((await f.request(f.first, 'POST', `/calls/${f.session.id}/recordings?purpose=report&report_id=00000000-0000-4000-8000-000000000001`, file)).status, 403);
  assert.equal(f.uploaded.length, 0);
});
test('the future reporting feature can authorize evidence without implementing reporting here', async t => {
  const reportId = '00000000-0000-4000-8000-000000000001';
  let called = false;
  const f = await fixture(t, { authorizeReport: async (id, user, session) => { called = true; return id === reportId && user === f.first.id && session === f.session.id; } });
  const response = await f.request(f.first, 'POST', `/calls/${f.session.id}/recordings?purpose=report&report_id=${reportId}`, file);
  assert.equal(response.status, 201); assert.equal(called, true);
  const row = await f.options.repository.find((await response.json() as { id: string }).id); assert.equal(row!.report_id, reportId);
});
test('invalid media, missing format, and an oversized body do not reach S3', async t => {
  const f = await fixture(t);
  assert.equal((await f.request(f.first, 'POST', f.path, Buffer.from('not a video'))).status, 422);
  assert.equal((await f.request(f.first, 'POST', f.path, file, 'application/octet-stream')).status, 422);
  assert.equal((await f.request(f.first, 'POST', f.path, Buffer.alloc(12 * 1024 * 1024 + 1))).status, 413);
  assert.equal(f.uploaded.length, 0);
});
test('unconfigured storage returns a clear error while the app remains available', async t => {
  const f = await fixture(t, { storage: undefined });
  assert.equal((await f.request(f.first, 'POST', f.path, file)).status, 503);
});
test('a metadata failure removes only the newly uploaded object', async t => {
  const repository: RecordingRepository = { async insert() { throw Error('Database unavailable'); }, async find() { return null; } };
  const f = await fixture(t, { repository });
  assert.equal((await f.request(f.first, 'POST', f.path, file)).status, 503); assert.deepEqual(f.removed, f.uploaded); assert.equal(f.removed.length, 1);
});
test('expired evidence cannot receive a signed URL and near-expiry URLs are capped', async t => {
  let at = Date.now();
  const f = await fixture(t, { now: () => at });
  const saved = await f.request(f.first, 'POST', f.path, file); assert.equal(saved.status, 201);
  const { id, expires_at } = await saved.json() as { id: string; expires_at: string };
  at = Date.parse(expires_at) - 2100;
  assert.equal((await f.request(f.admin, 'GET', `/recordings/${id}/playback`)).status, 200); assert.equal(f.signed[0].seconds, 2);
  at = Date.parse(expires_at);
  assert.equal((await f.request(f.admin, 'GET', `/recordings/${id}/playback`)).status, 410); assert.equal(f.signed.length, 1);
});
