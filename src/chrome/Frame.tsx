import figtree from "@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2?url";
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useInstall } from "../app.js";
import type { Me } from "../auth/session.js";
import type { Spent } from "../extensions/bridge.js";
import { mayRead } from "../extensions/extensions.js";
import type { Section } from "../sections.js";
import type { Theme } from "../theme/theme.js";
import { answers, type Told } from "./bridge.js";
import type { Area, AreaFrame, Chrome } from "./chrome.js";
import { useSlash } from "./layout.js";
import { searchAll } from "./search.js";

/** How long one may take to say something before the app draws its own again. */
const PATIENCE = 5000;
/** How often one that is open is asked whether it is still there. */
const ASK_EVERY = 10_000;

/** How long a browser goes on counting a click or a key as just done. */
const JUST_DONE = 5000;

const TITLES: Record<Area, string> = {
  top: "Top bar",
  menu: "Menu",
  line: "Page bar",
  bottom: "Bottom bar",
};

const reads: Spent = { running: 0, lately: [] };
const searches: Spent = { running: 0, lately: [] };

/** A sealed page can't load the app's font by itself, so the app hands it the files. */
async function fontOf({ font }: Theme) {
  const files = font?.files ?? [{ src: figtree, weight: "300 900", style: "normal" }];
  const read = await Promise.all(
    files.map(async ({ src, weight, style }) => {
      const answer = await fetch(src);
      if (!answer.ok) throw new Error(`The font could not be read (${answer.status})`);
      return { weight, style, data: await answer.arrayBuffer() };
    }),
  );
  return { type: "font", family: font?.family ?? "Figtree", files: read };
}

