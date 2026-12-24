import { expect, type Page, test } from "@playwright/test";
import { equipment } from "./fleet.js";
import { button, heading, leftBehind, meanwhile, signedOut, signIn, someone } from "./people.js";

// The small headless browser never shows a notification; the full one does.
test.use({ channel: "chromium" });

const press = (page: Page, name: string | RegExp) => button(page, name, typeof name === "string").click();
const row = (page: Page, words: string | RegExp) => page.getByRole("listitem").filter({ hasText: words });
const said = (page: Page, words: string) =>
  expect(page.getByRole("status").filter({ hasText: words }).first()).toBeVisible();

/** A driver reports a defect, which everyone who sees maintenance hears about. */
async function defect(unsafe = false) {
  const words = `Air leak ${crypto.randomUUID().slice(0, 8)}`;
  const { truck } = await equipment();
  const { id } = await meanwhile("POST", "me/defects", {
    truckId: truck.id,
    category: "brakes",
    description: words,
    unsafe,
  });
  return { words, id: id as string, truck };
}

/** The app reads again at most every five seconds, however much happens. */
const SOON = { timeout: 15_000 };

/** Stands in for the browser's push service, which these tests can't reach. */
const standIn = () => {
  const KEPT = "stand-in";
  const kept = () => JSON.parse(sessionStorage.getItem(KEPT) ?? "null");
  const made = () => {
    const { endpoint, key } = kept();
    return {
      endpoint,
      options: { applicationServerKey: Uint8Array.from(key).buffer },
      toJSON: () => ({
        endpoint,
        keys: {
          p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
          auth: "tBHItJI5svbpez7KI4CCXg",
        },
      }),
      unsubscribe: async () => {
        sessionStorage.removeItem(KEPT);
        return true;
      },
    };
  };
  Object.assign(PushManager.prototype, {
    getSubscription: async () => (kept() ? made() : null),
    subscribe: async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
      const endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`;
      sessionStorage.setItem(KEPT, JSON.stringify({ endpoint, key: [...applicationServerKey] }));
      return made();
    },
  });
};
const withPush = async (page: Page) => {
  await page.context().grantPermissions(["notifications"]);
  await page.addInitScript(standIn);
};
const listens = (page: Page) => page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));

test("where the browser refuses push, the open app shows notifications itself, once", async ({ page }) => {
  const refusing = () => {
    Object.defineProperty(navigator, "brave", { value: {} });
    PushManager.prototype.subscribe = async () => {
      throw new DOMException("Registration failed - push service error", "AbortError");
    };
    const show = ServiceWorkerRegistration.prototype.showNotification;
    ServiceWorkerRegistration.prototype.showNotification = function (title, options) {
      localStorage.setItem("shown", `${localStorage.getItem("shown") ?? ""}${title} ${options?.body}\n`);
      return show.call(this, title, options);
    };
  };
  await withPush(page);
  await page.addInitScript(refusing);
  await signIn(page, await someone("safety"), "/notifications/choices");
  await heading(page, "Notifications");
  await listens(page);
  await page.reload();
  const on = page.getByRole("button", { name: "Turn on for this device" });
  // In words, not as an icon.
  await expect(on).toHaveText("Turn on for this device");
  await on.click();
  await expect(page.getByText("On while the app is open in a tab.")).toBeVisible();
  await expect(page.getByText("Use Google services for push messaging")).toBeVisible();
  if (process.env.SHOT)
    await page.screenshot({ path: `${process.env.SHOT}-${test.info().project.name}.png` });

  const other = await page.context().newPage();
  await withPush(other);
  await other.addInitScript(refusing);
  await other.goto("/notifications");
  await heading(other, "Notifications");
  const one = await defect(true);
  await expect(row(other, one.words)).toBeVisible(SOON);
  // Other tests report defects at the same time, and this person hears of those too.
  const shown = async (words: string) =>
    (await page.evaluate(() => localStorage.getItem("shown")?.split("\n") ?? [])).filter((line) =>
      line.includes(words),
    );
  await expect.poll(() => shown(one.words), SOON).toHaveLength(1);
  await other.close();

  await press(page, "Turn off on this device");
  await expect(on).toBeVisible();
  const two = await defect(true);
  await page.goto("/notifications");
  await expect(row(page, two.words)).toBeVisible(SOON);
  expect(await shown(two.words)).toEqual([]);
});

test("what happened is counted, opens its page, and is read then", async ({ page }) => {
  await signIn(page, await someone("safety"), "/notifications");
  await heading(page, "Notifications");
  await expect(page.getByText("No unread notifications.")).toBeVisible();
  const one = await defect(true);
  await expect(row(page, one.words)).toContainText("Urgent: Unsafe", SOON);
  await expect(page.getByText(/^\d+ unread$/).first()).toBeAttached();
  await row(page, one.words).getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/maintenance/defects/${one.id}`));
  await page.goto("/notifications");
  await expect(row(page, one.words)).toHaveCount(0);
  await page.getByRole("link", { name: "All", exact: true }).click();
  await expect(row(page, one.words)).toBeVisible();
  await expect(row(page, one.words).getByRole("button")).toHaveCount(0);
});

