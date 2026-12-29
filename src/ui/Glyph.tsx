import { Children, type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon.js";

/**
 * What each kind of button looks like, by how its words begin. The longest match wins, so "Edit roles" isn't
 * "Edit". Null keeps the words: for a step whose icon would say something else.
 */
const LOOKS: [IconName | null, string[]][] = [
  [
    null,
    [
      "Close ",
      "Turn on for this device",
      "Turn off on this device",
      "Download all",
      "Create key",
      "Download the rest",
      "Set up accounting",
      "Record filing",
      "Record amended filing",
      "Refund",
      "Approve chosen",
      "Decline chosen",
      "Skip stop",
      "Restore stop",
      "Correct on next statement",
    ],
  ],
  [
    "edit",
    ["Edit", "Correct", "Dates and notes", "Internal notes", "Update", "Enter rate", "Complete pay details"],
  ],
  ["key", ["Edit roles", "Link user account", "New secret", "Pair again"]],
  ["people", ["Add sign-in app", "Change drivers", "Choose a driver"]],
  [
    "truck",
    [
      "Choose a truck",
      "Change truck",
      "Assign truck",
      "Set truck",
      "Move transponder",
      "Dispatch",
      "Plan trip",
    ],
  ],
  ["edit", ["Set category", "Change handling"]],
  [
    "link",
    [
      "Change trailers",
      "Link ",
      "Match",
      "Find another match",
      "Put under an expense",
      "Create sign-in link",
    ],
  ],
  [
    "calendar",
    [
      "Edit starting point",
      "Edit schedule",
      "Edit appointment",
      "Edit number",
      "Set date",
      "Schedule",
      "Plan repair",
    ],
  ],
  ["warn", ["Out of date", "Dispute"]],
  ["ban", ["Hide"]],
  ["back", ["Previous"]],
  ["next", ["Next"]],
  ["skip", ["Hold for next statement", "Skip", "Skip these"]],
  ["trash", ["Delete", "Remove"]],
  [
    "ban",
    [
      "Void",
      "Cancel",
      "No repair needed",
      "Exclude",
      "Decline",
      "Declined",
      "Excuse",
      "Retire",
      "Unlink user account",
    ],
  ],
  ["archive", ["Archive"]],
  [
    "undo",
    [
      "Reopen",
      "Undo",
      "Restore",
      "Unapply",
      "Reset to company",
      "Include",
      "Reverse",
      "Unsuppress",
      "Count again",
    ],
  ],
  ["clip", ["Add document", "Add receipt"]],
  ["tip", ["Add tip"]],
  ["upload", ["Import statement", "Load statement", "Paste lines"]],
  ["plus", ["Add", "New", "Enter", "Add deduction", "Add invoices", "New entry"]],
  ["plus", ["Edit extra access", "Add expense", "Open account", "New statement", "Create file"]],
  ["check", ["Approve", "Keep", "Mark done", "Confirm", "Close trip", "Mark"]],
  ["refresh", ["Look up again", "Record renewal", "Recalculate miles"]],
  ["money", ["Edit per diem", "Edit minimum pay", "Record", "Apply payment", "Mark paid"]],
  ["eye", ["Review", "View", "Open"]],
  [
    "bill",
    [
      "Start statement",
      "Start statements",
      "Create invoice",
      "Bill additions",
      "Bill several loads",
      "Create one invoice",
    ],
  ],
  ["send", ["Send", "Resend", "Resubmit", "Sell"]],
  ["ask", ["Request certificate"]],
  ["phone", ["Log contact"]],
  ["note", ["Log check call"]],
  ["down", ["Reduce balance", "Write off"]],
  ["download", ["Download"]],
  ["warn", ["Report defect"]],
  ["play", ["Mark started", "Resume", "Turn on", "Restore access", "Reactivate", "Back in service"]],
  ["power", ["Turn off", "Deactivate", "Block access", "Take out of service", "Stop"]],
  ["pin", ["Arrived in", "Record arrival"]],
  ["leave", ["Left ", "Record departure", "Sign out"]],
  ["close", ["Close", "Show all trucks"]],
  ["expand", ["Open live map"]],
  ["photo", ["Aerial photos"]],
  ["larger", ["Zoom in"]],
  ["smaller", ["Zoom out"]],
  ["turn", ["Rotate"]],
  ["clock", ["Edit time zone", "Dispatching…", "Closing…", "Saving…", "Downloading…"]],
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

const labelOf = (button: Element) => button.querySelector<HTMLElement>(".glyph > span, .name");

/** Shows the words of the icon button or menu item under the mouse, or reached by keyboard. Escape puts them away. */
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
      const button = target instanceof Element ? target.closest(".button, .menu a, .menu button") : null;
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
    if (tip.button.closest(".menu")) {
      el.style.left = `${box.right + 8}px`;
      el.style.top = `${box.top + (box.height - el.offsetHeight) / 2}px`;
      return;
    }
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
      // Over a dialog, nothing outside it can be seen.
      tip.button.closest("dialog") ?? document.body,
    )
  );
}
