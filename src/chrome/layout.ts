import { useSyncExternalStore } from "react";

// What this browser keeps about an install's chrome module.

const listeners = new Set<() => void>();
const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
/** A choice whose other side is kept as a word, and which starts out as nothing kept. */
function choice(key: string, word: string) {
  const chosen = () => localStorage.getItem(key) === word;
  const keep = (on: boolean) => {
    if (on) localStorage.setItem(key, word);
    else localStorage.removeItem(key);
    for (const listener of listeners) listener();
  };
  return [keep, () => useSyncExternalStore(listen, chosen), chosen] as const;
}

/** The app's own layout, although the install has a module. */
export const [keepStandard, useStandard, choseStandard] = choice("olliefms.layout", "standard");
/** "/" is an ordinary key, for somebody whose keys are pressed by speech or by accident. */
const [leaveSlash, useSlashLeft] = choice("olliefms.slash", "off");
export const keepSlash = (on: boolean) => leaveSlash(!on);
export const useSlash = () => !useSlashLeft();

/** `?layout=standard` in the address. The address without it, or nothing when it isn't there. */
export function asksStandard(address: URL): string | undefined {
  if (address.searchParams.get("layout") !== "standard") return undefined;
  const rest = new URL(address);
  rest.searchParams.delete("layout");
  return rest.pathname + rest.search + rest.hash;
}

const small = matchMedia("(max-width: 760px)");
/** Where the app has its bar along the bottom, as in the stylesheet. */
export const usePhone = () =>
  useSyncExternalStore(
    (listener) => {
      small.addEventListener("change", listener);
      return () => small.removeEventListener("change", listener);
    },
    () => small.matches,
  );
