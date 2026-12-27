import { test, expect } from "@playwright/test";

test("UI smoke", async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });

  await page.goto("/login");
  await page.getByLabel("Email").fill("demo@twiggy.app");
  await page.getByLabel("Password").fill("twiggydemo");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);

  await expect(page.getByText("What are you craving today?")).toBeVisible();
  await expect(page.getByText("Kuch meetha bhejo under ₹200")).toBeVisible();
  await expect(page.getByText("cart is empty")).toBeVisible();
  await expect(page.getByText("Latest order")).toBeVisible();
  await expect(page.getByRole("textbox")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Voice (on|off)|Start voice input/ }).first(),
  ).toBeVisible();
  await page.getByRole("link", { name: "Orders" }).click();
  await expect(page).toHaveURL(/\/orders$/);
  expect(consoleErrors).toEqual([]);
});
