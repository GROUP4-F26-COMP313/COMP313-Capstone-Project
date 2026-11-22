import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { acceptGuidelinesIfNeeded, password, uniqueAccount } from "./support";

test.describe.configure({ mode: "serial" });
test.use({
  permissions: ["camera", "microphone"],
  ignoreHTTPSErrors: true,
  launchOptions: { args: ["--use-fake-device-for-media-stream=device-count=3", "--use-fake-ui-for-media-stream", "--auto-select-desktop-capture-source=Entire screen", "--enable-usermedia-screen-capturing"] },
});

declare global { interface Window { testPeers: RTCPeerConnection[]; testDisplays: MediaStreamTrack[]; testCancelShare: boolean; testShareActivated: boolean; testSelectedSurface?: string; testRejectMicrophone: boolean; testShareOptions: { monitorTypeSurfaces: string; selfBrowserSurface: string; surfaceSwitching: string; video: { displaySurface: string } } } }

async function screenPicker(context: BrowserContext, mode: "mock" | "unsupported") {
  await context.addInitScript(mode => {
    window.testDisplays = [];
    window.testCancelShare = false;
    Object.defineProperty(navigator.mediaDevices, "getDisplayMedia", { configurable: true, value: mode === "unsupported" ? undefined : async (options: Window["testShareOptions"]) => {
      window.testShareActivated = navigator.userActivation.isActive;
      window.testShareOptions = options;
      if (window.testCancelShare) throw new DOMException("Picker cancelled", "NotAllowedError");
      const canvas = document.createElement("canvas");
      canvas.width = 960;
      canvas.height = 540;
      const paint = canvas.getContext("2d")!;
      const stream = canvas.captureStream(15);
      const track = stream.getVideoTracks()[0];
      const settings = track.getSettings.bind(track);
      track.getSettings = () => ({ ...settings(), displaySurface: window.testSelectedSurface ?? options.video.displaySurface });
      window.testDisplays.push(track);
      function draw() {
        if (track.readyState !== "live") return;
        paint.fillStyle = "#203c57";
        paint.fillRect(0, 0, 960, 540);
        paint.fillStyle = "#f0eedf";
        paint.font = "40px sans-serif";
        paint.fillText("Shared screen", 80, 260);
        requestAnimationFrame(draw);
      }
      draw();
      return stream;
    } });
  }, mode);
}

async function observePeers(context: BrowserContext, deny: "camera" | "both" | null = null) {
  await context.addInitScript(({ deny }) => {
    const enumerate = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
    const depthSensorLabel = "fake_device_1";
    navigator.mediaDevices.enumerateDevices = async () => (await enumerate()).filter(device => device.label !== depthSensorLabel);
    window.testPeers = [];
    const Original = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Original {
      constructor(config?: RTCConfiguration) { super(config); window.testPeers.push(this); }
    };
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = constraints => {
      if (deny === "both" || (deny === "camera" && constraints?.video) || (window.testRejectMicrophone && constraints?.audio)) return Promise.reject(new DOMException("Denied by user", "NotAllowedError"));
      return capture(constraints);
    };
  }, { deny });
}

async function learner(page: Page, native: string, target: string | string[]) {
  const account = uniqueAccount();
  const signup = await page.request.post("/api/session/signup", { data: { ...account, password } });
  expect(signup.ok(), `${signup.status()} ${await signup.text()}`).toBe(true);
  expect((await page.request.put("/api/profile", { data: {
    native_language: native, proficient: [{ language: native, claimed_cefr: "C2" }], targets: Array.isArray(target) ? target : [target], introduction: "Peer call test",
  } })).ok()).toBe(true);
  await page.goto("/dashboard");
  await acceptGuidelinesIfNeeded(page);
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
}

