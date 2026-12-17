import { expect, type Page } from "@playwright/test";
import { acceptGuidelinesIfNeeded, password, uniqueAccount } from "../support";

export async function signUpWithProfile(page: Page, profile: Record<string, unknown>) {
  const account = uniqueAccount();
  const signup = await page.request.post("/api/session/signup", { data: { ...account, password } });
  expect(signup.ok(), `${signup.status()} ${await signup.text()}`).toBe(true);
  const saved = await page.request.put("/api/profile", { data: profile });
  expect(saved.ok(), `${saved.status()} ${await saved.text()}`).toBe(true);
  await acceptGuidelinesIfNeeded(page);
  return account;
}

export async function openPracticeDashboard(page: Page, profile: Record<string, unknown>) {
  const account = await signUpWithProfile(page, profile);
  await page.goto("/dashboard");
  await acceptGuidelinesIfNeeded(page);
  await expect(page.getByRole("button", { name: "Join queue", exact: true })).toBeEnabled();
  return account;
}
