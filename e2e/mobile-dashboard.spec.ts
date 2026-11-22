import { expect, test, type Page } from "@playwright/test";
import { acceptGuidelinesIfNeeded, password, uniqueAccount } from "./support";

test.use({ viewport: { width: 375, height: 900 }, isMobile: true, hasTouch: true });

async function openDashboard(page: Page) {
  const account = uniqueAccount();
  expect((await page.request.post("/api/session/signup", { data: { ...account, password } })).ok()).toBe(true);
  expect((await page.request.put("/api/profile", { data: {
    native_language: "en", proficient: [{ language: "en", claimed_cefr: "C2" }], targets: ["fr", "es"],
  } })).ok()).toBe(true);
  await page.goto("/dashboard");
  await acceptGuidelinesIfNeeded(page);
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
}

test("mobile account controls open the original profile editor and log out", async ({ page }) => {
  await openDashboard(page);
  const accountMenu = page.getByRole("button", { name: "Account menu", exact: true });
  await accountMenu.tap();
  await expect(accountMenu).toHaveAttribute("aria-expanded", "true");
  await accountMenu.tap();
  await expect(accountMenu).toHaveAttribute("aria-expanded", "false");
  await accountMenu.tap();
  const editProfile = page.getByRole("menuitem", { name: "Edit profile", exact: true });
  await editProfile.evaluate(item => { item.focus(); item.blur(); });
  await editProfile.tap();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole("heading", { name: "Your profile", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save profile", exact: true })).toBeVisible();
  await page.goto("/dashboard");
  await accountMenu.tap();
  const logout = page.getByRole("menuitem", { name: "Log out", exact: true });
  await logout.evaluate(item => { item.focus(); item.blur(); });
  await logout.tap();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  expect((await page.request.get("/api/profile")).status()).toBe(401);
});

test("mobile dashboard help, activity filter, prompts, and navigation respond to touch", async ({ page }) => {
  await openDashboard(page);
  await page.getByRole("button", { name: "Dashboard help", exact: true }).tap();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Got it", exact: true }).tap();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Dashboard help", exact: true }).tap();
  await page.getByRole("button", { name: "Close help", exact: true }).tap();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("combobox", { name: "Activity period", exact: true }).tap();
  await page.getByRole("option", { name: "This month", exact: true }).tap();
  await expect(page.getByRole("img", { name: "This month: speaking activity is not available", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Another idea", exact: true }).tap();
  await expect(page.getByRole("heading", { name: "The perfect day off", exact: true })).toBeVisible();
  for (const [name, hash] of [["Conversations", "history"], ["Language stats", "language-stats"], ["Overview", "overview"]]) {
    await page.getByRole("link", { name, exact: true }).tap();
    await expect(page).toHaveURL(new RegExp(`#${hash}$`));
  }
});

test("mobile language choices and queue buttons respond to touch", async ({ page }) => {
  await openDashboard(page);
  const languages = page.getByRole("button", { name: "I want to practice", exact: true });
  await languages.tap();
  await page.getByRole("checkbox", { name: "French", exact: true }).tap();
  await expect(page.getByRole("checkbox", { name: "French", exact: true })).not.toBeChecked();
  await languages.tap();
  await expect(languages).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Join queue", exact: true }).tap();
  await expect(page.getByRole("button", { name: "Leave queue", exact: true })).toBeEnabled();
  const waiting = await (await page.request.get("/api/queue")).json();
  expect(waiting.entry.target_languages).toEqual(["es"]);
  await page.getByRole("button", { name: "Leave queue", exact: true }).tap();
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
  expect(await (await page.request.get("/api/queue")).json()).toEqual({ status: "idle", entry: null });
});
