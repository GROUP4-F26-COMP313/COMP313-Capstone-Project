import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { password } from "./support";

const databaseUrl = process.env.REPUTATION_TEST_DATABASE_URL;
test.skip(!databaseUrl, "Set REPUTATION_TEST_DATABASE_URL to an isolated local development database.");
test.describe.configure({ mode: "serial" });

function database() {
  const url = new URL(databaseUrl!);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("Reputation browser tests require a local database.");
  return new Pool({ connectionString: databaseUrl });
}

async function person(page: Page, native: "en" | "fr", weight = 75) {
  const username = `Rep${randomUUID().replaceAll("-", "").slice(0, 14)}`;
  const signup = await page.request.post("/api/session/signup", { data: { email: `${username}@example.test`, username, password } });
  expect(signup.status()).toBe(200);
  const account = await signup.json();
  expect(account.profile.reputation).toBe(4);
  expect(account.profile).not.toHaveProperty("weight");
  const profile = { native_language: native, proficient: [{ language: native, claimed_cefr: "C2" }], targets: [native === "en" ? "fr" : "en"], introduction: "" };
  expect((await page.request.put("/api/profile", { data: profile })).ok()).toBe(true);
  const pool = database();
  try {
    const stored = await pool.query("SELECT weight FROM profiles WHERE user_id = $1", [account.user.id]);
    expect(stored.rows[0].weight).toBe(75);
    await pool.query("UPDATE profiles SET weight = $2 WHERE user_id = $1", [account.user.id, weight]);
  } finally { await pool.end(); }
  expect((await page.request.post("/api/guidelines/accept", { data: { version: 1 } })).status()).toBe(204);
  return { id: account.user.id as string, username, profile };
}

async function dashboard(page: Page) {
  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
}

async function state(page: Page) {
  const response = await page.request.get("/api/queue");
  expect(response.ok()).toBe(true);
  return response.json();
}

test("profile, matched summary and partner dialog show reputation without raw weight", async ({ page, browser, baseURL }, info) => {
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  try {
    const partner = await context.newPage();
    await person(page, "en");
    const other = await person(partner, "fr");
    await page.goto("/profile");
    await expect(page.getByLabel("Reputation: 4.0 out of 5")).toBeVisible();
    await page.screenshot({ path: info.outputPath("profile-reputation.png") });
    await dashboard(page);
    await dashboard(partner);
    await page.getByRole("button", { name: "Join queue", exact: true }).click();
    await partner.getByRole("button", { name: "Join queue", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Partner found", exact: true })).toBeVisible();
    await expect(page.getByLabel("Reputation: 4.0 out of 5")).toBeVisible();
    await page.getByRole("button", { name: `View profile of ${other.username}` }).click();
    await expect(page.getByRole("dialog").getByLabel("Reputation: 4.0 out of 5")).toBeVisible();
    await page.screenshot({ path: info.outputPath("partner-reputation.png") });
    const matched = await state(page);
    expect(matched.match.partner.reputation).toBe(4);
    expect(JSON.stringify(matched)).not.toContain('"weight"');
    const card = await (await page.request.get(`/api/partners/${other.username}/profile`)).json();
    expect(card.reputation).toBe(4);
    expect(card).not.toHaveProperty("weight");
  } finally { await context.close(); }
});

test("the live server opens adjacent pools after a real 30-second wait without another arrival", async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  try {
    const partner = await context.newPage();
    await person(page, "en", 90);
    await person(partner, "fr", 75);
    await dashboard(page);
    await dashboard(partner);
    await page.getByRole("button", { name: "Join queue", exact: true }).click();
    const secondJoined = Date.now();
    await partner.getByRole("button", { name: "Join queue", exact: true }).click();
    expect((await state(page)).status).toBe("waiting");
    expect((await state(partner)).status).toBe("waiting");
    await expect.poll(async () => (await state(partner)).status, { timeout: 36_000, intervals: [500] }).toBe("matched");
    expect(Date.now() - secondJoined).toBeGreaterThanOrEqual(29_900);
    const first = await state(page);
    const second = await state(partner);
    expect(first.match.id).toBe(second.match.id);
    expect(second.match.partner.reputation).toBe(4.5);
  } finally { await context.close(); }
});

test("a warning while waiting redirects to TOS, acceptance unlocks queueing and cannot edit the score", async ({ page }, info) => {
  const account = await person(page, "en", 51);
  await dashboard(page);
  await page.getByRole("button", { name: "Join queue", exact: true }).click();
  const pool = database();
  try {
    await pool.query("UPDATE profiles SET weight = 50 WHERE user_id = $1", [account.id]);
    await expect(page).toHaveURL(/\/guidelines$/);
    await expect(page.getByRole("alert").filter({ hasText: "Your reputation has fallen" })).toBeVisible();
    await page.setViewportSize({ width: 375, height: 850 });
    await page.screenshot({ path: info.outputPath("warning-mobile.png"), fullPage: true });
    await page.getByRole("button", { name: "I accept", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.getByRole("button", { name: "Join queue", exact: true }).click();
    await expect(page.getByRole("button", { name: "Leave queue", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Leave queue", exact: true }).click();
    await page.request.put("/api/profile", { data: { ...account.profile, weight: 100, reputation: 5 } });
    const stored = await pool.query("SELECT weight, warning_gate_open, banned_until FROM profiles WHERE user_id = $1", [account.id]);
    expect(stored.rows[0]).toEqual({ weight: 50, warning_gate_open: false, banned_until: null });
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);
    expect((await (await page.request.get("/api/profile")).json()).reputation).toBe(2.5);
  } finally { await pool.end(); }
});
