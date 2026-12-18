import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { Pool } from "pg";
import { password, uniqueAccount } from "./support";

declare global {
  interface Window {
    groupFixPeers: RTCPeerConnection[];
    groupFixCaptures: MediaStream[];
  }
}

type Person = { id: string; username: string; context: BrowserContext; page: Page };
const artifacts = path.resolve("test-results/group-call-fixes");
const databaseUrl = process.env.DATABASE_URL;

test.describe.configure({ mode: "serial" });
test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"] } });

function groupDialog(person: Person) {
  return person.page.getByRole("dialog", { name: /^Group call with \d+ people$/ });
}

async function fixture(browser: Browser, baseURL: string, size: number) {
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(new URL(baseURL).hostname);
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(new URL(databaseUrl!).hostname);
  const pool = new Pool({ connectionString: databaseUrl });
  const people: Person[] = [];
  try {
    for (let index = 0; index < size; index++) {
      const identity = uniqueAccount();
      const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true, permissions: ["camera", "microphone"], viewport: { width: 1366, height: 900 } });
      await context.addInitScript(() => {
        window.groupFixPeers = []; window.groupFixCaptures = [];
        const NativePeer = window.RTCPeerConnection;
        window.RTCPeerConnection = class extends NativePeer {
          constructor(config?: RTCConfiguration) { super(config); window.groupFixPeers.push(this); }
        };
        const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async constraints => {
          const stream = await capture(constraints); window.groupFixCaptures.push(stream); return stream;
        };
      });
      const signup = await context.request.post("/api/session/signup", { data: { ...identity, password } });
      expect(signup.status(), await signup.text()).toBe(200);
      const account = await signup.json();
      people.push({ context, id: account.user.id, username: identity.username, page: await context.newPage() });
      expect((await context.request.put("/api/profile", { data: { native_language: "en", proficient: [{ language: "en", claimed_cefr: "C2" }], targets: ["fr"] } })).status()).toBe(200);
      expect((await context.request.post("/api/guidelines/accept", { data: { version: 1 } })).status()).toBe(204);
    }
    // The highest ID joins last, ensuring existing peers must offer to it.
    people.sort((first, second) => first.id < second.id ? -1 : 1);
    for (const person of people.slice(1)) {
      await pool.query("INSERT INTO friendships (id, requester_id, addressee_id, status, created_at, accepted_at) VALUES ($1, $2, $3, 'accepted', NOW(), NOW())", [randomUUID(), people[0].id, person.id]);
    }
    await Promise.all(people.map(async person => {
      await person.page.goto("/friends");
      await expect(person.page.getByRole("region", { name: "Group call", exact: true })).toBeVisible();
      await person.page.waitForLoadState("networkidle");
    }));
    return people;
  } catch (error) {
    await Promise.all(people.map(person => person.context.close()));
    throw error;
  } finally { await pool.end(); }
}

async function peerMedia(people: Person[]) {
  return Promise.all(people.map(async person => ({
    user: person.username,
    peers: await person.page.evaluate(async () => Promise.all(window.groupFixPeers.filter(pc => pc.connectionState !== "closed").map(async pc => {
      const stats = [...(await pc.getStats()).values()];
      return {
        state: pc.connectionState,
        audio: stats.filter(stat => stat.type === "inbound-rtp" && stat.kind === "audio").reduce((sum, stat) => sum + (stat.bytesReceived ?? 0), 0),
        video: stats.filter(stat => stat.type === "inbound-rtp" && stat.kind === "video").reduce((sum, stat) => sum + (stat.bytesReceived ?? 0), 0),
        frames: stats.filter(stat => stat.type === "inbound-rtp" && stat.kind === "video").reduce((sum, stat) => sum + (stat.framesDecoded ?? 0), 0),
      };
    }))),
    videos: await person.page.locator(".group-tile:not(.is-local) video").evaluateAll(elements => elements.map(element => {
      const video = element as HTMLVideoElement;
      return { playing: !video.paused, ready: video.readyState, width: video.videoWidth, muted: video.muted };
    })),
  })));
}

