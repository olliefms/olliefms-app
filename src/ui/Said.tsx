import { useEffect, useRef, useSyncExternalStore } from "react";
import { useLocation } from "react-router";

// What came of something a person did, when the place they did it is gone from the page:
// a trip leaves the list once it is dispatched, and its warnings mustn't go with it.

let said: { text: string; warning: boolean } | undefined;
const listeners = new Set<() => void>();
export function say(text?: string, warning = false) {
  said = text ? { text, warning } : undefined;
  for (const listener of listeners) listener();
}

/** What a person does to leave a page, however they get about. */
const BY_HAND = ["pointerdown", "keydown", "click", "popstate"];

export function Said() {
  const { pathname } = useLocation();
  const now = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => said,
  );
  const box = useRef<HTMLDivElement>(null);
  // The button that was pressed is about to go, so the keyboard comes here.
  useEffect(() => {
    if (now) box.current?.focus();
  }, [now]);
  // It is about the page it was said on, and ends when somebody leaves that. When what was done takes them to
  // another page, it goes along. A warning stays until somebody has read it.
  const page = useRef(pathname);
  const touched = useRef(false);
  useEffect(() => {
    touched.current = false;
    if (!now) return;
    const touch = () => {
      touched.current = true;
    };
    for (const type of BY_HAND) addEventListener(type, touch, true);
    return () => {
      for (const type of BY_HAND) removeEventListener(type, touch, true);
    };
  }, [now]);
  useEffect(() => {
    if (page.current === pathname) return;
    page.current = pathname;
    if (said && !said.warning && touched.current) say();
  }, [pathname]);
  // Nothing said to one person is there for the next.
  useEffect(() => () => say(), []);
  const close = () => {
    say();
    document.getElementById("main")?.focus({ preventScroll: true });
  };
  return (
    now && (
      <div ref={box} className={`banner${now.warning ? "" : " fine"}`} role="status" tabIndex={-1}>
        <span>{now.text}</span>
        <button type="button" className="button quiet" onClick={close}>
          OK
        </button>
      </div>
    )
  );
}
