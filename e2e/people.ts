import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { SERVER, TOKEN_FILE } from "./setup.js";

export const PASSWORD = "a long enough password 42";

/**
 * Makes someone new to sign in as: the server slows down repeated sign-ins as one person. In place of
 * a role, a list of scopes makes a driver who holds those too.
 */
export async function someone(
  role: string | string[] = "owner",
  known?: (principalId: string) => Promise<unknown>,
) {
  const username = `${typeof role === "string" ? role.replace("_", "-") : "some"}-${crypto.randomUUID().slice(0, 13)}`;
  const made = await fetch(`${SERVER}/v1/idp/users`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${readFileSync(TOKEN_FILE, "utf8")}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      username,
      password: PASSWORD,
      ...(typeof role === "string"
        ? { roles: [role] }
        : { roles: ["driver"], extraScopes: role.map((scope) => `olliefms:${scope}`) }),
      allowPrivileged: role === "owner" || role.includes("users:write"),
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

/** A button that can be pressed now. While a sheet is open, that is one of the sheet's. */
export const button = (page: Page, name: string | RegExp, exact = false) =>
  page
    .getByRole("button", { name, exact })
    .and(page.locator("dialog[open] button, body:not(:has(dialog[open])) button"));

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

const PAGE = new File(["%PDF-1.4\n%%EOF\n"], "paper.pdf", { type: "application/pdf" });

/** Files a paper as another person would meanwhile, of one page unless given more. */
export async function filed(metadata: object, pages = [PAGE]) {
  const form = new FormData();
  form.append("metadata", JSON.stringify(metadata));
  for (const page of pages) form.append("page", page);
  const answer = await fetch(`${SERVER}/v1/documents`, {
    method: "POST",
    headers: { authorization: `Bearer ${readFileSync(TOKEN_FILE, "utf8")}` },
    body: form,
  });
  expect(answer.ok, await answer.clone().text()).toBe(true);
  return answer.json();
}

/** What signing out leaves in the browser, besides what the server tells anyone. */
export const leftBehind = async (page: Page) =>
  (await page.evaluate(() => Object.keys(localStorage))).filter((key) => key !== "olliefms.company");

/** The page before sign-in. Its heading is the company's name, which another test may be changing. */
export const signedOut = (page: Page) =>
  expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
