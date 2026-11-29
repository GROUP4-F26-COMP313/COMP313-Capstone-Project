import { expect, test, type Browser, type Page } from '@playwright/test';
import { acceptGuidelinesIfNeeded, password, uniqueAccount } from './support';

declare global { interface Window { recordingEncodes: { video: number; audio: number } } }

test.describe.configure({ mode: 'serial' });
test.use({ permissions: ['camera', 'microphone'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] } });

async function pair(browser: Browser, baseURL: string | undefined, unsupported = false) {
  const contexts = await Promise.all([browser.newContext({ baseURL, ignoreHTTPSErrors: true, permissions: ['camera', 'microphone'] }), browser.newContext({ baseURL, ignoreHTTPSErrors: true, permissions: ['camera', 'microphone'] })]);
  for (let index = 0; index < contexts.length; index++) {
    await contexts[index].addInitScript(({ index, unsupported }) => {
      if (unsupported && index === 0) Object.defineProperty(window, 'AudioEncoder', { value: undefined, configurable: true });
      window.recordingEncodes = { video: 0, audio: 0 };
      if (typeof VideoEncoder !== 'undefined') {
        const encode = VideoEncoder.prototype.encode;
        VideoEncoder.prototype.encode = function(frame, options) { window.recordingEncodes.video++; encode.call(this, frame, options); };
      }
      if (typeof AudioEncoder !== 'undefined') {
        const encode = AudioEncoder.prototype.encode;
        AudioEncoder.prototype.encode = function(frame) { window.recordingEncodes.audio++; encode.call(this, frame); };
      }
      if (!navigator.mediaDevices) return;
      const streams: MediaStream[] = [];
      const audioContexts: AudioContext[] = [];
      window.addEventListener('recording-test-cleanup', () => {
        streams.forEach(stream => stream.getTracks().forEach(track => track.stop()));
        audioContexts.forEach(context => { void context.close(); });
      });
      const started = performance.now();
      navigator.mediaDevices.getUserMedia = async constraints => {
        const stream = new MediaStream();
        if (constraints?.video) {
          const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
          const paint = canvas.getContext('2d')!;
          const video = canvas.captureStream(15); streams.push(video);
          function frame() {
            if (video.getVideoTracks()[0].readyState !== 'live') return;
            paint.fillStyle = index ? '#2045dc' : '#db2525'; paint.fillRect(0, 0, 640, 360);
            paint.fillStyle = '#ffffff'; paint.font = '36px sans-serif'; paint.fillText(`${index ? 'B' : 'A'} ${(performance.now() - started) / 1000 | 0}`, 50, 170);
            requestAnimationFrame(frame);
          }
          frame(); video.getTracks().forEach(track => stream.addTrack(track));
        }
        if (constraints?.audio) {
          const audioOptions = { sinkId: { type: 'none' as const } };
          const audio = new AudioContext(audioOptions); audioContexts.push(audio); const oscillator = audio.createOscillator(); oscillator.frequency.value = index ? 660 : 440;
          const gain = audio.createGain(); gain.gain.value = .15;
          const destination = audio.createMediaStreamDestination(); oscillator.connect(gain).connect(destination); oscillator.start(); void audio.resume();
          destination.stream.getTracks().forEach(track => stream.addTrack(track));
        }
        return stream;
      };
      navigator.mediaDevices.getDisplayMedia = async () => {
        const canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 540;
        const paint = canvas.getContext('2d')!; const stream = canvas.captureStream(15);
        const track = stream.getVideoTracks()[0]; const settings = track.getSettings.bind(track);
        track.getSettings = () => ({ ...settings(), displaySurface: 'monitor' });
        function frame() { if (track.readyState !== 'live') return; paint.fillStyle = '#16bb54'; paint.fillRect(0, 0, 960, 540); paint.fillStyle = 'white'; paint.font = '42px sans-serif'; paint.fillText('Shared evidence screen', 60, 200); requestAnimationFrame(frame); }
        frame(); return stream;
      };
    }, { index, unsupported });
  }
  const pages = await Promise.all(contexts.map(context => context.newPage()));
  const errors: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i]; page.on('pageerror', error => errors.push(error.message));
    const account = uniqueAccount();
    const signup = await page.request.post('/api/session/signup', { data: { ...account, password } }); expect(signup.ok(), await signup.text()).toBe(true);
    const savedProfile = await page.request.put('/api/profile', { data: { native_language: i ? 'fr' : 'en', proficient: [{ language: i ? 'fr' : 'en', claimed_cefr: 'C2' }], targets: [i ? 'en' : 'fr'], introduction: 'Recording browser verification' } });
    expect(savedProfile.ok(), await savedProfile.text()).toBe(true);
    await page.goto('/dashboard');
    await acceptGuidelinesIfNeeded(page);
    await expect(page.getByRole('button', { name: 'Join queue', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Join queue', exact: true }).click();
  }
  for (const page of pages) {
    await expect(page.getByText('You’re connected', { exact: true })).toBeVisible();
    await expect.poll(() => page.locator('.call-remote > video').evaluate(element => {
      const video = element as HTMLVideoElement;
      return video.readyState >= 2 && video.videoWidth > 0;
    })).toBe(true);
  }
  return { pages, errors, close: async () => {
    // End the active peer call and release synthetic audio before Chromium
    // destroys both connected browser contexts.
    await Promise.all(pages.map(async page => {
      if (page.isClosed()) return;
      await page.evaluate(() => document.querySelector<HTMLButtonElement>('.call-hangup')?.click());
      await expect(page.getByRole('heading', { name: 'Call ended', exact: true })).toBeVisible({ timeout: 2000 }).catch(() => {});
      await page.evaluate(() => window.dispatchEvent(new Event('recording-test-cleanup')));
    }));
    await Promise.all(contexts.map(context => context.close()));
  } };
}

async function openReport(page: Page) {
  const button = page.locator('.call-header').getByRole('button', { name: 'Report', exact: true });
  await expect(button).toBeEnabled({ timeout: 30_000 });
  await expect(page.locator('.call-controls').getByRole('button', { name: 'Report', exact: true })).toHaveCount(0);
  const clickedAt = Date.now();
  await button.click();
  const dialog = page.getByRole('dialog', { name: 'Report user', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('video')).toHaveCount(0);
  await expect(dialog.getByRole('link')).toHaveCount(0);
  await expect(dialog.getByText(/S3|Download clip|Capture evidence/)).toHaveCount(0);
  await expect(dialog.getByText(/last 60 seconds before you pressed Report/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Report user', exact: true })).toBeEnabled();
  return { dialog, clickedAt };
}

// After a report is saved, the panel asks what to do next (18.2). These tests stay in the call.
async function keepTalking(page: Page) {
  const next = page.getByRole('dialog', { name: 'Report sent', exact: true });
  await expect(next.getByRole('button', { name: 'Block and Leave', exact: true })).toBeVisible();
  await expect(next.getByRole('button', { name: 'Leave', exact: true })).toBeVisible();
  await next.getByRole('button', { name: 'Keep talking', exact: true }).click();
  await expect(next).toHaveCount(0);
}

type Upload = { body: Buffer; capturedAt: string; savedId?: string };
async function interceptEvidence(page: Page, realS3 = false, failFirst = false) {
  const uploads: Upload[] = [];
  if (!realS3) {
    await page.route('**/api/matches/*/recording-context', route => route.fulfill({ status: 200, json: { session_id: '00000000-0000-4000-8000-000000000001', development_uploads: true } }));
    await page.route('**/api/calls/*/report', route => route.fulfill({ status: 201, json: { id: '00000000-0000-4000-8000-000000000003' } }));
  }
  await page.route('**/api/calls/*/recordings?purpose=report*', async route => {
    const request = route.request();
    const body = request.postDataBuffer();
    expect(body).not.toBeNull();
    const upload: Upload = { body: body!, capturedAt: request.headers()['x-recording-captured-at'] };
    uploads.push(upload);
    if (failFirst && uploads.length === 1) return route.fulfill({ status: 503, json: { message: 'Test upload failure' } });
    if (realS3) {
      // Retain metadata from the real API exchange for later access checks,
      // without rereading Chromium's response after installing a decode route.
      const response = await route.fetch({ timeout: 30_000 });
      upload.savedId = (await response.json()).id;
      return route.fulfill({ response });
    }
    return route.fulfill({ status: 201, json: { id: '00000000-0000-4000-8000-000000000002' } });
  });
  return uploads;
}

async function decodeClip(page: Page, body: Buffer, points: number[][]) {
  const url = '/__recording-verification/' + Date.now();
  await page.route('**' + url, route => route.fulfill({ status: 200, contentType: 'video/webm', body }));
  return page.evaluate(async ({ url, points }) => {
    const blob = await (await fetch(url)).blob();
    const objectUrl = URL.createObjectURL(blob);
    const video = document.createElement('video'); video.muted = true; video.playsInline = true;
    video.style.cssText = 'position:fixed;left:-10000px;width:960px;height:540px'; document.body.append(video);
    const event = (name: string) => new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Clip decoding timed out: ' + name)), 15000);
      video.addEventListener(name, () => { clearTimeout(timeout); resolve(); }, { once: true });
      video.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('Clip decoding failed')); }, { once: true });
    });
    try {
      const loaded = event('loadeddata'); video.src = objectUrl; video.load(); await loaded;
      const sought = event('seeked'); video.currentTime = Math.max(.01, video.duration - .25); await sought;
      const canvas = document.createElement('canvas'); canvas.width = 960; canvas.height = 540;
      const paint = canvas.getContext('2d')!; paint.drawImage(video, 0, 0);
      return { duration: video.duration, colors: points.map(([x,y]) => [...paint.getImageData(x,y,1,1).data]) };
    } finally { video.remove(); URL.revokeObjectURL(objectUrl); }
  }, { url, points });
}

