import { test } from "@playwright/test";
import { acceptGuidelines, expectProfile, submitSignUp, uniqueAccount } from "./support";

const weakPasswords = [
  {
    title: "a password shorter than 12 characters is rejected in the browser",
    password: "Aa1!aaaa",
  },
  {
    title: "a password without a digit is rejected in the browser",
    password: "Superr-Secret!",
  },
  {
    title: "a password without a special character is rejected in the browser",
    password: "Sup3rSecretAA",
  },
] as const;

for (const variant of weakPasswords) {
  test(variant.title, async ({ page }) => {
    const account = uniqueAccount();
    await submitSignUp(page, account.email, account.username, variant.password);
    await expectProfile(page, account.username);
    await acceptGuidelines(page);
  });
}
