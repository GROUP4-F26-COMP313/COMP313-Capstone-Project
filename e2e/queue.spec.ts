import { expect, test, type Page } from "@playwright/test";
import { acceptGuidelinesIfNeeded, password, uniqueAccount } from "./support";

test.describe.configure({ mode: "serial" });

type Profile = {
  native_language: string;
  proficient: Array<{ language: string; claimed_cefr: string }>;
  targets: string[];
};

async function openDashboard(page: Page, profile: Partial<Profile> = {}) {
  const account = uniqueAccount();
  const signup = await page.request.post("/api/session/signup", { data: { ...account, password } });
  expect(signup.ok()).toBe(true);
  const saved = await page.request.put("/api/profile", {
    data: {
      native_language: "en", proficient: [{ language: profile.native_language ?? "en", claimed_cefr: "C2" }], targets: ["fr"], introduction: "Queue browser test", ...profile,
    },
  });
  expect(saved.ok()).toBe(true);
  await page.goto("/dashboard");
  await acceptGuidelinesIfNeeded(page);
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
  return account;
}

async function queueStatus(page: Page) {
  const response = await page.request.get("/api/queue");
  expect(response.ok()).toBe(true);
  return response.json();
}

test("join uses checked saved targets, shows elapsed time, and leave clears the queue without moving the page", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openDashboard(page);
  await page.evaluate(() => document.fonts.ready);
  const hero = page.locator(".practice-card");
  const history = page.locator("#history");
  const before = { hero: await hero.boundingBox(), history: await history.boundingBox() };
  const target = page.getByRole("button", { name: "I want to practice", exact: true });
  await target.click();
  await expect(page.getByRole("checkbox", { name: "French", exact: true })).toBeChecked();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Join queue", exact: true }).click();
  await expect(page.getByText("Waiting for a compatible partner", { exact: true })).toBeVisible();
  await expect(target).toBeDisabled();
  await expect(page.getByLabel("Time in queue")).not.toHaveText("00:00");
  expect((await hero.boundingBox())!.height).toBeCloseTo(before.hero!.height, 0);
  expect((await history.boundingBox())!.y).toBeCloseTo(before.history!.y, 0);
  const waiting = await queueStatus(page);
  expect(waiting.status).toBe("waiting");
  expect(waiting.entry.target_languages).toEqual(["fr"]);
  await page.getByRole("button", { name: "Leave queue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
  await expect(target).toBeEnabled();
  expect(await queueStatus(page)).toEqual({ status: "idle", entry: null });
  expect((await hero.boundingBox())!.height).toBeCloseTo(before.hero!.height, 0);
  expect((await history.boundingBox())!.y).toBeCloseTo(before.history!.y, 0);
});

test("at least one language must be checked and unchecked saved targets are not submitted", async ({ page }) => {
  await openDashboard(page, { targets: ["fr", "es"] });
  await page.getByRole("button", { name: "I want to practice", exact: true }).click();
  const french = page.getByRole("checkbox", { name: "French", exact: true });
  const spanish = page.getByRole("checkbox", { name: "Spanish", exact: true });
  await expect(french).toBeChecked();
  await expect(spanish).toBeChecked();
  await french.uncheck();
  await spanish.uncheck();
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeDisabled();
  expect(await queueStatus(page)).toEqual({ status: "idle", entry: null });
  await spanish.check();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Join queue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Leave queue", exact: true })).toBeEnabled();
  expect((await queueStatus(page)).entry.target_languages).toEqual(["es"]);
  await page.getByRole("button", { name: "Leave queue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
});

test("refresh removes the old connection's entry and does not automatically rejoin", async ({ page }) => {
  await openDashboard(page);
  await page.getByRole("button", { name: "Join queue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Leave queue", exact: true })).toBeEnabled();
  await page.reload();
  await expect.poll(async () => (await queueStatus(page)).status).toBe("idle");
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
  await expect(page.getByText("Waiting for a compatible partner", { exact: true })).toHaveCount(0);
});

test("mobile language dropdown closes on a second tap after checkbox focus is lost", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 375, height: 900 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    await openDashboard(page, { targets: ["fr", "es"] });
    const trigger = page.getByRole("button", { name: "I want to practice", exact: true });
    await trigger.tap();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("checkbox", { name: "Spanish", exact: true }).evaluate(input => (input as HTMLInputElement).focus());
    await page.getByRole("checkbox", { name: "Spanish", exact: true }).evaluate(input => (input as HTMLInputElement).blur());
    await trigger.tap();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.tap();
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("heading", { name: "A conversation can change your day.", exact: true }).tap();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("checkbox", { name: "Spanish", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  } finally {
    await context.close();
  }
});

test("another tab sees the same entry, cannot leave it, and closing that tab preserves it", async ({ page, context }) => {
  await openDashboard(page);
  await page.getByRole("button", { name: "Join queue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Leave queue", exact: true })).toBeEnabled();
  const original = await queueStatus(page);
  const otherTab = await context.newPage();
  await otherTab.goto("/dashboard");
  await expect(otherTab.getByText("Your queue is open in another tab. Leave from that tab.")).toBeVisible();
  await expect(otherTab.getByRole("button", { name: "Leave queue", exact: true })).toBeDisabled();
  await otherTab.close();
  expect((await queueStatus(page)).entry.id).toBe(original.entry.id);
  await page.getByRole("button", { name: "Leave queue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
});

test("independent users with reciprocal native languages automatically see their partner and can leave", async ({ page, browser, baseURL }) => {
  const partnerContext = await browser.newContext({ baseURL });
  try {
    const partnerPage = await partnerContext.newPage();
    const first = await openDashboard(page);
    const second = await openDashboard(partnerPage, { native_language: "fr", targets: ["en"] });
    await page.getByRole("button", { name: "Join queue", exact: true }).click();
    await expect(page.getByText("Waiting for a compatible partner", { exact: true })).toBeVisible();
    await partnerPage.getByRole("button", { name: "Join queue", exact: true }).click();
    for (const [current, name] of [[page, second.username], [partnerPage, first.username]] as const) {
      await expect(current.getByRole("heading", { name: "Partner found", exact: true })).toBeVisible();
      await expect(current.getByText(name, { exact: true })).toBeVisible();
      await expect(current.getByRole("button", { name: "Leave match", exact: true })).toBeEnabled();
      await expect(current.getByRole("button", { name: /^(accept|decline)$/i })).toHaveCount(0);
    }
    const firstState = await queueStatus(page);
    const secondState = await queueStatus(partnerPage);
    expect(firstState.match.id).toBe(secondState.match.id);
    expect(firstState.match.target_language).toBe("fr");
    expect(secondState.match.target_language).toBe("en");
    for (const current of [page, partnerPage]) {
      await expect(current.getByText(/Joining room in [1-6]…/)).toBeVisible();
      await expect(current.getByRole("button", { name: /^(Mute|Unmute) microphone$/ })).toBeVisible();
      await expect(current.getByRole("button", { name: "Leave match", exact: true })).toBeEnabled();
      expect((await queueStatus(current)).match.id).toBe(firstState.match.id);
      await expect(current).toHaveURL(/\/dashboard$/);
    }
    await page.getByRole("button", { name: "Leave match", exact: true }).click();
    for (const current of [page, partnerPage]) {
      await expect(current.getByRole("heading", { name: /^How was your time with .+\?$/ })).toBeVisible();
      await current.getByRole("button", { name: "Back to dashboard" }).click();
      await expect(current.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
      expect(await queueStatus(current)).toEqual({ status: "idle", entry: null });
    }
  } finally {
    await partnerContext.close();
  }
});

test("multiple checked languages can match through a partner's proficient language", async ({ page, browser, baseURL }) => {
  const partnerContext = await browser.newContext({ baseURL });
  try {
    const partnerPage = await partnerContext.newPage();
    await openDashboard(page, { targets: ["fr", "es"] });
    const partner = await openDashboard(partnerPage, {
      native_language: "en", proficient: [{ language: "es", claimed_cefr: "B2" }], targets: ["en"],
    });
    await page.getByRole("button", { name: "I want to practice", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: "French", exact: true })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Spanish", exact: true })).toBeChecked();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Join queue", exact: true }).click();
    await partnerPage.getByRole("button", { name: "Join queue", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Partner found", exact: true })).toBeVisible();
    await expect(page.getByText(partner.username, { exact: true })).toBeVisible();
    const matched = await queueStatus(page);
    expect(matched.status).toBe("matched");
    expect(matched.match.target_language).toBe("es");
    await expect(page.getByRole("button", { name: "I want to practice", exact: true, includeHidden: true })).toBeDisabled();
    await partnerPage.getByRole("button", { name: "Leave match", exact: true }).click();
    await expect(page.getByRole("heading", { name: /^How was your time with .+\?$/ })).toBeVisible();
    await page.getByRole("button", { name: "Back to dashboard" }).click();
    await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
  } finally {
    await partnerContext.close();
  }
});
