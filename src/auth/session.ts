import {
  completeAuthorization,
  createAuthorizationRequest,
  createClient,
  OllieAuthError,
  type OllieClient,
  type Result,
  refreshingToken,
  signOut,
  type TokenSet,
  type TokenStore,
} from "@olliefms/sdk";
import type { AppConfig } from "../config.js";

export type Me = Result<"me.get">;

export const CALLBACK_PATH = "/callback";

/** Keeps the sign-in in localStorage, so every tab of this app shares it, and one signing out signs all out. */
export function browserTokenStore(key: string): TokenStore {
  return {
    get: () => {
      const kept = localStorage.getItem(key);
      if (!kept) return null;
      try {
        return JSON.parse(kept) as TokenSet;
      } catch {
        return null;
      }
    },
    set: (tokens) => localStorage.setItem(key, JSON.stringify(tokens)),
    clear: () => localStorage.removeItem(key),
  };
}

/** Only a path of this app: never another site, whatever was stored. */
export function safePath(path: unknown): string {
  if (typeof path !== "string" || !URL.canParse(path, location.origin)) return "/";
  const url = new URL(path, location.origin);
  if (!path.startsWith("/") || url.origin !== location.origin || url.pathname === CALLBACK_PATH) return "/";
  return url.pathname + url.search + url.hash;
}

export interface Session {
  client: OllieClient;
  signedIn(): boolean;
  /** Goes to the sign-in page, to come back to `returnTo`. */
  signIn(returnTo: string): Promise<void>;
  /** Finishes a sign-in on the callback page and says where to go next. */
  finishSignIn(): Promise<string>;
  /** Signs out of every tab here, and of the server. */
  signOut(): Promise<void>;
  /** Forgets a sign-in that is over. */
  forget(): void;
  /** Who was signed in when the server last answered, for opening without a connection. */
  lastMe(): Me | undefined;
  keepMe(me: Me): void;
  /** Calls back when a tab signs in or out. */
  onChange(listener: () => void): () => void;
}

export function createSession(config: AppConfig): Session {
  const app = { server: config.server, clientId: config.clientId };
  const scope = `${config.clientId}@${config.server}`;
  const tokenKey = `olliefms.tokens:${scope}`;
  const meKey = `olliefms.me:${scope}`;
  const requestKey = `olliefms.sign-in:${scope}`;
  const store = browserTokenStore(tokenKey);
  const redirectUri = `${location.origin}${CALLBACK_PATH}`;
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  const signedIn = () => localStorage.getItem(tokenKey) !== null;
  const forget = () => {
    localStorage.removeItem(tokenKey);
    localStorage.removeItem(meKey);
    changed();
  };
  let was = signedIn();
  let current: string | undefined;
  addEventListener("storage", (e) => {
    // Another tab signed in as someone else: nothing read as the last person may stay on screen.
    if (e.key === meKey && e.newValue && current && JSON.parse(e.newValue).id !== current)
      return location.reload();
    if ((e.key !== tokenKey && e.key !== null) || signedIn() === was) return;
    was = signedIn();
    changed();
  });

  return {
    client: createClient({ baseUrl: config.server, auth: refreshingToken({ ...app, store }) }),
    signedIn,
    async signIn(returnTo) {
      const request = await createAuthorizationRequest({
        ...app,
        redirectUri,
        ...(config.scope ? { scope: config.scope } : {}),
      });
      sessionStorage.setItem(requestKey, JSON.stringify({ request, returnTo }));
      location.assign(request.url);
    },
    async finishSignIn() {
      const kept = sessionStorage.getItem(requestKey);
      sessionStorage.removeItem(requestKey);
      if (!kept) throw new OllieAuthError("This sign-in was started in another tab, or already used");
      const { request, returnTo } = JSON.parse(kept);
      const tokens = await completeAuthorization({ ...app, request, callbackUrl: location.href });
      localStorage.removeItem(meKey);
      await store.set(tokens);
      was = true;
      return safePath(returnTo);
    },
    async signOut() {
      localStorage.removeItem(meKey);
      const next = await signOut({ ...app, store, postLogoutRedirectUri: `${location.origin}/` }).finally(
        () => {
          was = false;
        },
      );
      location.assign(next ?? "/");
    },
    forget() {
      was = false;
      forget();
    },
    lastMe() {
      try {
        return JSON.parse(localStorage.getItem(meKey) ?? "") as Me;
      } catch {
        return undefined;
      }
    },
    keepMe(me) {
      current = me.id;
      if (signedIn()) localStorage.setItem(meKey, JSON.stringify(me));
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
