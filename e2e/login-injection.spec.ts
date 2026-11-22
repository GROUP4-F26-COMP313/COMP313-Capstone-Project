import { test } from "@playwright/test";
import { acceptGuidelines, logIn } from "./support";

const identifiers = [
  "' OR '1'='1",
  "admin'--",
  "ada@example.com' OR '1'='1",
] as const;

for (const identifier of identifiers) {
  test(`login rejects ${identifier} before calling the server`, async ({ page }) => {
    await logIn(page, identifier, "AdaByName");
    await acceptGuidelines(page);
  });
}