async function pair(browser: Browser, baseURL: string | undefined, options: { mobile?: boolean; deny?: "camera" | "both"; denyPartner?: "camera" | "both"; screen?: "mock" | "unsupported"; singleCamera?: boolean; unsupportedSpeakers?: boolean; portrait?: boolean; targets?: string[] } = {}) {
  const settings = { baseURL, ignoreHTTPSErrors: true, permissions: ["camera", "microphone"] };
  const first = await browser.newContext({ ...settings, ...(options.mobile ? { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1" } : {}) });
  const second = await browser.newContext(settings);
  await observePeers(first, options.deny);
  await observePeers(second, options.denyPartner);
  if (options.screen) { await screenPicker(first, options.screen); await screenPicker(second, options.screen); }
  if (options.unsupportedSpeakers) await first.addInitScript(() => {
    Object.defineProperty(HTMLMediaElement.prototype, "setSinkId", { configurable: true, value: undefined });
  });
  if (options.portrait) await first.addInitScript(() => {
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = constraints => {
      if (!constraints?.video) return capture(constraints);
      const canvas = document.createElement("canvas");
      canvas.width = 360;
      canvas.height = 640;
      const stream = canvas.captureStream(15);
      const paint = canvas.getContext("2d")!;
      function draw() {
        if (stream.getVideoTracks()[0].readyState !== "live") return;
        paint.fillStyle = "#33536e";
        paint.fillRect(0, 0, 360, 640);
        paint.fillStyle = "#f2d7a2";
        paint.fillRect(0, 0, 360, 55);
        paint.fillStyle = "#b9cf9f";
        paint.fillRect(0, 585, 360, 55);
        paint.fillStyle = "white";
        paint.font = "25px sans-serif";
        paint.fillText("Full portrait frame", 70, 320);
        requestAnimationFrame(draw);
      }
      draw();
      return Promise.resolve(stream);
    };
  });
  if (options.singleCamera) await first.addInitScript(() => {
    const enumerate = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
    navigator.mediaDevices.enumerateDevices = async () => {
      const devices = await enumerate();
      const camera = devices.find(device => device.kind === "videoinput");
      return devices.filter(device => device.kind !== "videoinput" || device === camera);
    };
  });
  const page = await first.newPage();
  const partner = await second.newPage();
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  partner.on("pageerror", error => errors.push(error.message));
  await learner(page, "en", options.targets ?? "fr");
  await learner(partner, "fr", "en");
  const firstJoin = page.waitForRequest(request => request.url().endsWith("/api/queue") && request.method() === "POST");
  await page.getByRole("button", { name: "Join queue", exact: true }).click();
  const queuedLanguages: string[] = (await firstJoin).postDataJSON().target_languages;
  await partner.getByRole("button", { name: "Join queue", exact: true }).click();
  return { page, partner, first, second, errors, queuedLanguages, close: async () => { await first.close(); await second.close(); } };
}

async function connected(page: Page) {
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByText("You’re connected", { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.testPeers.at(-1)?.connectionState)).toBe("connected");
}

async function share(page: Page, source = "Entire screen") {
  await page.getByRole("button", { name: "Share screen", exact: true }).click();
  await expect(page.locator(".share-picker")).toBeVisible();
  await page.getByRole("button", { name: source, exact: true }).click();
}

async function end(page: Page, partner: Page) {
  await page.getByRole("button", { name: "Hang up", exact: true }).click();
  for (const current of [page, partner]) {
    await expect(current.getByRole("heading", { name: /^How was your time with .+\?$/ })).toBeVisible();
    await expect.poll(() => current.evaluate(() => window.testPeers.every(pc => pc.connectionState === "closed" && pc.getSenders().every(sender => !sender.track || sender.track.readyState === "ended")))).toBe(true);
    await expect.poll(async () => (await (await current.request.get("/api/queue")).json()).status).toBe("idle");
    await current.getByRole("button", { name: "Back to dashboard" }).click();
    await expect(current.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
  }
}

test("ended direct calls appear immediately in both users' history and survive a reload", async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL);
  try {
    await connected(f.page);
    await connected(f.partner);
    for (const current of [f.page, f.partner]) {
      expect((await (await current.request.get("/api/sessions")).json()).sessions).toEqual([]);
      await expect.poll(() => current.evaluate(async () => {
        const stats = await window.testPeers[0].getStats();
        return [...stats.values()].some(item => item.type === "inbound-rtp" && item.bytesReceived > 0);
      })).toBe(true);
    }
    await end(f.page, f.partner);

    const sessionIds: string[] = [];
    for (const current of [f.page, f.partner]) {
      const row = current.locator(".history-row");
      await expect(row).toHaveCount(1);
      await expect(row.getByText("Didn’t connect", { exact: true })).toHaveCount(0);
      const response = await current.request.get("/api/sessions");
      expect(response.ok()).toBe(true);
      const { sessions } = await response.json();
      expect(sessions).toHaveLength(1);
      expect(sessions[0]).toMatchObject({ kind: "queue", connected: true, path: "direct" });
      expect(sessions[0].duration_seconds).toBeGreaterThan(0);
      expect(Date.parse(sessions[0].ended_at)).toBeGreaterThan(Date.parse(sessions[0].started_at));
      sessionIds.push(sessions[0].id);
      await expect(row).toContainText(sessions[0].partners[0].display_name);
      const profile = await current.request.get("/api/partners/" + encodeURIComponent(sessions[0].partners[0].display_name) + "/profile");
      expect(profile.ok()).toBe(true);
      await current.reload();
      await expect(current.locator(".history-row")).toHaveCount(1);
      await current.getByRole("link", { name: "View all", exact: true }).click();
      await expect(current.getByRole("heading", { name: "Your conversations", exact: true })).toBeVisible();
      await expect(current.locator(".history-row")).toHaveCount(1);
    }
    expect(sessionIds[0]).toBe(sessionIds[1]);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});
test("six-second preparation carries mobile controls into real direct media and hang-up ends both", async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL, { mobile: true });
  try {
    await expect(f.page.getByText("Joining room in 6…", { exact: true })).toBeVisible();
    expect(await f.page.locator(".match-room-track > span").evaluate(element => element.getAnimations()[0]?.effect?.getTiming().duration)).toBe(6000);
    await f.page.getByRole("button", { name: "Mute microphone", exact: true }).tap();
    await f.page.getByRole("button", { name: "Turn camera off", exact: true }).tap();
    await connected(f.page);
    await connected(f.partner);
    await expect(f.page.getByRole("button", { name: "Unmute microphone", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(f.page.getByRole("button", { name: "Turn camera on", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(f.partner.locator(".call-camera-placeholder")).toContainText("Camera is off");
    await expect(f.partner.locator(".call-partner-label")).toContainText("Mic off");
    await f.page.getByRole("button", { name: "Unmute microphone", exact: true }).tap();
    await f.page.getByRole("button", { name: "Turn camera on", exact: true }).tap();
    for (const current of [f.page, f.partner]) {
      await expect.poll(() => current.evaluate(async () => {
        const stats = await window.testPeers[0].getStats();
        const incoming = [...stats.values()].filter(item => item.type === "inbound-rtp");
        return { audio: incoming.some(item => item.kind === "audio" && item.bytesReceived > 0), video: incoming.some(item => item.kind === "video" && item.bytesReceived > 0), senders: window.testPeers[0].getTransceivers().map(item => ({ kind: item.sender.track?.kind, enabled: item.sender.track?.enabled, direction: item.currentDirection })) };
      })).toMatchObject({ audio: true, video: true });
      const candidates = await current.evaluate(async () => [...(await window.testPeers[0].getStats()).values()].filter(item => item.type === "local-candidate" || item.type === "remote-candidate").map(item => item.candidateType));
      expect(candidates.length).toBeGreaterThan(0);
      expect(candidates).not.toContain("relay");
    }
    await expect(f.page.getByLabel("Call duration")).not.toHaveText("00:00");
    expect(await f.page.getByRole("dialog").evaluate(element => ({ width: element.clientWidth, height: element.clientHeight, viewport: [innerWidth, innerHeight], overflow: document.documentElement.scrollWidth > innerWidth }))).toEqual({ width: 375, height: 812, viewport: [375, 812], overflow: false });
    await f.page.screenshot({ path: "test-results/call-mobile.png" });
    await f.partner.screenshot({ path: "test-results/call-desktop.png" });
    await f.page.getByRole("button", { name: "Turn camera off", exact: true }).tap();
    await expect(f.partner.locator(".call-camera-placeholder")).toContainText("Camera is off");
    await end(f.page, f.partner);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("denied camera still permits audio and shows the partner a camera-off placeholder", async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL, { deny: "camera" });
  try {
    await connected(f.page);
    await connected(f.partner);
    await expect(f.partner.locator(".call-camera-placeholder")).toContainText("Camera is off");
    expect(await f.page.evaluate(() => window.testPeers[0].getSenders().some(sender => sender.track?.kind === "audio" && sender.track.enabled))).toBe(true);
    expect(await f.page.evaluate(() => window.testPeers[0].getSenders().some(sender => sender.track?.kind === "video"))).toBe(false);
    await end(f.partner, f.page);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("denying both devices still connects and receives the partner's video", async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL, { deny: "both" });
  try {
    await connected(f.page);
    await connected(f.partner);
    await expect.poll(() => f.page.locator(".call-remote video").evaluate(video => (video as HTMLVideoElement).videoWidth)).toBeGreaterThan(0);
    await expect(f.partner.locator(".call-camera-placeholder")).toContainText("Camera is off");
    await end(f.page, f.partner);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("temporary signaling loss preserves the call and duration", async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL);
  try {
    await connected(f.page);
    await connected(f.partner);
    const id = (await (await f.page.request.get("/api/queue")).json()).match.id;
    await f.first.setOffline(true);
    await f.partner.waitForTimeout(3000);
    await f.first.setOffline(false);
    await expect(f.page.getByRole("button", { name: "Leave match", exact: true, includeHidden: true })).toBeEnabled();
    await connected(f.page);
    await connected(f.partner);
    await expect.poll(async () => (await (await f.page.request.get("/api/queue")).json()).match?.id).toBe(id);
    await expect(f.page.getByLabel("Call duration")).not.toHaveText("00:00");
    await end(f.page, f.partner);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("unrecoverable peer loss shows reconnecting then ends both after 15 seconds", async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL);
  try {
    await connected(f.page);
    await connected(f.partner);
    const lostAt = Date.now();
    await f.page.evaluate(() => window.testPeers[0].close());
    await expect(f.page.locator(".call-connection-status")).toContainText("Reconnecting…");
    for (const current of [f.page, f.partner]) {
      await expect(current.getByRole("heading", { name: /^How was your time with .+\?$/ })).toBeVisible({ timeout: 20_000 });
      await expect(current.getByText("Connection lost. Please try again.", { exact: true })).toBeVisible();
      await current.getByRole("button", { name: "Back to dashboard" }).click();
    }
    expect(Date.now() - lostAt).toBeGreaterThanOrEqual(14_500);
    expect(Date.now() - lostAt).toBeLessThan(20_000);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test.describe("camera and screen controls", () => {

  test("mobile users can flip during preparation and a call without unmuting the camera or restarting", async ({ browser, baseURL }) => {
    const f = await pair(browser, baseURL, { mobile: true, screen: "mock" });
    try {
      const flip = f.page.getByRole("button", { name: "Flip camera", exact: true });
      await expect(flip).toBeEnabled();
      const initial = await f.page.evaluate(async () => (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === "videoinput").map(device => device.deviceId));
      expect(initial).toHaveLength(2);
      await f.page.getByRole("button", { name: "Turn camera off", exact: true }).tap();
      await flip.tap();
      await connected(f.page);
      await connected(f.partner);
      const selected = () => f.page.evaluate(() => window.testPeers[0].getSenders().find(sender => sender.track?.kind === "video")!.track!.getSettings().deviceId);
      expect(await selected()).toBe(initial[1]);
      await expect(f.page.getByRole("button", { name: "Turn camera on", exact: true })).toHaveAttribute("aria-pressed", "true");
      await f.page.getByRole("button", { name: "Flip camera", exact: true }).tap();
      await expect.poll(selected).toBe(initial[0]);
      expect(await f.page.evaluate(() => window.testPeers[0].getSenders().find(sender => sender.track?.kind === "video")!.track!.enabled)).toBe(false);
      await expect(f.partner.locator(".call-camera-placeholder")).toContainText("Camera is off");
      await f.page.getByRole("button", { name: "Turn camera on", exact: true }).tap();
      await expect.poll(() => f.partner.locator(".call-remote video").evaluate(video => (video as HTMLVideoElement).videoWidth)).toBeGreaterThan(0);
      const cameraFrames = () => f.partner.evaluate(async () => {
        const camera = window.testPeers[0].getTransceivers().find(item => item.receiver.track.kind === "video")!;
        return [...(await camera.receiver.getStats()).values()].find(item => item.type === "inbound-rtp")?.framesDecoded ?? 0;
      });
      const frames = await cameraFrames();
      await f.page.getByRole("button", { name: "Flip camera", exact: true }).tap();
      await expect.poll(selected).toBe(initial[1]);
      await expect.poll(cameraFrames).toBeGreaterThan(frames + 5);
      expect(await f.page.evaluate(() => window.testPeers.length)).toBe(1);
      expect(await f.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      await f.page.screenshot({ path: "test-results/call-extra-controls-mobile.png" });
      await end(f.page, f.partner);
      expect(f.errors).toEqual([]);
    } finally { await f.close(); }
  });

  test("sharing sends camera and screen together while camera controls and either stop action keep working", async ({ browser, baseURL }) => {
    const f = await pair(browser, baseURL, { screen: "mock" });
    try {
      await connected(f.page);
      await connected(f.partner);
      const cameraId = await f.page.evaluate(() => window.testPeers[0].getSenders().find(sender => sender.track?.kind === "video")!.track!.id);
      await f.page.getByRole("button", { name: "Share screen", exact: true }).click();
      await expect(f.page.locator(".share-source-option")).toHaveCount(2);
      await expect(f.page.locator(".share-picker")).toHaveCSS("opacity", "1");
      await f.page.screenshot({ path: "test-results/share-picker-desktop.png" });
      await f.page.getByRole("button", { name: "Entire screen", exact: true }).click();
      await expect(f.partner.locator(".call-sharing-label")).toContainText("Sharing screen");
      await expect(f.partner.locator(".call-remote video")).toHaveCSS("object-fit", "contain");
      await expect(f.page.getByLabel("Shared screen")).toHaveCSS("transform", "none");
      await expect(f.page.getByRole("button", { name: "Turn camera off", exact: true })).toBeEnabled();
      expect(await f.page.evaluate(() => window.testPeers[0].getSenders().find(sender => sender.track?.kind === "video")!.track!.id)).toBe(cameraId);
      expect(await f.page.evaluate(() => window.testPeers[0].getSenders().filter(sender => sender.track?.kind === "video" && sender.track.enabled).length)).toBe(2);
      await expect.poll(() => f.partner.evaluate(async () => [...(await window.testPeers[0].getStats()).values()].filter(item => item.type === "inbound-rtp" && item.kind === "video" && item.framesDecoded > 5).length)).toBe(2);
      await expect(f.partner.locator(".call-partner-camera video")).toBeVisible();
      const layout = await f.partner.evaluate(() => {
        const screen = document.querySelector(".call-remote")!.getBoundingClientRect();
        return [...document.querySelectorAll(".call-local")].every(camera => camera.getBoundingClientRect().left >= screen.right);
      });
      expect(layout).toBe(true);
      expect(await f.partner.locator(".call-partner-camera video").evaluate(video => (video as HTMLVideoElement).muted)).toBe(true);
      expect(await f.partner.getByLabel("Partner audio").evaluate(audio => ({ muted: (audio as HTMLAudioElement).muted, playing: !(audio as HTMLAudioElement).paused, tracks: ((audio as HTMLAudioElement).srcObject as MediaStream).getAudioTracks().length }))).toEqual({ muted: false, playing: true, tracks: 1 });
      expect(await f.page.evaluate(() => window.testShareActivated)).toBe(true);
      expect(await f.page.evaluate(() => window.testPeers[0].getSenders().find(sender => sender.track?.kind === "audio")!.track!.enabled)).toBe(true);
      await expect.poll(() => f.partner.locator(".call-remote video").evaluate(video => (video as HTMLVideoElement).videoWidth / (video as HTMLVideoElement).videoHeight)).toBeCloseTo(16 / 9, 1);
      await f.partner.screenshot({ path: "test-results/call-screen-share.png" });
      await f.page.getByRole("button", { name: "Turn camera off", exact: true }).click();
      await expect(f.partner.locator(".call-partner-camera .call-local-placeholder")).toContainText("Camera is off");
      await expect(f.partner.locator(".call-sharing-label")).toBeVisible();
      await f.page.evaluate(() => { const track = window.testDisplays[0]; track.stop(); track.dispatchEvent(new Event("ended")); });
      await expect(f.page.getByRole("button", { name: "Share screen", exact: true })).toBeEnabled();
      await expect(f.partner.locator(".call-camera-placeholder")).toContainText("Camera is off");
      await f.page.getByRole("button", { name: "Turn camera on", exact: true }).click();
      await share(f.page, "Application window");
      expect(await f.page.evaluate(() => window.testShareOptions)).toMatchObject({ video: { displaySurface: "window" }, monitorTypeSurfaces: "exclude", selfBrowserSurface: "exclude", surfaceSwitching: "exclude" });
      await expect(f.page.getByRole("button", { name: "Stop sharing screen", exact: true })).toBeEnabled();
      await f.page.getByRole("button", { name: "Stop sharing screen", exact: true }).click();
      await expect.poll(() => f.page.evaluate(() => window.testPeers[0].getSenders().find(sender => sender.track?.kind === "video")!.track!.id)).toBe(cameraId);
      await expect(f.page.getByRole("button", { name: "Turn camera off", exact: true })).toBeEnabled();
      expect(await f.page.evaluate(() => window.testDisplays.every(track => track.readyState === "ended"))).toBe(true);
      await share(f.page);
      await expect(f.partner.locator(".call-sharing-label")).toBeVisible();
      await end(f.page, f.partner);
      expect(await f.page.evaluate(() => window.testDisplays.every(track => track.readyState === "ended"))).toBe(true);
      expect(f.errors).toEqual([]);
    } finally { await f.close(); }
  });

  test("the answerer can share after denying camera access, and cancelling the picker preserves the call", async ({ browser, baseURL }) => {
    const f = await pair(browser, baseURL, { denyPartner: "camera", screen: "mock" });
    try {
      await connected(f.page);
      await connected(f.partner);
      await f.partner.evaluate(() => { window.testCancelShare = true; });
      await share(f.partner);
      await expect(f.partner.getByRole("button", { name: "Share screen", exact: true })).toBeEnabled();
      expect(await f.partner.evaluate(() => window.testDisplays.length)).toBe(0);
      await f.partner.evaluate(() => { window.testCancelShare = false; });
      await share(f.partner);
      await expect(f.page.locator(".call-sharing-label")).toBeVisible();
      await expect.poll(() => f.page.locator(".call-remote video").evaluate(video => (video as HTMLVideoElement).videoWidth)).toBeGreaterThan(0);
      await f.partner.getByRole("button", { name: "Stop sharing screen", exact: true }).click();
      await expect(f.page.locator(".call-camera-placeholder")).toContainText("Camera is off");
      await end(f.page, f.partner);
      expect(f.errors).toEqual([]);
    } finally { await f.close(); }
  });
});

test("unsupported screen capture and a single camera do not show unusable controls", async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL, { screen: "unsupported", singleCamera: true });
  try {
    await connected(f.page);
    await connected(f.partner);
    await expect(f.page.getByRole("button", { name: "Share screen", exact: true })).toHaveCount(0);
    await expect(f.page.getByRole("button", { name: "Flip camera", exact: true })).toHaveCount(0);
    await end(f.page, f.partner);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("native browser screen capture reaches the partner and stopping restores the camera", async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL);
  try {
    await connected(f.page);
    await connected(f.partner);
    const camera = await f.page.evaluate(() => window.testPeers[0].getSenders().find(sender => sender.track?.kind === "video")!.track!.id);
    await share(f.page);
    await expect(f.page.getByRole("button", { name: "Stop sharing screen", exact: true })).toBeEnabled();
    await expect(f.partner.locator(".call-sharing-label")).toBeVisible();
    expect(await f.page.evaluate(() => window.testPeers[0].getTransceivers().filter(item => item.receiver.track.kind === "video")[1].sender.track!.getSettings().displaySurface)).toBe("monitor");
    expect(await f.page.evaluate(() => window.testPeers[0].getSenders().find(sender => sender.track?.kind === "video")!.track!.id)).toBe(camera);
    await expect.poll(() => f.partner.locator(".call-remote video").evaluate(video => (video as HTMLVideoElement).videoWidth)).toBeGreaterThan(0);
    await f.page.getByRole("button", { name: "Stop sharing screen", exact: true }).click();
    await expect.poll(() => f.page.evaluate(() => window.testPeers[0].getSenders().find(sender => sender.track?.kind === "video")!.track!.id)).toBe(camera);
    await expect(f.page.getByRole("button", { name: "Turn camera off", exact: true })).toBeEnabled();
    await end(f.page, f.partner);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("mobile has no sharing control but receives a desktop screen and both camera previews", async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL, { mobile: true, screen: "mock" });
  try {
    await connected(f.page);
    await connected(f.partner);
    expect(await f.page.evaluate(() => typeof navigator.mediaDevices.getDisplayMedia)).toBe("function");
    await expect(f.page.getByRole("button", { name: "Share screen", exact: true })).toHaveCount(0);
    await expect(f.page.getByRole("button", { name: "Audio settings", exact: true })).toHaveCount(0);
    await share(f.partner);
    await expect(f.page.locator(".call-sharing-label")).toBeVisible();
    await expect(f.page.getByLabel("Your video")).toBeVisible();
    await expect(f.page.locator(".call-partner-camera video")).toBeVisible();
    await expect.poll(() => f.page.evaluate(async () => [...(await window.testPeers[0].getStats()).values()].filter(item => item.type === "inbound-rtp" && item.kind === "video" && item.framesDecoded > 5).length)).toBe(2);
    await expect.poll(() => f.page.locator(".call-partner-camera video").evaluate(video => (video as HTMLVideoElement).videoWidth)).toBeGreaterThan(0);
    expect(await f.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await f.page.screenshot({ path: "test-results/screen-share-receiver-mobile.png" });
    await end(f.page, f.partner);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("the sharing menu dismisses cleanly and rejects tabs or a source outside the selected option", async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL, { screen: "mock" });
  try {
    await connected(f.page);
    await connected(f.partner);
    await f.page.getByRole("button", { name: "Share screen", exact: true }).click();
    await expect(f.page.locator(".share-source-option")).toHaveCount(2);
    await f.page.keyboard.press("Escape");
    await expect(f.page.locator(".share-picker")).toHaveCount(0);
    await expect(f.page.getByRole("button", { name: "Hang up", exact: true })).toBeVisible();
    await f.page.evaluate(() => { window.testSelectedSurface = "browser"; });
    await share(f.page);
    await expect(f.page.getByText("Choose an entire screen to share. Browser tabs aren’t supported.")).toBeVisible();
    expect(await f.page.evaluate(() => window.testDisplays.every(track => track.readyState === "ended"))).toBe(true);
    await expect(f.partner.locator(".call-sharing-label")).toHaveCount(0);
    await f.page.evaluate(() => { window.testSelectedSurface = "monitor"; });
    await share(f.page, "Application window");
    await expect(f.page.getByText("Choose an application window to share. Browser tabs aren’t supported.")).toBeVisible();
    expect(await f.page.evaluate(() => window.testDisplays.every(track => track.readyState === "ended"))).toBe(true);
    await expect(f.page.getByRole("button", { name: "Turn camera off", exact: true })).toBeEnabled();
    await end(f.page, f.partner);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("desktop audio settings switch real microphone and speaker devices without restarting or unmuting", async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL, { screen: "mock" });
  try {
    await connected(f.page);
    await connected(f.partner);
    const audio = f.page.getByLabel("Partner audio");
    await expect.poll(() => audio.evaluate(element => !(element as HTMLAudioElement).paused)).toBe(true);
    const choices = await f.page.evaluate(async () => {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const track = window.testPeers[0].getSenders().find(sender => sender.track?.kind === "audio")!.track!;
      return {
        microphone: devices.find(device => device.kind === "audioinput" && device.deviceId !== track.getSettings().deviceId && !["default", "communications"].includes(device.deviceId))!.toJSON(),
        speaker: devices.find(device => device.kind === "audiooutput" && !["default", "communications"].includes(device.deviceId))!.toJSON(),
        initialTrackId: track.id,
      };
    });
    await f.page.getByRole("button", { name: "Mute microphone", exact: true }).click();
    await f.page.getByRole("button", { name: "Audio settings", exact: true }).click();
    const settings = f.page.getByRole("dialog", { name: "Your sound, your way." });
    await expect(settings).toBeVisible();
    await settings.getByRole("radiogroup", { name: "Microphone", exact: true }).getByText(choices.microphone.label, { exact: true }).click();
    await expect(settings.getByRole("radio", { name: choices.microphone.label, exact: true })).toBeChecked();
    const switched = await f.page.evaluate(() => {
      const track = window.testPeers[0].getSenders().find(sender => sender.track?.kind === "audio")!.track!;
      return { id: track.id, deviceId: track.getSettings().deviceId, enabled: track.enabled };
    });
    expect(switched).toMatchObject({ deviceId: choices.microphone.deviceId, enabled: false });
    expect(switched.id).not.toBe(choices.initialTrackId);
    await settings.getByRole("radiogroup", { name: "Speaker", exact: true }).getByText(choices.speaker.label, { exact: true }).click();
    await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).sinkId)).toBe(choices.speaker.deviceId);
    await expect(settings.getByRole("radio", { name: choices.speaker.label, exact: true })).toBeChecked();
    await f.page.evaluate(() => { window.testRejectMicrophone = true; });
    const other = settings.getByRole("radiogroup", { name: "Microphone", exact: true }).locator("label").filter({ has: f.page.locator("input:not(:checked)") }).first();
    await other.click();
    await expect(settings.getByRole("status")).toContainText("Your previous microphone is unchanged");
    expect(await f.page.evaluate(() => window.testPeers[0].getSenders().find(sender => sender.track?.kind === "audio")!.track!.id)).toBe(switched.id);
    await f.page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
    await f.page.getByRole("button", { name: "Unmute microphone", exact: true }).click();
    await expect.poll(() => f.partner.evaluate(async () => [...(await window.testPeers[0].getStats()).values()].some(item => item.type === "inbound-rtp" && item.kind === "audio" && item.bytesReceived > 0))).toBe(true);
    await share(f.partner);
    await expect(f.page.locator(".call-sharing-label")).toBeVisible();
    expect(await audio.evaluate(element => ({ sinkId: (element as HTMLAudioElement).sinkId, playing: !(element as HTMLAudioElement).paused, muted: (element as HTMLAudioElement).muted }))).toEqual({ sinkId: choices.speaker.deviceId, playing: true, muted: false });
    expect(await f.page.evaluate(() => window.testPeers.length)).toBe(1);
    await f.page.getByRole("button", { name: "Audio settings", exact: true }).click();
    await expect(settings).toHaveCSS("opacity", "1");
    await f.page.screenshot({ path: "test-results/call-audio-settings.png" });
    await settings.getByRole("radiogroup", { name: "Speaker", exact: true }).getByText("System default", { exact: true }).click();
    await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).sinkId)).toBe("");
    await f.page.getByRole("button", { name: "Close audio settings", exact: true }).click();
    await end(f.page, f.partner);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("unsupported speaker selection keeps the system output and microphone controls available", async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL, { unsupportedSpeakers: true });
  try {
    await connected(f.page);
    await connected(f.partner);
    await f.page.getByRole("button", { name: "Audio settings", exact: true }).click();
    const settings = f.page.getByRole("dialog", { name: "Your sound, your way." });
    await expect(settings.getByText("This browser uses your system speaker.", { exact: false })).toBeVisible();
    await expect(settings.getByRole("radiogroup", { name: "Speaker", exact: true }).getByRole("radio")).toBeDisabled();
    await expect(settings.getByRole("radiogroup", { name: "Microphone", exact: true }).getByRole("radio").first()).toBeEnabled();
    await f.page.getByRole("button", { name: "Close audio settings", exact: true }).click();
    await end(f.page, f.partner);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

test("a portrait phone camera keeps its full frame on desktop at different window sizes", async ({ browser, baseURL }) => {
  const f = await pair(browser, baseURL, { mobile: true, portrait: true });
  try {
    await connected(f.page);
    await connected(f.partner);
    await expect(f.page.getByRole("button", { name: "Audio settings", exact: true })).toHaveCount(0);
    const video = f.partner.locator(".call-remote video");
    await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).videoWidth / (element as HTMLVideoElement).videoHeight)).toBeCloseTo(360 / 640, 2);
    for (const page of [f.page, f.partner]) {
      await expect(page.getByLabel("Your video")).toHaveCSS("object-fit", "contain");
      await expect(page.locator(".call-remote video")).toHaveCSS("object-fit", "contain");
    }
    await f.partner.screenshot({ path: "test-results/call-portrait-desktop.png" });
    await f.partner.setViewportSize({ width: 780, height: 700 });
    await expect(video).toHaveCSS("object-fit", "contain");
    await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).videoWidth / (element as HTMLVideoElement).videoHeight)).toBeCloseTo(360 / 640, 2);
    expect(await f.partner.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await end(f.page, f.partner);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});

for (const mobile of [false, true]) {
  test(`ended calls can queue again with the same languages on ${mobile ? "mobile" : "desktop"}`, async ({ browser, baseURL }) => {
    const f = await pair(browser, baseURL, { mobile, targets: ["fr", "es"] });
    try {
      await connected(f.page);
      await connected(f.partner);
      const previousMatchId = (await (await f.page.request.get("/api/queue")).json()).match.id;
      await f.page.getByRole("button", { name: "Hang up", exact: true }).click();
      for (const current of [f.page, f.partner]) {
        await expect(current.getByRole("heading", { name: /^How was your time with .+\?$/ })).toBeVisible();
        await expect(current.locator(".call-ended-actions button")).toHaveCount(2);
        await expect(current.getByRole("button", { name: "Queue again", exact: true })).toBeEnabled();
        expect((await (await current.request.get("/api/queue")).json()).status).toBe("idle");
      }
      expect(await f.page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      await f.page.screenshot({ path: `test-results/call-ended-${mobile ? "mobile" : "desktop"}.png` });
      await f.partner.getByRole("button", { name: "Back to dashboard", exact: true }).click();
      await expect(f.partner.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
      if (mobile) {
        await f.partner.getByRole("button", { name: "Join queue", exact: true }).click();
        await expect.poll(async () => (await (await f.partner.request.get("/api/queue")).json()).status).toBe("waiting");
      }
      await f.page.route("**/api/queue", route => route.request().method() === "POST"
        ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Please try joining again." }) })
        : route.continue());
      await f.page.getByRole("button", { name: "Queue again", exact: true }).click();
      await expect(f.page.locator(".call-ended").getByRole("alert")).toHaveText("Please try joining again.");
      await expect(f.page.getByRole("button", { name: "Queue again", exact: true })).toBeEnabled();
      await f.page.unroute("**/api/queue");
      const request = f.page.waitForRequest(request => request.url().endsWith("/api/queue") && request.method() === "POST");
      await f.page.getByRole("button", { name: "Queue again", exact: true }).click();
      expect((await request).postDataJSON().target_languages).toEqual(f.queuedLanguages);
      await expect(f.page.getByRole("heading", { name: /^How was your time with .+\?$/ })).toHaveCount(0);
      if (!mobile) {
        await expect.poll(async () => (await (await f.page.request.get("/api/queue")).json()).status).toBe("waiting");
        expect((await (await f.page.request.get("/api/queue")).json()).entry.target_languages).toEqual(f.queuedLanguages);
        await f.partner.getByRole("button", { name: "Join queue", exact: true }).click();
      }
      await connected(f.page);
      await connected(f.partner);
      expect((await (await f.page.request.get("/api/queue")).json()).match.id).not.toBe(previousMatchId);
      await end(f.page, f.partner);
      expect(f.errors).toEqual([]);
    } finally { await f.close(); }
  });
}
