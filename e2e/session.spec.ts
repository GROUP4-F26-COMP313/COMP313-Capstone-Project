import { expect, test } from "@playwright/test";

test("a logged-out visit to /profile returns to sign-in", async ({ page }) => {
  await page.goto("/profile");
  // await expect(page).toHaveURL(/127\.0\.0\.1:3000\/?$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