async function expectMedia(people: Person[]) {
  await expect.poll(async () => (await peerMedia(people)).every(person =>
    person.peers.length === people.length - 1 && person.peers.every(peer => peer.state === "connected" && peer.audio > 0 && peer.video > 0 && peer.frames > 0)
    && person.videos.length === people.length - 1 && person.videos.every(video => video.playing && video.ready >= 2 && video.width > 0 && !video.muted)),
  { timeout: 30000, intervals: [250, 500, 1000] }).toBe(true);
}

async function expectUsableLayout(person: Person) {
  const controls = groupDialog(person).locator(".group-call-footer button");
  for (const button of await controls.all()) await button.click({ trial: true });
  const layout = await groupDialog(person).evaluate(element => {
    const footer = element.querySelector(".group-call-footer")!.getBoundingClientRect();
    return { footerVisible: footer.top >= 0 && footer.bottom <= innerHeight + 1,
      tilesInsideStage: [...element.querySelectorAll(".group-tile")].every(tile => tile.getBoundingClientRect().bottom <= footer.top + 1),
      noHorizontalOverflow: element.scrollWidth <= innerWidth,
    };
  });
  expect(layout).toEqual({ footerVisible: true, tilesInsideStage: true, noHorizontalOverflow: true });
}

async function expectMediaControls(owner: Person, observer: Person) {
  const tile = observer.page.locator(".group-tile").filter({ has: observer.page.getByText(owner.username, { exact: true }) });
  for (const [kind, offLabel, onLabel, badge] of [
    ["audio", "Mute microphone", "Unmute microphone", "Muted"],
    ["video", "Turn camera off", "Turn camera on", "Camera off"],
  ] as const) {
    await groupDialog(owner).getByRole("button", { name: offLabel, exact: true }).click();
    await expect(tile.getByText(badge, { exact: true })).toBeVisible();
    const tracks = await owner.page.evaluate(kind => window.groupFixPeers.filter(pc => pc.connectionState !== "closed").flatMap(pc => pc.getSenders().filter(sender => sender.track?.kind === kind).map(sender => sender.track!.enabled)), kind);
    expect(tracks.length).toBeGreaterThan(0); expect(tracks.every(enabled => !enabled)).toBe(true);
    await groupDialog(owner).getByRole("button", { name: onLabel, exact: true }).click();
    await expect(tile.getByText(badge, { exact: true })).toHaveCount(0);
  }
}

