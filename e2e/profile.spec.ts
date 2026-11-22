import { expect, test, type Page } from "@playwright/test";
import { acceptGuidelines, expectProfile, submitSignUp, uniqueAccount } from "./support";

async function openBlankProfile(page: Page) {
  const account = uniqueAccount();
  await submitSignUp(page, account.email, account.username);
  await expectProfile(page, account.username);
  await acceptGuidelines(page);
  await expect(page.getByLabel("Native language")).toHaveValue("");
  return account;
}

async function save(page: Page) {
  await page.getByRole("button", { name: "Save profile" }).click();
}

test("saves English as native, Spanish as proficient, and French as a target", async ({ page }) => {
  await openBlankProfile(page);
  await page.getByLabel("Native language").selectOption("en");
  await page.getByRole("button", { name: "Add a language" }).click();
  await page.getByLabel("Proficient language 1").selectOption("es");
  await page.getByLabel("CEFR level 1").selectOption("B2");
  await page.getByRole("checkbox", { name: "French" }).check();
  await save(page);

  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Native language")).toHaveValue("en");
  await expect(page.getByLabel("Proficient language 1")).toHaveValue("es");
  await expect(page.getByLabel("CEFR level 1")).toHaveValue("B2");
  await expect(page.getByRole("checkbox", { name: "French" })).toBeChecked();
});

test("saves Spanish as native, French as proficient, and English as a target", async ({ page }) => {
  await openBlankProfile(page);
  await page.getByLabel("Native language").selectOption("es");
  await page.getByRole("button", { name: "Add a language" }).click();
  await page.getByLabel("Proficient language 1").selectOption("fr");
  await page.getByLabel("CEFR level 1").selectOption("C1");
  await page.getByRole("checkbox", { name: "English" }).check();
  await save(page);

  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Native language")).toHaveValue("es");
  await expect(page.getByLabel("Proficient language 1")).toHaveValue("fr");
  await expect(page.getByLabel("CEFR level 1")).toHaveValue("C1");
  await expect(page.getByRole("checkbox", { name: "English" })).toBeChecked();
});

test("saving without a native language does not store the profile", async ({ page }) => {
  await openBlankProfile(page);
  await page.getByRole("button", { name: "Add a language" }).click();
  await page.getByLabel("Proficient language 1").selectOption("es");
  await page.getByRole("checkbox", { name: "French" }).check();
  await save(page);

  await expect(page.getByText("Profile saved.")).toBeVisible({ timeout: 2_000 });
  await page.reload();
  await expect(page.getByLabel("Proficient language 1")).toHaveValue("es");
  await expect(page.getByRole("checkbox", { name: "French" })).toBeChecked();
});

test("saving without a proficient language does not store the profile", async ({ page }) => {
  await openBlankProfile(page);
  await page.getByLabel("Native language").selectOption("en");
  await page.getByRole("checkbox", { name: "Spanish" }).check();
  await save(page);

  await expect(page.getByText("Profile saved.")).toBeVisible({ timeout: 2_000 });
  await page.reload();
  await expect(page.getByLabel("Native language")).toHaveValue("en");
  await expect(page.getByRole("checkbox", { name: "Spanish" })).toBeChecked();
});