test('report freezes the pre-click clip for 30 seconds, retries it unchanged, toasts on success, and resumes a fresh buffer', async ({ browser, baseURL }, info) => {
  test.setTimeout(150_000);
  const f = await pair(browser, baseURL);
  try {
    const realS3 = process.env.RECORDING_E2E_S3 === '1';
    const uploads = await interceptEvidence(f.pages[0], realS3, true);
    await f.pages[0].waitForTimeout(4000);
    const { dialog, clickedAt } = await openReport(f.pages[0]);
    await f.pages[0].screenshot({ path: info.outputPath('report-confirmation.png') });
    const frozen = await f.pages[0].evaluate(() => ({ ...window.recordingEncodes }));
    const partnerBefore = await f.pages[1].evaluate(() => window.recordingEncodes.video);
    await f.pages[0].waitForTimeout(30_000);
    expect(await f.pages[0].evaluate(() => window.recordingEncodes)).toEqual(frozen);
    expect(await f.pages[1].evaluate(() => window.recordingEncodes.video)).toBeGreaterThan(partnerBefore);
    await dialog.getByRole('button', { name: 'Report user', exact: true }).click();
    // The report is sent even though the clip failed; the panel offers a retry.
    const sent = f.pages[0].getByRole('dialog', { name: 'Report sent', exact: true });
    await expect(sent.getByRole('status')).toHaveText(/recording couldn.t be saved/);
    await expect(f.pages[0].locator('.call-toast')).toHaveCount(0);
    expect(await f.pages[0].evaluate(() => window.recordingEncodes)).toEqual(frozen);
    const savedResponse = f.pages[0].waitForResponse(response => response.url().includes('/recordings?') && response.url().includes('purpose=report') && response.status() === 201);
    await sent.getByRole('button', { name: 'Try again', exact: true }).click();
    await savedResponse;
    await expect(sent.getByRole('button', { name: 'Try again', exact: true })).toHaveCount(0);
    await keepTalking(f.pages[0]);
    await expect(dialog).toHaveCount(0);
    await expect(f.pages[0].locator('.call-toast')).toHaveText('Report evidence saved.');
    await f.pages[0].screenshot({ path: info.outputPath('report-toast.png') });
    expect(uploads).toHaveLength(2);
    expect(uploads[0].body.equals(uploads[1].body)).toBe(true);
    expect(uploads[0].capturedAt).toBe(uploads[1].capturedAt);
    expect(Math.abs(Date.parse(uploads[1].capturedAt) - clickedAt)).toBeLessThan(1500);
    const clip = await test.step('Decode frozen recording', () => decodeClip(f.pages[0], uploads[1].body, [[100,180],[600,180]]), { timeout: 20_000 });
    expect(clip.duration).toBeGreaterThan(2); expect(clip.duration).toBeLessThan(10);
    expect(clip.colors[0][2]).toBeGreaterThan(100); expect(clip.colors[0][2]).toBeGreaterThan(clip.colors[0][0] * 2);
    expect(clip.colors[1][0]).toBeGreaterThan(100); expect(clip.colors[1][0]).toBeGreaterThan(clip.colors[1][2] * 2);
    await test.step('Attach synthetic recording', () => info.attach('both-participants.webm', { body: uploads[1].body, contentType: 'video/webm' }), { timeout: 10_000 });
    if (realS3) {
      const recordId = uploads[1].savedId;
      expect(recordId).toMatch(/^[0-9a-f-]{36}$/);
      const playback = await test.step('Refuse learner playback', () => f.pages[0].request.get(`/api/recordings/${recordId}/playback`, { timeout: 10_000 }), { timeout: 15_000 });
      expect(playback.status()).toBe(403);
    }
    await expect.poll(() => f.pages[0].evaluate(() => window.recordingEncodes.video)).toBeGreaterThan(frozen.video);
    await f.pages[0].waitForTimeout(2500);
    const again = await openReport(f.pages[0]);
    await again.dialog.getByRole('button', { name: 'Report user', exact: true }).click();
    await keepTalking(f.pages[0]);
    await expect(again.dialog).toHaveCount(0);
    await expect.poll(() => uploads.length).toBe(3);
    const fresh = await test.step('Decode fresh recording', () => decodeClip(f.pages[0], uploads[2].body, []), { timeout: 20_000 });
    expect(fresh.duration).toBeGreaterThan(1); expect(fresh.duration).toBeLessThan(10);
    const cancel = await openReport(f.pages[0]);
    const stopped = await f.pages[0].evaluate(() => window.recordingEncodes.video);
    await cancel.dialog.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(cancel.dialog).toHaveCount(0);
    await expect.poll(() => f.pages[0].evaluate(() => window.recordingEncodes.video)).toBeGreaterThan(stopped);
    expect(f.errors).toEqual([]);
  } finally { await test.step('Release call and browser contexts', () => f.close(), { timeout: 15_000 }); }
});

