import { expect, test, type Page } from "@playwright/test";
import { password, uniqueAccount } from "./support";

async function openDashboard(page: Page) {
  const account = uniqueAccount();
  const signup = await page.request.post("/api/session/signup", {
    data: { ...account, password },
  });
  expect(signup.ok()).toBe(true);
  const profile = await page.request.put("/api/profile", {
    data: {
      native_language: "en",
      proficient: [{ language: "fr", claimed_cefr: "A2" }],
      targets: ["fr"],
      introduction: "Queue browser test",
    },
  });
  expect(profile.ok()).toBe(true);
  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
}

async function queueStatus(page: Page) {
  const response = await page.request.get("/api/queue");
  expect(response.ok()).toBe(true);
  return response.json();
}

test("join uses the saved target, shows elapsed time, and leave clears the queue", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await openDashboard(page);
  await page.evaluate(() => document.fonts.ready);
  const hero = page.locator(".practice-card");
  const history = page.locator("#history");
  const before = { hero: await hero.boundingBox(), history: await history.boundingBox() };
  const target = page.getByRole("combobox", { name: "I want to practice" });
  await expect(target).toHaveText(/French/);
  await page.getByRole("button", { name: "Join queue", exact: true }).click();
  await expect(page.getByText("Waiting in the queue", { exact: true })).toBeVisible();
  await expect(target).toBeDisabled();
  await expect(page.getByLabel("Time in queue")).not.toHaveText("00:00");
  expect((await hero.boundingBox())!.height).toBeCloseTo(before.hero!.height, 0);
  expect((await history.boundingBox())!.y).toBeCloseTo(before.history!.y, 0);
  const waiting = await queueStatus(page);
  expect(waiting.status).toBe("waiting");
  expect(waiting.entry.target_language).toBe("fr");
  await page.getByRole("button", { name: "Leave queue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
  await expect(target).toBeEnabled();
  expect(await queueStatus(page)).toEqual({ status: "idle", entry: null });
  expect((await hero.boundingBox())!.height).toBeCloseTo(before.hero!.height, 0);
  expect((await history.boundingBox())!.y).toBeCloseTo(before.history!.y, 0);
});

test("refresh removes the old connection's entry and does not automatically rejoin", async ({ page }) => {
  await openDashboard(page);
  await page.getByRole("button", { name: "Join queue", exact: true }).click();
  await expect(page.getByRole("button", { name: "Leave queue", exact: true })).toBeEnabled();
  await page.reload();
  await expect.poll(async () => (await queueStatus(page)).status).toBe("idle");
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
  await expect(page.getByText("Waiting in the queue", { exact: true })).toHaveCount(0);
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
