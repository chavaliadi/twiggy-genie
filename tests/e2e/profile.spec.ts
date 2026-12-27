import { test, expect } from "@playwright/test";

test("profile persists Jain and gluten", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("demo@twiggy.app");
  await page.getByLabel("Password").fill("twiggydemo");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.goto("/profile");

  await page.getByLabel("Diet").selectOption("jain");
  await page.getByText("gluten", { exact: true }).click();
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Diet")).toHaveValue("jain");
  await expect(page.getByText("gluten", { exact: true }).locator("..").locator("input")).toBeChecked();
});