for (const size of [3, 5]) test(`group calls keep ${size} participants connected through delayed acceptance and leave with clickable controls`, async ({ browser, baseURL }) => {
  test.skip(!databaseUrl, "Requires the local API and a local development database.");
  test.setTimeout(120000);
  mkdirSync(artifacts, { recursive: true });
  const people = await fixture(browser, baseURL!, size === 5 ? 6 : 3);
  const members = people.slice(0, size);
  const [owner, second] = members;
  const late = members.at(-1)!;
  let groupId: string | undefined;
  let acceptReleased = false;
  let earlyOfferObserved = false;
  const pageErrors: string[] = [];
  for (const person of people) person.page.on("pageerror", error => pageErrors.push(error.message));
  late.page.on("websocket", socket => socket.on("framereceived", event => {
    const payload = String(event.payload);
    if (payload.includes('"group.signal"') && payload.includes('"offer"') && !acceptReleased) earlyOfferObserved = true;
  }));
  // The pages already have sockets, so observe received frames before loading
  // a fresh document for the late joiner as well.
  await late.page.reload(); await late.page.waitForLoadState("networkidle");
  try {
    await late.page.route("**/api/group-calls/invites/*/accept", async route => {
      const response = await route.fetch(); expect(response.status()).toBe(200);
      await new Promise(resolve => setTimeout(resolve, 1500));
      acceptReleased = true; await route.fulfill({ response });
    });
    const panel = owner.page.getByRole("region", { name: "Group call", exact: true });
    for (const person of members.slice(1)) await panel.getByRole("checkbox", { name: person.username, exact: true }).check();
    if (size === 5) {
      await expect(panel.getByRole("checkbox", { name: people[5].username, exact: true })).toBeDisabled();
      const refused = await owner.context.request.post("/api/group-calls", { data: { user_ids: people.slice(1).map(person => person.id) } });
      expect(refused.status()).toBe(422);
    }
    const sent = owner.page.waitForResponse(response => response.url().endsWith("/api/group-calls") && response.request().method() === "POST");
    await panel.getByRole("button", { name: "Start group call", exact: true }).click();
    groupId = (await (await sent).json()).group_id;
    await second.page.getByRole("alertdialog", { name: "Group call invite", exact: true }).getByRole("button", { name: "Accept", exact: true }).click();
    await expectMedia([owner, second]);
    for (const person of members.slice(2)) {
      await person.page.getByRole("alertdialog", { name: "Group call invite", exact: true }).getByRole("button", { name: "Accept", exact: true }).click();
    }
    await expectMedia(members);
    expect(earlyOfferObserved).toBe(true);
    for (const person of members) {
      await expect(groupDialog(person).locator(".group-tile")).toHaveCount(size);
      await expectUsableLayout(person);
    }
    writeFileSync(path.join(artifacts, `group-${size}-media.json`), JSON.stringify(await peerMedia(members), null, 2));
    await owner.page.screenshot({ path: path.join(artifacts, `group-${size}-desktop.png`) });
    await late.page.screenshot({ path: path.join(artifacts, `group-${size}-late-joiner.png`) });
    await expectMediaControls(owner, second);
    for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
      await owner.page.setViewportSize(viewport); await expectUsableLayout(owner);
      await owner.page.screenshot({ path: path.join(artifacts, `group-${size}-${viewport.width}x${viewport.height}.png`) });
    }
    await owner.page.setViewportSize({ width: 1366, height: 900 });
    const active = [...members];
    const leaving = size === 5 ? active.shift()! : active.pop()!;
    await groupDialog(leaving).getByRole("button", { name: "Leave group call", exact: true }).click();
    await expect(groupDialog(leaving)).toHaveCount(0);
    await expectMedia(active);
    await expectUsableLayout(active[0]);
    await active[0].page.screenshot({ path: path.join(artifacts, `group-${size}-after-leave-${active.length}.png`) });
    while (active.length > 1) {
      const next = active.shift()!;
      const [response] = await Promise.all([
        next.page.waitForResponse(response => response.url().endsWith(`/api/group-calls/${groupId}/leave`) && response.request().method() === "POST"),
        groupDialog(next).getByRole("button", { name: "Leave group call", exact: true }).click(),
      ]);
      const snapshot = await response.json();
      await expect(groupDialog(next)).toHaveCount(0);
      if (active.length === 1) expect(snapshot.ended_reason).toBe("too_few_participants");
      else await expectUsableLayout(active[0]);
    }
    await expect(groupDialog(active[0])).toHaveCount(0);
    expect((await active[0].context.request.get(`/api/group-calls/${groupId}`)).status()).toBe(404);
    for (const person of members) await expect.poll(() => person.page.evaluate(() => window.groupFixPeers.every(pc => pc.connectionState === "closed") && window.groupFixCaptures.every(stream => stream.getTracks().every(track => track.readyState === "ended")))).toBe(true);
    expect(pageErrors).toEqual([]);
  } finally {
    if (groupId) for (const person of members) await person.context.request.post(`/api/group-calls/${groupId}/leave`).catch(() => {});
    await Promise.all(people.map(person => person.context.close()));
  }
});