test("all are marked read at once, and the newest stands first", async ({ page }) => {
  await signIn(page, await someone("safety"), "/notifications");
  await heading(page, "Notifications");
  const [first, second] = [await defect(), await defect()];
  await expect(row(page, second.words)).toBeVisible(SOON);
  const words = await page.getByRole("listitem").filter({ hasText: "Air leak" }).allInnerTexts();
  const place = (what: string) => words.findIndex((text) => text.includes(what));
  expect(place(second.words)).toBeLessThan(place(first.words));
  await row(page, first.words)
    .getByRole("button", { name: /^Mark read/ })
    .click();
  await expect(row(page, first.words)).toHaveCount(0);
  await press(page, "Mark all read");
  await expect(row(page, second.words)).toHaveCount(0);
});

test("somebody chooses what counts as unread", async ({ page }) => {
  await signIn(page, await someone("safety"), "/notifications/choices");
  const box = page.getByRole("checkbox", { name: "Defect reported, in the app" });
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
  await box.uncheck();
  await press(page, "Save");
  await said(page, "Preferences saved.");
  await page.reload();
  await expect(box).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Defect reported, on your devices" })).toBeChecked();
  // What a safety person never gets isn't offered.
  await expect(page.getByRole("checkbox", { name: /Invoice follow-up/ })).toHaveCount(0);
  const one = await defect();
  await page.goto("/notifications/all");
  await expect(row(page, one.words)).toBeVisible(SOON);
  await expect(row(page, one.words).getByRole("button")).toHaveCount(0);
});

test("a device is turned on, comes back after signing out only if asked, and stops from another", async ({
  page,
}) => {
  await withPush(page);
  const username = await someone("safety");
  await signIn(page, username, "/notifications/choices");
  await heading(page, "Notifications");
  await listens(page);
  await page.reload();
  await press(page, "Turn on for this device");
  await expect(page.getByText("On for this device.")).toBeVisible();
  await expect(row(page, "Nothing sent.")).toHaveCount(1);
  await page.reload();
  await expect(page.getByText("On for this device.")).toBeVisible();

  // Signing out leaves nothing that would show this person's news to the next.
  await page.goto("/account");
  await press(page, "Sign out");
  await signedOut(page);
  expect(await page.evaluate(() => sessionStorage.getItem("stand-in"))).toBeNull();
  expect(await leftBehind(page)).toEqual([]);
  await signIn(page, username, "/notifications/choices");
  await expect(page.getByRole("button", { name: "Turn on for this device" })).toBeVisible();
  await expect(row(page, "Nothing sent.")).toHaveCount(0);

  await press(page, "Turn on for this device");
  await row(page, "Nothing sent.").getByRole("button", { name: /^Stop/ }).click();
  await expect(row(page, "Nothing sent.")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "Turn on for this device" })).toBeVisible();
});

test("a device the server dropped comes back by itself, and the app says when it can't", async ({ page }) => {
  await withPush(page);
  const username = await someone("safety");
  await signIn(page, username, "/notifications/choices");
  await heading(page, "Notifications");
  await listens(page);
  await page.reload();
  const stopped = page.getByText("Notifications stopped on this device.");
  await press(page, "Turn on for this device");
  await expect(page.getByText("On for this device.")).toBeVisible();
  await expect(stopped).toBeHidden();
  const known = (drop = false) =>
    page.evaluate(
      async ([server, drop]) => {
        const key = Object.keys(localStorage).find((one) => one.startsWith("olliefms.tokens"));
        const { access_token } = JSON.parse(localStorage.getItem(key ?? "") ?? "");
        const ask = (path: string, method = "GET") =>
          fetch(`${server}/v1/push/subscriptions${path}`, {
            method,
            headers: { authorization: `Bearer ${access_token}` },
          });
        const { items } = await (await ask("")).json();
        if (drop) await ask(`/${items[0].id}`, "DELETE");
        return items.map(({ endpoint }: { endpoint: string }) => endpoint);
      },
      ["http://localhost:3000", drop] as const,
    );
  const [first] = await known(true);
  expect(await known()).toEqual([]);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  await expect.poll(async () => (await known()).length).toBe(1);
  expect(await known()).not.toEqual([first]);
  await expect(row(page, "Nothing sent.")).toContainText("this one");
  await expect(stopped).toBeHidden();

  // The browser took the permission back.
  await page.context().clearPermissions();
  await page.evaluate(() => sessionStorage.removeItem("stand-in"));
  await page.goto("/account");
  await expect(stopped).toBeVisible();
  await press(page, "Leave off");
  await expect(stopped).toBeHidden();
  await page.goto("/notifications/choices");
  await expect(
    page
      .getByText("Blocked by the browser.")
      .or(page.getByRole("button", { name: "Turn on for this device" })),
  ).toBeVisible();
  await expect(stopped).toBeHidden();

  // A sign-in that ends by itself leaves them on, for this person.
  await page.context().grantPermissions(["notifications"]);
  await page.goto("/notifications/choices");
  await press(page, "Turn on for this device");
  await expect(page.getByText("On for this device.")).toBeVisible();
  await page.route("**/v1/me", (route) => route.fulfill({ status: 401, json: {} }));
  await page.goto("/account");
  await expect(page.getByText("You were signed out.")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("stand-in"))).not.toBeNull();
  await expect(page.getByRole("button", { name: "Stop notifications on this device" })).toBeVisible();
  await page.unroute("**/v1/me");
  await page.context().clearCookies();
  await signIn(page, await someone("safety"), "/notifications/choices");
  await expect(page.getByRole("button", { name: "Turn on for this device" })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("stand-in"))).toBeNull();
});

