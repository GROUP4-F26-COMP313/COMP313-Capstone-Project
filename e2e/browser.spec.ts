import { expect, test, type Page } from "@playwright/test";

const password = "Sup3r-Secret!";

async function signUp(page: Page) {
  await page.goto("/signup");
  await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
  const submit = page.getByRole("button", { name: "Sign up" });
  await expect(submit).toBeEnabled();
  await page.getByLabel("Email").fill("ada.signup@example.com");
  await page.getByLabel("Username").fill("AdaSignup");
  await page.getByLabel("Password").fill(password);
  await submit.click();
  await expectProfile(page, "AdaSignup");
}

async function logIn(page: Page, identifier: string, username: string) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  const submit = page.getByRole("button", { name: "Log in" });
  await expect(submit).toBeEnabled();
  await page.getByLabel("Email or username").fill(identifier);
  await page.getByLabel("Password").fill(password);
  await submit.click();
  await expectProfile(page, username);
}

async function expectProfile(page: Page, username: string) {
  const profile = page.getByRole("heading", { name: "Your profile" });
  const formMessage = page.locator("main").getByRole("alert").filter({ hasText: /\S/ }).first();
  await expect(profile.or(formMessage)).toBeVisible();
  if (await formMessage.isVisible()) {
    const message = (await formMessage.innerText()).trim();
    throw new Error(`profile did not open: ${message}`);
  }
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByText(username, { exact: true })).toBeVisible();
}

test("sign-up form creates an account and opens the profile", async ({ page }) => {
  await signUp(page);
});

test("login by email opens the profile", async ({ page }) => {
  await logIn(page, "ada.email@example.com", "AdaByEmail");
});

test("login by username opens the profile", async ({ page }) => {
  await logIn(page, "adabyname", "AdaByName");
});

test("a logged-out visit to /profile returns to sign-in", async ({ page }) => {
  await page.goto("/profile");
  await expect(page).toHaveURL(/127\.0\.0\.1:3000\/?$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
