import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { password, uniqueAccount } from "./support";

test.describe.configure({ mode: "serial" });
test.use({
  permissions: ["camera", "microphone"],
  ignoreHTTPSErrors: true,
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

declare global { interface Window { testPeers: RTCPeerConnection[] } }

async function observePeers(context: BrowserContext, deny: "camera" | "both" | null = null) {
  await context.addInitScript(({ deny }) => {
    window.testPeers = [];
    const Original = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Original {
      constructor(config?: RTCConfiguration) { super(config); window.testPeers.push(this); }
    };
    if (deny) {
      const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = constraints => {
        if (deny === "both" || constraints?.video) return Promise.reject(new DOMException("Denied by user", "NotAllowedError"));
        return capture(constraints);
      };
    }
  }, { deny });
}

async function learner(page: Page, native: string, target: string) {
  const account = uniqueAccount();
  const signup = await page.request.post("/api/session/signup", { data: { ...account, password } });
  expect(signup.ok(), `${signup.status()} ${await signup.text()}`).toBe(true);
  expect((await page.request.put("/api/profile", { data: {
    native_language: native, proficient: [{ language: native, claimed_cefr: "C2" }], targets: [target], introduction: "Peer call test",
  } })).ok()).toBe(true);
  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
}

async function pair(browser: Browser, baseURL: string | undefined, options: { mobile?: boolean; deny?: "camera" | "both" } = {}) {
  const settings = { baseURL, ignoreHTTPSErrors: true, permissions: ["camera", "microphone"] };
  const first = await browser.newContext({ ...settings, ...(options.mobile ? { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } : {}) });
  const second = await browser.newContext(settings);
  await observePeers(first, options.deny);
  await observePeers(second);
  const page = await first.newPage();
  const partner = await second.newPage();
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  partner.on("pageerror", error => errors.push(error.message));
  await learner(page, "en", "fr");
  await learner(partner, "fr", "en");
  await page.getByRole("button", { name: "Join queue", exact: true }).click();
  await partner.getByRole("button", { name: "Join queue", exact: true }).click();
  return { page, partner, first, second, errors, close: async () => { await first.close(); await second.close(); } };
}

async function connected(page: Page) {
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByText("You’re connected", { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.testPeers[0]?.connectionState)).toBe("connected");
}

async function end(page: Page, partner: Page) {
  await page.getByRole("button", { name: "Hang up", exact: true }).click();
  for (const current of [page, partner]) {
    await expect(current.getByRole("heading", { name: "Call ended", exact: true })).toBeVisible();
    await expect.poll(() => current.evaluate(() => window.testPeers.every(pc => pc.connectionState === "closed" && pc.getSenders().every(sender => !sender.track || sender.track.readyState === "ended")))).toBe(true);
    await expect.poll(async () => (await (await current.request.get("/api/queue")).json()).status).toBe("idle");
    await current.getByRole("button", { name: "Back to dashboard" }).click();
    await expect(current.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
  }
}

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
      await expect(current.getByRole("heading", { name: "Call ended", exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(current.getByText("Connection lost. Please try again.", { exact: true })).toBeVisible();
      await current.getByRole("button", { name: "Back to dashboard" }).click();
    }
    expect(Date.now() - lostAt).toBeGreaterThanOrEqual(14_500);
    expect(Date.now() - lostAt).toBeLessThan(20_000);
    expect(f.errors).toEqual([]);
  } finally { await f.close(); }
});
