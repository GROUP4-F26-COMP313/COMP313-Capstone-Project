import { expect, type Page } from "@playwright/test";

// A rejection test attempts the successful action and fails when the product
// blocks it. That red result is the failure on purpose. A passing test is only
// one whose success state is visible, including the duplicate-account alert.

export const password = "Sup3r-Secret!";

export function uniqueAccount(): { email: string; username: string } {
  const token = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return {
    email: `e${token}@example.com`,
    username: `U${token}`.slice(0, 32),
  };
}

export function mainAlert(page: Page) {
  return page.locator("main").getByRole("alert").filter({ hasText: /\S/ });
}

export async function submitSignUp(
  page: Page,
  email: string,
  username: string,
  passwordValue: string = password,
) {
  await page.goto("/signup");
  await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
  const submit = page.getByRole("button", { name: "Sign up" });
  await expect(submit).toBeEnabled();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(passwordValue);
  await submit.click();
}

export async function submitLogin(page: Page, identifier: string, passwordValue: string = password) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  const submit = page.getByRole("button", { name: "Log in" });
  await expect(submit).toBeEnabled();
  await page.getByLabel("Email or username").fill(identifier);
  await page.getByLabel("Password").fill(passwordValue);
  await submit.click();
}

export async function logIn(page: Page, identifier: string, username: string) {
  await submitLogin(page, identifier);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("button", { name: "Account menu", exact: true })).toBeVisible();
  await expect(page.getByText(username, { exact: true })).toBeVisible();
}

export async function expectProfile(page: Page, username: string) {
  const profile = page.getByRole("heading", { name: "Your profile" });
  const formMessage = mainAlert(page).first();
  await expect(profile.or(formMessage)).toBeVisible();
  if (await formMessage.isVisible()) {
    const message = (await formMessage.innerText()).trim();
    throw new Error(`profile did not open: ${message}`);
  }
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByText(username, { exact: true })).toBeVisible();
}
