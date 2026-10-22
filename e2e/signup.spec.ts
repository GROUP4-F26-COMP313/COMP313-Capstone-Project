import { test } from "@playwright/test";
import { expectProfile, expectRejected, submitSignUp, uniqueAccount } from "./support";

test("existing email and username stay on sign-up and show a duplicate alert", async ({ page }) => {
  await submitSignUp(page, "ada.signup@example.com", "AdaSignup");
  await expectRejected(
    page,
    /\/signup$/,
    /^(?:An account with this email already exists\.|This username is already taken\.)$/,
  );
});

test("an existing email and an existing username are reported on separate attempts", async ({
  page,
}) => {
  const takenEmail = uniqueAccount();
  await submitSignUp(page, "ada.email@example.com", takenEmail.username);
  await expectRejected(page, /\/signup$/, "An account with this email already exists.");

  const takenUsername = uniqueAccount();
  await submitSignUp(page, takenUsername.email, "AdaByName");
  await expectRejected(page, /\/signup$/, "This username is already taken.");
});

test("a new email and username open the profile", async ({ page }) => {
  const account = uniqueAccount();
  await submitSignUp(page, account.email, account.username);
  await expectProfile(page, account.username);
});
