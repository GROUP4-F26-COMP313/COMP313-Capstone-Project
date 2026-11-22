import { expect, test } from "@playwright/test";
import { acceptGuidelines, expectProfile, mainAlert, submitSignUp, uniqueAccount } from "./support";

test("existing email and username stay on sign-up and show a duplicate alert", async ({ page }) => {
  await submitSignUp(page, "ada.signup@example.com", "AdaSignup");
  await expect(mainAlert(page)).toHaveText(
    /^(?:An account with this email already exists\.|This username is already taken\.)$/,
  );
  await expect(page).toHaveURL(/\/signup$/);
});

test("an existing email and an existing username are reported on separate attempts", async ({
  page,
}) => {
  const failures: string[] = [];

  const takenEmail = uniqueAccount();
  await submitSignUp(page, "ada.email@example.com", takenEmail.username);
  try {
    await expectProfile(page, takenEmail.username);
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }

  const takenUsername = uniqueAccount();
  await submitSignUp(page, takenUsername.email, "AdaByName");
  try {
    await expectProfile(page, "AdaByName");
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }

  if (failures.length > 0) {
    throw new Error(failures.join("\n"));
  }
});

test("a new email and username open the profile", async ({ page }) => {
  const account = uniqueAccount();
  await submitSignUp(page, account.email, account.username);
  await expectProfile(page, account.username);
  await acceptGuidelines(page);
});