test("an urgent notification comes up in the open app, once, and opens its page", async ({ page }) => {
  // Everyone in safety hears of the other tests' defects too, so this page is told only of its own.
  const own: string[] = [];
  await page.route(/\/v1\/notifications\?/, async (route) => {
    const response = await route.fetch();
    const answer = await response.json();
    answer.items = answer.items.filter(({ body }: { body: string }) =>
      own.some((words) => body.includes(words)),
    );
    await route.fulfill({ response, json: answer });
  });
  await signIn(page, await someone("safety"), "/maintenance");
  await heading(page, "Maintenance");
  const strip = page.getByRole("status").filter({ hasText: "Unsafe" });
  await page.waitForTimeout(2_000);
  const one = await defect(true);
  own.push(one.words);
  await expect(strip).toContainText(one.words, SOON);
  await strip.getByRole("button", { name: "Close" }).click();
  await expect(strip).toHaveCount(0);
  const next = await defect(true);
  own.push(next.words);
  await expect(strip).toContainText(next.words, SOON);
  await expect(strip).not.toContainText(one.words);
  await strip.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/maintenance/defects/${next.id}`));
  await expect(strip).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a pressed notification opens its page, but never takes a form away", async ({ page }) => {
  await withPush(page);
  await signIn(page, await someone("fleet_manager"), "/maintenance");
  await heading(page, "Maintenance");
  await listens(page);
  await page.reload();
  await heading(page, "Maintenance");
  const { id } = await defect();

  const browser = await page.context().newCDPSession(page);
  const registered = new Promise<string>((resolve) =>
    browser.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      const ours = registrations.find(({ isDeleted }) => !isDeleted);
      if (ours) resolve(ours.registrationId);
    }),
  );
  await browser.send("ServiceWorker.enable");
  const send = async (message: object) => {
    await browser.send("ServiceWorker.deliverPushMessage", {
      origin: "http://localhost:4173",
      registrationId: await registered,
      data: JSON.stringify(message),
    });
    // Asked for its notifications while one is on its way to the screen, Chrome forgets that one.
    await page.waitForTimeout(1_000);
  };
  const shown = () =>
    page.evaluate(async () =>
      (await (await navigator.serviceWorker.ready).getNotifications()).map(({ title, body }) => [
        title,
        body,
      ]),
    );
  const message = { id: 0, title: "Defect reported", body: "Air leak", path: `/maintenance/defects/${id}` };
  await send(message);
  await expect.poll(shown).toEqual([["Defect reported", "Air leak"]]);

  const [worker] = page.context().serviceWorkers();
  const pressIt = () =>
    worker?.evaluate(async () => {
      const scope = self as unknown as {
        registration: ServiceWorkerRegistration;
        dispatchEvent(event: Event): void;
      };
      const [notification] = await scope.registration.getNotifications();
      // A made-up event can't be waited on, and doesn't need to be.
      const event = Object.assign(new Event("notificationclick"), { notification, waitUntil: () => {} });
      scope.dispatchEvent(event);
    });
  await pressIt();
  await expect(page).toHaveURL(new RegExp(`/maintenance/defects/${id}`));

  await page.goto("/fleet/trucks/new");
  await page.getByLabel("Unit number").fill("4410");
  await send({ ...message, path: "/trips/nothing-here" });
  await expect.poll(shown).toHaveLength(1);
  await pressIt();
  await page.waitForTimeout(1_000);
  await expect(page.getByLabel("Unit number")).toHaveValue("4410");

  // Only pages the app knows open, whatever a message says.
  await page.goto("/open?path=//evil.example/x&id=1");
  await expect(page).toHaveURL(/\/notifications\/all$/);
});

test("times follow the zone somebody chose", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/account");
  await expect(page.getByText(/same as this device/)).toBeVisible();
  await press(page, "Edit time zone");
  await page.getByRole("combobox", { name: "Time zone" }).selectOption({ label: "Hawaii" });
  await press(page, "Save");
  await expect(page.getByText(/Time zone: Hawaii/)).toBeVisible();
  await page.goto("/notifications/choices");
  await page.goto("/account");
  await expect(page.getByText(/Time zone: Hawaii/)).toBeVisible();
});
