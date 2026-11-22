import { test } from "@playwright/test";
import { acceptGuidelines, logIn } from "./support";

test("login by email opens the dashboard", async ({ page }) => {
  await logIn(page, "ada.email@example.com", "AdaByEmail");
  await acceptGuidelines(page);
});

test("login by username opens the dashboard", async ({ page }) => {
  await logIn(page, "adabyname", "AdaByName");
  await acceptGuidelines(page);
});
