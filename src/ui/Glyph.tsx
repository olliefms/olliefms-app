import { Children, type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon.js";

/**
 * What each kind of button looks like, by how its words begin. The longest match wins, so "Change roles" isn't
 * "Change". Null keeps the words: for a step whose icon would say something else.
 */
const LOOKS: [IconName | null, string[]][] = [
  [
    null,
    [
      "Close ",
      "Open the books",
      "Record its filing",
      "Record an amended filing",
      "Pay some back",
      "Correct on the next one",
    ],
  ],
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
  ["key", ["Change roles", "Link a sign-in", "Make a new secret", "New secret"]],
  ["people", ["Add an app people sign in to", "Change drivers", "Choose a driver"]],
  ["truck", ["Choose a truck", "Change truck", "Put in a truck", "Dispatch", "Plan a trip"]],
  ["link", ["Change trailers", "Match it", "Match something else", "Make a sign-in link"]],
  ["calendar", ["Change start", "Change schedule", "Add its date", "Book it", "Plan a repair"]],
  ["skip", ["Hold for the next one", "Skip", "Pass over"]],
  ["trash", ["Delete", "Remove"]],
  ["ban", ["Void", "Cancel", "No repair needed", "Leave out", "Turned down", "Retire", "Unlink the sign-in"]],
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
  ["clip", ["Add a document", "Add document", "Add a receipt"]],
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

/** By whole words: "Records for an audit" isn't "Record". */
const begins = (words: string, start: string) =>
  words.startsWith(start) && (start.endsWith(" ") || !/\p{L}/u.test(words.charAt(start.length)));

/** The icon for a button's words, if it has one. */
export function lookOf(words: string): IconName | undefined {
  let best: [IconName | null, number] | undefined;
  for (const [icon, starts] of LOOKS)
    for (const start of starts)
      if (begins(words, start) && start.length > (best?.[1] ?? 0)) best = [icon, start.length];
  return best?.[0] ?? undefined;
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

const labelOf = (button: Element) => button.querySelector<HTMLElement>(".glyph > span");

/** Shows the words of the icon button under the mouse, or reached by keyboard. Escape puts them away. */
export function Tips() {
  const [tip, setTip] = useState<{ button: Element; words: string; box: DOMRect; keys: boolean }>();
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
      const label = button && labelOf(button);
      // Where the words show, they need no tooltip.
      return label && label.offsetWidth <= 1 ? button : null;
    };
    const show = (button: Element, keys: boolean) => {
      if (button.isConnected)
        setTip({
          button,
          words: labelOf(button)?.textContent ?? "",
          box: button.getBoundingClientRect(),
          keys,
        });
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const button = of(e.target);
      if (e.target instanceof Element && e.target.closest(".tip")) clearTimeout(timer);
      else if (button) later(place.current ? 0 : HOVER_MS, () => show(button, false));
      else later(LEAVE_MS, hide);
    };
    const focus = (e: FocusEvent) => {
      const button = of(e.target);
      if (button?.matches(":focus-visible")) show(button, true);
    };
    // Reaching a button by keyboard can scroll it into view, and its words go along.
    const scroll = () =>
      setTip((was) => (was?.keys ? { ...was, box: was.button.getBoundingClientRect() } : undefined));
    const key = (e: KeyboardEvent) => e.key === "Escape" && hide();
    const out = document.documentElement;
    document.addEventListener("pointerover", over);
    out.addEventListener("pointerleave", hide);
    window.addEventListener("blur", hide);
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", hide);
    document.addEventListener("click", hide);
    document.addEventListener("keydown", key);
    document.addEventListener("scroll", scroll, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      out.removeEventListener("pointerleave", hide);
      window.removeEventListener("blur", hide);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("click", hide);
      document.removeEventListener("keydown", key);
      document.removeEventListener("scroll", scroll, true);
    };
  }, []);
  // A list that is read again can take the button away, or give it other words.
  const button = tip?.button;
  useEffect(() => {
    if (!button) return;
    const watch = new MutationObserver(() =>
      setTip((was) =>
        was && (!was.button.isConnected || labelOf(was.button)?.textContent !== was.words) ? undefined : was,
      ),
    );
    watch.observe(document.body, { childList: true, characterData: true, subtree: true });
    return () => watch.disconnect();
  }, [button]);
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
