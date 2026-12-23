import { OllieApiError, type OllieClient } from "@olliefms/sdk";

// Notifications on this device while the app is closed. The browser holds a subscription with its maker's
// push service, and the server is told of it. public/push.js shows what arrives.

/** Whose notifications this browser was asked to show, so that they come back by themselves for that person alone. */
export const PUSH_KEY = "olliefms.push";

export type PushState =
  | "on"
  | "off"
  /** The person, or whoever set up the device, told the browser no. Only its own settings undo that. */
  | "blocked"
  /** An iPhone or iPad shows them only for an app on its Home Screen. */
  | "install"
  | "unable";

const registration = async () => (await navigator.serviceWorker?.getRegistration()) ?? undefined;
const held = async () => (await (await registration())?.pushManager?.getSubscription()) ?? undefined;

export async function pushState(me: string): Promise<PushState> {
  const apple =
    /iPhone|iPad/.test(navigator.userAgent) ||
    (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (apple && !matchMedia("(display-mode: standalone)").matches) return "install";
  if (!("PushManager" in window) || !("Notification" in window) || !(await registration())) return "unable";
  if (Notification.permission === "denied") return "blocked";
  return wantsPush(me) && (await held()) ? "on" : "off";
}

/** Which of the person's devices this one is, as the server knows it. */
export const thisDevice = async (): Promise<string | null> => (await held())?.endpoint ?? null;

/** The server's key, or null where whoever runs the server hasn't turned push on. */
export async function pushKey(client: OllieClient): Promise<string | null> {
  try {
    return (await client.push.key(soon())).publicKey;
  } catch (e) {
    if (e instanceof OllieApiError && e.code === "push-off") return null;
    throw e;
  }
}

const bytes = (key: string) =>
  Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

const madeWith = (subscription: PushSubscription, key: string) => {
  const used = subscription.options.applicationServerKey;
  const wanted = bytes(key);
  if (!used) return false;
  const has = new Uint8Array(used);
  return has.length === wanted.length && has.every((byte, i) => byte === wanted[i]);
};

/** No call may hold the others up for long. */
const soon = () => ({ signal: AbortSignal.timeout(20_000) });

/** Whether this person asked for them here, which they may have lost since. */
export const wantsPush = (me: string) => localStorage.getItem(PUSH_KEY) === me;

/** Registers this browser, unless the person signed out or turned them off meanwhile. */
async function subscribe(client: OllieClient, me: string, key: string) {
  const worker = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("No service worker")), 10_000)),
  ]);
  if (!wantsPush(me)) return;
  const made = await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: bytes(key),
  });
  const { endpoint, keys } = made.toJSON();
  try {
    const { id } = await client.push.subscribe(
      { endpoint: endpoint ?? "", keys: { p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" } },
      soon(),
    );
    if (wantsPush(me)) return;
    await made.unsubscribe();
    await client.push.unsubscribe(id, soon());
  } catch (e) {
    await made.unsubscribe();
    throw e;
  }
}

/** One at a time, in every tab of the app: none may undo what another has half done. */
function alone<T>(work: () => Promise<T>): Promise<T> {
  // A browser's push service can leave the question open, and the next one mustn't wait for that.
  const timed = () =>
    Promise.race([
      work(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("No answer")), 45_000)),
    ]);
  return navigator.locks ? navigator.locks.request("olliefms.push", timed) : timed();
}

/** Turns them on here. The browser asks the person first, which it allows only right after a press. */
export async function turnOn(client: OllieClient, me: string, key: string): Promise<PushState> {
  const answer = await Notification.requestPermission();
  if (answer !== "granted") return answer === "denied" ? "blocked" : "off";
  return alone(async () => {
    const wanted = wantsPush(me);
    localStorage.setItem(PUSH_KEY, me);
    try {
      const old = await held();
      if (old && !madeWith(old, key)) await old.unsubscribe();
      await subscribe(client, me, key);
    } catch (e) {
      if (!wanted) localStorage.removeItem(PUSH_KEY);
      throw e;
    }
    return pushState(me);
  });
}

/**
 * Stops them here, for whoever they were. Without the server it still works: the push service then tells it that this
 * browser is gone. It waits for no other tab: one that is registering sees that they aren't wanted, and undoes it.
 */
export function dropPush(client?: OllieClient): Promise<void> {
  localStorage.removeItem(PUSH_KEY);
  const work = async () => {
    const subscription = await held();
    if (!subscription) return;
    const { endpoint } = subscription;
    await subscription.unsubscribe();
    if (!client) return;
    const mine = (await client.push.list(soon())).items.find((item) => item.endpoint === endpoint);
    if (mine) await client.push.unsubscribe(mine.id, soon());
  };
  // Signing out must not wait on this.
  return Promise.race([work().catch(() => {}), new Promise<void>((resolve) => setTimeout(resolve, 8_000))]);
}

/** Leaves nothing behind on a browser nobody is signed in on, unless a sign-in ended there by itself. */
export async function sweepPush() {
  if (!localStorage.getItem(PUSH_KEY)) await dropPush();
}

/** Takes the device's own copy of a notification away once it was read in the app. */
export async function closeShown(read: (id: number) => boolean) {
  try {
    for (const shown of (await (await registration())?.getNotifications?.()) ?? [])
      if (read(Number(shown.data?.id))) shown.close();
  } catch {
    // It stays until it is swiped away.
  }
}

/** Takes away what is still shown on this device, and the number on the app's icon: the next person may be another. */
export async function clearShown() {
  try {
    await navigator.clearAppBadge?.();
    for (const shown of (await (await registration())?.getNotifications?.()) ?? []) shown.close();
  } catch {
    // Signing out must not wait on this.
  }
}

/** Whenever the app comes into view: puts right what the browser, the server or another person changed since. */
export const keepPush = (client: OllieClient, me: string) =>
  alone(async () => {
    const wanted = localStorage.getItem(PUSH_KEY);
    const subscription = await held();
    if (wanted !== me) {
      if (wanted) {
        localStorage.removeItem(PUSH_KEY);
        await clearShown();
      }
      await subscription?.unsubscribe();
      return;
    }
    if (!(await registration())?.active || Notification.permission !== "granted") return;
    const key = await pushKey(client);
    if (!key || !wantsPush(me)) return;
    if (subscription && madeWith(subscription, key)) {
      const { items } = await client.push.list(soon());
      if (items.some(({ endpoint }) => endpoint === subscription.endpoint)) return;
    }
    // The server drops an address that the push service calls dead. This person still wants them, so: a new one.
    await subscription?.unsubscribe();
    await subscribe(client, me, key);
  });

/** "Chrome on Windows", from what a browser says of itself. */
export function deviceName(agent: string | null): string {
  if (!agent) return "A device";
  const browser =
    (/Edg/.test(agent) && "Edge") ||
    (/OPR|Opera/.test(agent) && "Opera") ||
    (/SamsungBrowser/.test(agent) && "Samsung Internet") ||
    (/Firefox|FxiOS/.test(agent) && "Firefox") ||
    (/Chrome|CriOS/.test(agent) && "Chrome") ||
    (/Safari/.test(agent) && "Safari") ||
    "A browser";
  const system =
    (/iPhone/.test(agent) && "iPhone") ||
    (/iPad/.test(agent) && "iPad") ||
    (/Android/.test(agent) && "Android") ||
    (/Windows/.test(agent) && "Windows") ||
    (/CrOS/.test(agent) && "a Chromebook") ||
    (/Mac OS/.test(agent) && "a Mac") ||
    (/Linux/.test(agent) && "Linux");
  return system ? `${browser} on ${system}` : browser;
}
