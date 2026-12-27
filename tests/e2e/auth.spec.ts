import { test, expect } from "@playwright/test";

test("logged out redirect and demo login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel("Email").fill("demo@twiggy.app");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(/invalid|password|login/i).first()).toBeVisible();

  await page.getByLabel("Password").fill("twiggydemo");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("Twiggy Genie")).toBeVisible();
  await expect(page.getByText("Bengaluru")).toBeVisible();
  await expect(page.getByText("veg")).toBeVisible();
  await expect(page.getByText("₹500")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
});
