import { Children, type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon.js";

/** What each kind of button looks like. The first whose words begin the button's own is used. */
const LOOKS: [IconName, string[]][] = [
  [
    "edit",
    [
      "Edit",
      "Change",
      "Correct",
      "Dates and notes",
      "Office notes",
      "Update",
      "Enter the rate",
      "Fill in what is missing",
    ],
  ],
  ["key", ["Change roles", "Link a sign-in", "Unlink the sign-in", "Make a new secret", "New secret"]],
  ["people", ["Add an app people sign in to", "Change drivers", "Choose a driver"]],
  ["truck", ["Choose a truck", "Put in a truck", "Dispatch", "Plan a trip"]],
  ["link", ["Change trailers", "Match it", "Match something else", "Make a sign-in link"]],
  ["calendar", ["Change start", "Change schedule", "Add its date", "Book it", "Plan a repair"]],
  ["skip", ["Correct on the next one", "Hold for the next one", "Skip", "Pass over"]],
  ["trash", ["Delete", "Remove"]],
  ["ban", ["Void", "Cancel", "No repair needed", "Leave out", "Turned down", "Retire"]],
  ["archive", ["Archive", "Set aside"]],
  [
    "undo",
    [
      "Open again",
      "Open it again",
      "Reopen",
      "Undo",
      "Put back",
      "Put it back",
      "Bring back",
      "Bring it back",
      "Take back",
      "Take it out",
      "Use it again",
      "Count it",
      "Don't skip",
      "Reverse it",
      "Start again",
    ],
  ],
  ["clip", ["Add a document", "Add a receipt"]],
  ["upload", ["Load a statement"]],
  ["plus", ["Add", "New", "Enter", "Start", "Take something regularly", "Put more on it", "Write an entry"]],
  ["plus", ["Give more access", "Record an expense", "Open an account", "Make a statement", "Make a file"]],
  ["check", ["Approve", "Record it done", "It is right", "Close trip", "Mark"]],
  ["refresh", ["Record renewal", "Work out miles again"]],
  ["money", ["Record", "Pay", "Use what is left"]],
  ["eye", ["Review", "See", "Open"]],
  [
    "bill",
    [
      "Start a statement",
      "Start statements",
      "Make invoice",
      "Bill what was added",
      "Bill several loads",
      "Make one invoice",
    ],
  ],
  ["send", ["Send", "Sell it"]],
  ["ask", ["Ask for"]],
  ["phone", ["Log a call"]],
  ["note", ["Log check call"]],
  ["down", ["Lower the balance"]],
  ["download", ["Download"]],
  ["warn", ["Report a defect"]],
  ["play", ["Work has started", "Let it go on", "Turn on", "Let back in", "Back in service"]],
  ["power", ["Turn off", "Turn the account", "Take out of service", "Stop"]],
  ["pin", ["Arrived in"]],
  ["leave", ["Left ", "Sign them out"]],
  ["close", ["Take off", "Close"]],
  ["clock", ["Change your time zone", "Dispatching…", "Closing…", "Saving…", "Downloading…"]],
];

/** The icon for a button's words, if it has one. A longer match wins, so "Change roles" isn't "Change". */
export function lookOf(words: string): IconName | undefined {
  let best: [IconName, number] | undefined;
  for (const [icon, starts] of LOOKS)
    for (const start of starts)
      if (words.startsWith(start) && start.length > (best?.[1] ?? 0)) best = [icon, start.length];
  return best?.[0];
}

/**
 * A button's words. With a mouse it shows as an icon, and its words as a tooltip; anywhere else, and in
 * forms, as the words. Screen readers get the words either way. Words without an icon always show.
 */
export function Glyph({ children }: { children: ReactNode }) {
  const parts = Children.toArray(children);
  const words = parts.every((part) => typeof part === "string" || typeof part === "number")
    ? parts.join("")
    : "";
  const icon = lookOf(words);
  if (!icon) return <span className="words">{children}</span>;
  return (
    <span className="glyph">
      <Icon name={icon} size={16} />
      <span>{children}</span>
    </span>
  );
}

const HOVER_MS = 350;
const LEAVE_MS = 120;

/** Shows the words of the icon button under the mouse, or reached by keyboard. Escape puts them away. */
export function Tips() {
  const [tip, setTip] = useState<{ words: string; box: DOMRect }>();
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer = 0;
    const later = (ms: number, act: () => void) => {
      clearTimeout(timer);
      timer = window.setTimeout(act, ms);
    };
    const hide = () => {
      clearTimeout(timer);
      setTip(undefined);
    };
    const of = (target: EventTarget | null) => {
      const button = target instanceof Element ? target.closest(".button") : null;
      const label = button?.querySelector<HTMLElement>(".glyph > span");
      // Where the words show, they need no tooltip.
      if (!button || !label || label.offsetWidth > 1) return undefined;
      return { button, words: label.textContent ?? "" };
    };
    const show = (target: EventTarget | null) => {
      const found = of(target);
      if (found?.button.isConnected)
        setTip({ words: found.words, box: found.button.getBoundingClientRect() });
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (e.target instanceof Element && e.target.closest(".tip")) clearTimeout(timer);
      else if (of(e.target)) later(place.current ? 0 : HOVER_MS, () => show(e.target));
      else later(LEAVE_MS, hide);
    };
    const focus = (e: FocusEvent) => {
      if (e.target instanceof Element && e.target.matches(":focus-visible")) show(e.target);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && hide();
    document.addEventListener("pointerover", over);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", hide);
    document.addEventListener("click", hide);
    document.addEventListener("keydown", key);
    document.addEventListener("scroll", hide, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("click", hide);
      document.removeEventListener("keydown", key);
      document.removeEventListener("scroll", hide, true);
    };
  }, []);
  // Kept inside the window, and under the button when there is no room above it.
  useEffect(() => {
    const el = place.current;
    if (!el || !tip) return;
    const { box } = tip;
    const left = box.left + box.width / 2 - el.offsetWidth / 2;
    el.style.left = `${Math.max(4, Math.min(left, document.documentElement.clientWidth - el.offsetWidth - 4))}px`;
    const above = box.top - el.offsetHeight - 6;
    el.style.top = `${above < 4 ? box.bottom + 6 : above}px`;
  }, [tip]);
  return (
    tip &&
    createPortal(
      <div ref={place} className="tip" aria-hidden="true">
        {tip.words}
      </div>,
      document.body,
    )
  );
}
