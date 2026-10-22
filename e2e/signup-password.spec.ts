import { test } from "@playwright/test";
import { expectRejected, guardPost, submitSignUp, uniqueAccount } from "./support";

const weakPasswords = [
  {
    title: "a password shorter than 12 characters is rejected in the browser",
    password: "Aa1!aaaa",
    message: "Password must be at least 12 characters.",
  },
  {
    title: "a password without a digit is rejected in the browser",
    password: "Superr-Secret!",
    message: "Password must include a digit.",
  },
  {
    title: "a password without a special character is rejected in the browser",
    password: "Sup3rSecretAA",
    message: "Password must include a character that is not a letter or digit.",
  },
] as const;

for (const variant of weakPasswords) {
  test(variant.title, async ({ page }) => {
    const account = uniqueAccount();
    const assertNoSignup = await guardPost(page, "/api/session/signup");
    await submitSignUp(page, account.email, account.username, variant.password);
    await expectRejected(page, /\/signup$/, variant.message);
    assertNoSignup();
  });
}
