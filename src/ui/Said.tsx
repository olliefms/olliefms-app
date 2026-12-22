import { useEffect, useRef, useSyncExternalStore } from "react";

// What came of something a person did, when the place they did it is gone from the page:
// a trip leaves the list once it is dispatched, and its warnings mustn't go with it.

let said: { text: string; warning: boolean } | undefined;
const listeners = new Set<() => void>();
export function say(text?: string, warning = false) {
  said = text ? { text, warning } : undefined;
  for (const listener of listeners) listener();
}

export function Said() {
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
  // Nothing said to one person is there for the next.
  useEffect(() => () => say(), []);
  const close = () => {
    say();
    document.getElementById("main")?.focus({ preventScroll: true });
  };
  return (
    now && (
      <div ref={box} className={`banner said${now.warning ? "" : " fine"}`} role="status" tabIndex={-1}>
        <span>{now.text}</span>
        <button type="button" className="button quiet" onClick={close}>
          OK
        </button>
      </div>
    )
  );
}
