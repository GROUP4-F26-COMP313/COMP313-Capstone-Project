import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { uniqueAccount, password } from "./support";
import { createPostgresRepository } from "../apps/server/src/repositories/postgres";
import { createPostgresCallSessionRepository } from "../apps/server/src/repositories/callSession.repository";
import { createPostgresReportRepository } from "../apps/server/src/repositories/report.repository";
import { createCallSessionService } from "../apps/server/src/services/callSession.service";
import { createReportService } from "../apps/server/src/services/report.service";

test("signing out clears cached conduct history before another account loads it", async ({ browser, baseURL }) => {
  test.skip(!process.env.DATABASE_URL, "Requires a local API and development database.");
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(new URL(process.env.DATABASE_URL!).hostname);
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(new URL(baseURL!).hostname);
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext({ baseURL, ignoreHTTPSErrors: true })));
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  let release: () => void = () => {};
  try {
    const accounts = createPostgresRepository(pool);
    const users = [];
    for (const context of contexts) {
      const identity = uniqueAccount();
      const signup = await context.request.post("/api/session/signup", { data: { ...identity, password } });
      expect(signup.status(), await signup.text()).toBe(200);
      const { user } = await signup.json();
      users.push({ ...user, ...identity });
      await accounts.saveProfile(user.id, { native_language: "en", introduction: "", proficient: [{ language: "en", claimed_cefr: "C2" }], targets: ["fr"] });
      await accounts.acceptGuidelines(user.id, 1);
    }
    const calls = createCallSessionService(createPostgresCallSessionRepository(pool), accounts);
    const call = await calls.start({ kind: "queue", participants: [{ userId: users[0].id }, { userId: users[2].id }] }, new Date(Date.now() - 60000));
    await calls.end(call.id);
    await createReportService(createPostgresReportRepository(pool), accounts, { calls }).file(users[2].id, call.id, { subject_id: users[0].id });
    const page = await contexts[0].newPage();
    await page.goto("/profile/misconducts");
    await expect(page.getByRole("list", { name: "Your misconduct reports" }).getByRole("listitem")).toHaveCount(1);
    await page.getByRole("link", { name: "Back to profile", exact: true }).click();
    const signedOutReady = page.waitForResponse(response => response.url().endsWith("/api/profile") && response.status() === 401);
    await page.getByRole("button", { name: "Log out", exact: true }).click();
    await expect(page).toHaveURL(baseURL + "/");
    await signedOutReady;
    // Logout replaces the document; wait for the new sign-in page to hydrate.
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Email or username", { exact: true }).fill(users[1].username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.getByRole("button", { name: "Account menu", exact: true }).click();
    let requested: () => void = () => {};
    const requestStarted = new Promise<void>(resolve => { requested = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/profile/misconducts", async route => {
      requested();
      await gate;
      await route.continue().catch(() => {});
    });
    await page.getByRole("menuitem", { name: "Conduct history", exact: true }).click();
    await requestStarted;
    await expect(page.getByRole("list", { name: "Your misconduct reports" })).toHaveCount(0);
    release();
    await expect(page.getByText("No reports about your account.", { exact: true })).toBeVisible();
  } finally {
    release();
    await Promise.all(contexts.map(context => context.close()));
    await pool.end();
  }
});

test("leaving history during pagination allows older reports to load after returning", async ({ page, baseURL }) => {
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(new URL(baseURL!).hostname);
  const identity = uniqueAccount();
  expect((await page.request.post("/api/session/signup", { data: { ...identity, password } })).status()).toBe(200);
  expect((await page.request.put("/api/profile", { data: { native_language: "en", proficient: [{ language: "en", claimed_cefr: "C2" }], targets: ["fr"] } })).ok()).toBe(true);
  expect((await page.request.post("/api/guidelines/accept", { data: { version: 1 } })).status()).toBe(204);
  let release: () => void = () => {};
  let paginationStarted: () => void = () => {};
  const started = new Promise<void>(resolve => { paginationStarted = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  let firstPagination = true;
  await page.route("**/api/profile/misconducts*", async route => {
    const older = new URL(route.request().url()).searchParams.has("cursor");
    if (older && firstPagination) {
      firstPagination = false;
      paginationStarted();
      await gate;
    }
    await route.fulfill({ json: {
      misconducts: [{ id: older ? "older-report" : "latest-report", reported_at: "2026-11-29T12:00:00.000Z", status: "dismissed", action: null }],
      next_cursor: older ? null : "next-page",
    } }).catch(() => {});
  });
  try {
    await page.goto("/profile/misconducts");
    await page.getByRole("button", { name: "Load older reports", exact: true }).click();
    await started;
    await page.getByRole("link", { name: "holathere.", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    release();
    await page.getByRole("button", { name: "Account menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Conduct history", exact: true }).click();
    const loadOlder = page.getByRole("button", { name: "Load older reports", exact: true });
    await expect(loadOlder).toBeEnabled();
    await loadOlder.click();
    await expect(page.getByRole("list", { name: "Your misconduct reports" }).getByRole("listitem")).toHaveCount(2);
    await expect(loadOlder).toHaveCount(0);
  } finally {
    release();
  }
});
