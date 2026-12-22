import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { SERVER, TOKEN_FILE } from "./setup.js";

export const PASSWORD = "a long enough password 42";

/** Makes someone new to sign in as: the server slows down repeated sign-ins as one person. */
export async function someone(role = "owner", known?: (principalId: string) => Promise<unknown>) {
  const username = `${role.replace("_", "-")}-${crypto.randomUUID().slice(0, 13)}`;
  const made = await fetch(`${SERVER}/v1/idp/users`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${readFileSync(TOKEN_FILE, "utf8")}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      username,
      password: PASSWORD,
      roles: [role],
      allowPrivileged: role === "owner",
    }),
  });
  const said = await made.text();
  expect(made.status, said).toBe(201);
  await known?.(JSON.parse(said).principalId);
  return username;
}

export async function signIn(page: Page, username: string, at = "/") {
  await page.goto(at);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`${SERVER}/**`);
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('input[name="password"]').press("Enter");
  await page.waitForURL("http://localhost:4173/**");
}

export const heading = (page: Page, name: string | RegExp) =>
  expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

/** Does something to the server as another person would meanwhile. */
export const meanwhile = async (method: string, path: string, body?: unknown) => {
  const answer = await fetch(`${SERVER}/v1/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${readFileSync(TOKEN_FILE, "utf8")}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const said = await answer.text();
  expect(answer.ok, said).toBe(true);
  return said ? JSON.parse(said) : undefined;
};
