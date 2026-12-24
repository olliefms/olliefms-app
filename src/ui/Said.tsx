import { useEffect, useRef, useSyncExternalStore } from "react";
import { useLocation } from "react-router";

// What came of something a person did, when the place they did it is gone from the page:
// a trip leaves the list once it is dispatched, and its warnings mustn't go with it.

let said: { text: string; warning: boolean; at: number } | undefined;
const listeners = new Set<() => void>();
export function say(text?: string, warning = false) {
  said = text ? { text, warning, at: performance.now() } : undefined;
  for (const listener of listeners) listener();
}

/** What was done can take the person to another page. Then this goes along: nobody reads it and leaves this fast. */
const ALONG = 700;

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
  // It is about the page it was said on. A warning stays until somebody has read it.
  const page = useRef(pathname);
  useEffect(() => {
    if (page.current === pathname) return;
    page.current = pathname;
    if (said && !said.warning && performance.now() - said.at > ALONG) say();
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
