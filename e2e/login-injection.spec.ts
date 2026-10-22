import { test } from "@playwright/test";
import { expectRejected, guardPost, submitLogin } from "./support";

const identifiers = [
  "' OR '1'='1",
  "admin'--",
  "ada@example.com' OR '1'='1",
] as const;

for (const identifier of identifiers) {
  test(`login rejects ${identifier} before calling the server`, async ({ page }) => {
    const assertNoLogin = await guardPost(page, "/api/session/login");
    await submitLogin(page, identifier);
    await expectRejected(page, /127\.0\.0\.1:3000\/?$/, "Enter a valid email or username.");
    assertNoLogin();
  });
}
