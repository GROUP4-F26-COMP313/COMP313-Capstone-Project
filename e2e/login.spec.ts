import { test } from "@playwright/test";
import { logIn } from "./support";

test("login by email opens the profile", async ({ page }) => {
  await logIn(page, "ada.email@example.com", "AdaByEmail");
});

test("login by username opens the profile", async ({ page }) => {
  await logIn(page, "adabyname", "AdaByName");
});