export function ChromeFrame(props: {
  chrome: Chrome;
  area: Area;
  frame: AreaFrame;
  me: Me;
  sections: Section[];
  told: Omit<Told, "area">;
  /** The page's own link or button that an id stands for now. */
  element: (of: "tabs" | "buttons", id: string) => HTMLElement | undefined;
  fail: () => void;
}) {
  const { chrome, area, frame, me, told, fail } = props;
  const { session, theme } = useInstall();
  const go = useNavigate();
  const box = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort>(undefined);
  const [connected, setConnected] = useState<MessagePort>();
  const [open, setOpen] = useState(false);
  /** Where on the screen it begins, while it reaches over the page. */
  const [grown, setGrown] = useState<{ x: number; y: number }>();
  const heardAt = useRef(0);
  const slashedAt = useRef(Number.NEGATIVE_INFINITY);
  const shrink = useCallback(() => {
    setGrown(undefined);
    port.current?.postMessage({ type: "shrunk" });
  }, []);

  const latest = useRef({ ...props, go });
  latest.current = { ...props, go };
  const context = JSON.stringify({ ...told, area });
  const isGrown = !!grown;
  useEffect(() => port.current?.postMessage({ type: "context", ...JSON.parse(context) }), [context]);
  useEffect(() => () => port.current?.close(), []);
  // It can go while somebody is in it, and the keyboard shouldn't go with it.
  useLayoutEffect(() => {
    const mine = box.current;
    return () => {
      if (document.activeElement === mine)
        queueMicrotask(() => document.getElementById("main")?.focus({ preventScroll: true }));
    };
  }, []);

  useEffect(() => {
    if (open) return;
    const timer = setTimeout(fail, PATIENCE);
    return () => clearTimeout(timer);
  }, [open, fail]);
  useEffect(() => {
    if (!open) return;
    let late = 0;
    const timer = setInterval(() => {
      // A page nobody looks at is slowed down by the browser, and so is what is in it.
      if (document.hidden) return clearTimeout(late);
      const asked = performance.now();
      port.current?.postMessage({ type: "ping" });
      late = window.setTimeout(() => {
        if (!document.hidden && heardAt.current < asked) fail();
      }, PATIENCE);
    }, ASK_EVERY);
    return () => {
      clearInterval(timer);
      clearTimeout(late);
    };
  }, [open, fail]);

  // It reaches over the page only while the person is in it.
  useEffect(() => {
    if (!isGrown) return;
    const elsewhere = (e: Event) => e.target !== box.current && shrink();
    const key = (e: KeyboardEvent) => e.key === "Escape" && shrink();
    document.addEventListener("focusin", elsewhere);
    document.addEventListener("pointerdown", elsewhere);
    document.addEventListener("keydown", key);
    addEventListener("resize", shrink);
    addEventListener("popstate", shrink);
    // Nothing tells the app when the keyboard goes from one frame straight to another.
    const timer = setInterval(() => document.activeElement !== box.current && shrink(), 300);
    return () => {
      clearInterval(timer);
      document.removeEventListener("focusin", elsewhere);
      document.removeEventListener("pointerdown", elsewhere);
      document.removeEventListener("keydown", key);
      removeEventListener("resize", shrink);
      removeEventListener("popstate", shrink);
    };
  }, [isGrown, shrink]);

  // "/" is where many apps have their search. It is an ordinary letter while somebody types.
  const slash = useSlash() && frame.slash;
  useEffect(() => {
    if (!slash) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if (
        e.target instanceof Element &&
        e.target.closest("input, textarea, select, [contenteditable], dialog")
      )
        return;
      if (document.querySelector("dialog[open]")) return;
      e.preventDefault();
      slashedAt.current = performance.now();
      box.current?.focus();
      port.current?.postMessage({ type: "slash" });
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [slash]);

  const connect = () => {
    const page = box.current?.contentWindow;
    if (!page) return;
    port.current?.close();
    setGrown(undefined);
    const { port1, port2 } = new MessageChannel();
    port.current = port1;
    const answer = answers(
      {
        chrome,
        apps: () => (latest.current.told.apps ?? []).map(({ url }) => url),
        extension: { reads: chrome.reads.filter((read) => mayRead(me, read)) },
        call: (operation, input) => session.client.transport.call(operation, input as never),
        spent: reads,
        searches,
        here: () => document.activeElement === box.current && !document.querySelector("dialog[open]"),
        // The "/" that brought the keyboard here was typed in the app, and lets the module do nothing by itself.
        acted: () =>
          performance.now() - slashedAt.current > JUST_DONE && (navigator.userActivation?.isActive ?? true),
        heard: () => {
          heardAt.current = performance.now();
          setOpen(true);
        },
        open: (path) => {
          shrink();
          latest.current.go(path);
        },
        tab: (id) => latest.current.element("tabs", id)?.click(),
        press: (id) => {
          shrink();
          latest.current.element("buttons", id)?.click();
        },
        link: (url) => void window.open(url, "_blank", "noopener,noreferrer"),
        // The account page has the button, and says what to do when the server can't be reached.
        signOut: () => void session.signOut().catch(() => latest.current.go("/account")),
        grow: (on) => {
          const at = box.current?.parentElement?.getBoundingClientRect();
          setGrown(on && at ? { x: at.left, y: at.top } : undefined);
        },
        search: (words, signal) =>
          searchAll(session.client, latest.current.me, latest.current.sections, words, signal),
      },
      (message) => port1.postMessage(message),
    );
    port1.onmessage = ({ data }) => void answer(data);
    // A sealed page has no address of its own to name here. It is the only one to get the port.
    page.postMessage({ type: "olliefms", ...latest.current.told, area }, "*", [port2]);
    setConnected(port1);
  };

  // A company's own theme can bring another font while the app is open.
  useEffect(() => {
    if (!connected) return;
    let current = true;
    fontOf(theme).then(
      (font) => current && connected.postMessage(font),
      () => {}, // it has another to fall back on
    );
    return () => {
      current = false;
    };
  }, [connected, theme]);

  const { phone } = told;
  const style = {
    "--size": `${phone ? frame.phoneSize : frame.size}px`,
    "--x": `${grown?.x ?? 0}px`,
    "--y": `${grown?.y ?? 0}px`,
  } as CSSProperties;
  return (
    <div className="chrome" data-area={area} data-grown={isGrown || undefined} style={style}>
      <iframe
        ref={box}
        title={TITLES[area]}
        src={frame.url}
        // No "allow-same-origin": with it, the module could read the sign-in.
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        onLoad={connect}
      />
    </div>
  );
}