test('unsupported recording reports its limitation while the call remains usable', async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL, true);
  try {
    await expect(f.pages[0].getByText(/Recording needs a browser with WebCodecs/)).toBeVisible();
    await expect(f.pages[0].locator('.call-header').getByRole('button', { name: 'Report', exact: true })).toBeDisabled();
    await expect(f.pages[0].getByRole('button', { name: 'Mute microphone', exact: true })).toBeEnabled();
    await expect(f.pages[0].getByText('You’re connected', { exact: true })).toBeVisible();
    expect(f.errors).toEqual([]);
  } finally { await test.step('Release call and browser contexts', () => f.close(), { timeout: 15_000 }); }
});

test('a report captures the last minute of shared screen and both cameras without a user preview', async ({ browser, baseURL }, info) => {
  test.setTimeout(180_000);
  const f = await pair(browser, baseURL);
  try {
    const uploads = await interceptEvidence(f.pages[0]);
    await f.pages[0].getByRole('button', { name: 'Share screen', exact: true }).click();
    await f.pages[0].getByRole('button', { name: 'Entire screen', exact: true }).click();
    await expect(f.pages[1].getByLabel('Shared screen')).toBeVisible();
    await f.pages[0].waitForTimeout(65_000);
    const { dialog } = await openReport(f.pages[0]);
    await dialog.getByRole('button', { name: 'Report user', exact: true }).click();
    await keepTalking(f.pages[0]);
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => uploads.length).toBe(1);
    const clip = await decodeClip(f.pages[0], uploads[0].body, [[100,350],[900,110],[900,400]]);
    expect(clip.duration).toBeGreaterThan(58); expect(clip.duration).toBeLessThanOrEqual(60.25);
    expect(clip.colors[0][1]).toBeGreaterThan(100); expect(clip.colors[1][2]).toBeGreaterThan(100); expect(clip.colors[2][0]).toBeGreaterThan(100);
    expect(clip.colors[0][1]).toBeGreaterThan(clip.colors[0][0] * 2);
    expect(clip.colors[1][2]).toBeGreaterThan(clip.colors[1][0] * 2);
    expect(clip.colors[2][0]).toBeGreaterThan(clip.colors[2][2] * 2);
    await info.attach('rolling-screen.webm', { body: uploads[0].body, contentType: 'video/webm' });
    expect(f.errors).toEqual([]);
  } finally { await test.step('Release call and browser contexts', () => f.close(), { timeout: 15_000 }); }
});
