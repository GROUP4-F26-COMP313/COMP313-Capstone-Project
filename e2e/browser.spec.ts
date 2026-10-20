import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";

const strongPassword = "Sup3r-Secret!";

function accountId() {
  return randomUUID().replace(/-/g, "").slice(0, 8);
}

async function createAccount(request: APIRequestContext) {
  const id = accountId();
  const account = {
    email: `Ada-${id}@Example.com`,
    username: `Ada${id}`,
    password: strongPassword,
  };
  const response = await request.post("/api/session/signup", { data: account });
  expect(response.status()).toBe(200);
  return account;
}

test("sign-up form creates an account and opens the profile", async ({ page }) => {
  const id = accountId();
  const email = `Ada-${id}@Example.com`;
  const username = `Ada${id}`;
  await page.goto("/signup");
  await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(strongPassword);
  const signup = page.waitForResponse(
    (response) => response.url().includes("/api/session/signup") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign up" }).click();
  expect((await signup).status()).toBe(200);
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
  await expect(page.getByText(username, { exact: true })).toBeVisible();
});

test("login by email opens the profile", async ({ page, request }) => {
  const account = await createAccount(request);
  await page.context().clearCookies();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByLabel("Email or username").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
  const login = page.waitForResponse(
    (response) => response.url().includes("/api/session/login") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Log in" }).click();
  expect((await login).status()).toBe(200);
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
  await expect(page.getByText(account.username, { exact: true })).toBeVisible();
});

test("login by username opens the profile", async ({ page, request }) => {
  const account = await createAccount(request);
  await page.context().clearCookies();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByLabel("Email or username").fill(account.username.toLowerCase());
  await page.getByLabel("Password").fill(account.password);
  const login = page.waitForResponse(
    (response) => response.url().includes("/api/session/login") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Log in" }).click();
  expect((await login).status()).toBe(200);
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
  await expect(page.getByText(account.username, { exact: true })).toBeVisible();
});

test("a logged-out visit to /profile returns to sign-in", async ({ page }) => {
  const profile = page.waitForResponse(
    (response) => response.url().includes("/api/profile") && response.request().method() === "GET",
  );
  await page.goto("/profile");
  expect((await profile).status()).toBe(401);
  await expect(page).toHaveURL(/127\.0\.0\.1:3000\/?$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("a Google-created account is sent through the username gate", async ({ page }) => {
  const id = accountId();
  const email = `ada-${id}@gmail.com`;
  const username = `Ada${id}`;
  await page.goto("/");
  const created = await page.evaluate(async (credential) => {
    const response = await fetch("/api/session/google", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential }),
    });
    const json = (await response.json()) as {
      user: {
        email: string;
        username: string | null;
        display_name: string;
        password_hash?: string;
      };
    };
    return { status: response.status, json };
  }, `e2e-google:${email}`);
  expect(created.status).toBe(200);
  expect(created.json.user.email).toBe(email);
  expect(created.json.user.username).toBeNull();
  expect(created.json.user.display_name).toBe("");
  expect(created.json.user.password_hash).toBeUndefined();

  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "Choose a username" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your profile" })).toHaveCount(0);

  await page.getByLabel("Username").fill("1bad");
  await page.getByRole("button", { name: "Save username" }).click();
  await expect(
    page.getByText(
      "Username must be 1 to 32 characters, start with a letter, and use only letters, digits, and underscores.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Choose a username" })).toBeVisible();

  await page.getByLabel("Username").fill(username);
  await page.getByRole("button", { name: "Save username" }).click();
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
  await expect(page.getByText(username, { exact: true })).toBeVisible();
});
