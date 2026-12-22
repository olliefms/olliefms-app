import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

export const SERVER = "http://localhost:3000";
export const TOKEN_FILE = "test-results/.owner-token";

/** Signs in once as the server's first owner, whose token the tests make their own people with. */
export default async function setup() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto("http://localhost:4173/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator('input[name="username"]').fill("owner");
  await page.locator('input[name="password"]').fill("app-e2e-owner");
  await page.locator('input[name="password"]').press("Enter");
  await page.getByRole("heading", { level: 1, name: "Trips" }).waitFor();
  const token = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("olliefms.tokens:")) ?? "";
    return JSON.parse(localStorage.getItem(key) ?? "{}").access_token as string;
  });
  mkdirSync("test-results", { recursive: true });
  writeFileSync(TOKEN_FILE, token);
  await browser.close();
}
