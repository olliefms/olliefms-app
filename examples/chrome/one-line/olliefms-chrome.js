// A small helper that talks to the app for a chrome module: docs/chrome.md says how. Copy and change it freely.
//
//   olliefms.onContext((context) => { … });   when it opens, and again when anything in it changes
//   olliefms.open("/trips");
//   const { groups } = await olliefms.search("houston");
globalThis.olliefms = (() => {
  const PAUSE = 250;
  const waiting = new Map();
  const listeners = { context: [], shrunk: [], slash: [] };
  let port;
  let context;
  let last = 0;
  let typing;
  let opened;
  const ready = new Promise((resolve) => {
    opened = resolve;
  });
  const tell = (message) => port?.postMessage(message);
  const call = (listeners, value) => {
    for (const listener of listeners) listener(value);
  };

  function take(next) {
    context = next;
    const root = document.documentElement;
    root.style.colorScheme = next.mode;
    for (const [name, color] of Object.entries(next.colors))
      root.style.setProperty(`--${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, color);
    root.style.setProperty("--radius", `${next.radius}px`);
    root.toggleAttribute("data-phone", next.phone);
    call(listeners.context, next);
  }

  async function wear({ family, files }) {
    for (const { data, weight, style } of files) {
      const face = new FontFace(family, data, { weight, style });
      document.fonts.add(await face.load());
    }
    document.documentElement.style.setProperty("--font", `"${family}"`);
  }

  function hear({ data }) {
    if (data.type === "ping") tell({ type: "pong" });
    else if (data.type === "context") take(data);
    else if (data.type === "font") wear(data);
    else if (data.type === "shrunk" || data.type === "slash") call(listeners[data.type]);
    else if (data.type === "answer") {
      const { resolve, reject } = waiting.get(data.id) ?? {};
      waiting.delete(data.id);
      if (data.ok) resolve?.(data.value);
      else reject?.(Object.assign(new Error(data.error.message), data.error));
    }
  }

  addEventListener("message", (event) => {
    if (event.source !== parent || event.data?.type !== "olliefms" || !event.ports[0]) return;
    port = event.ports[0];
    port.onmessage = hear;
    take(event.data);
    tell({ type: "ready" });
    opened();
  });

  async function ask(message) {
    await ready;
    return new Promise((resolve, reject) => {
      last += 1;
      waiting.set(last, { resolve, reject });
      tell({ ...message, id: last });
    });
  }

  return {
    onContext(listener) {
      listeners.context.push(listener);
      if (context) listener(context);
    },
    /** The app has put the frame back to its own size. */
    onShrunk: (listener) => listeners.shrunk.push(listener),
    /** "/" was typed in the app, and the keyboard is in this frame now. */
    onSlash: (listener) => listeners.slash.push(listener),
    open: (path) => tell({ type: "open", path }),
    tab: (id) => tell({ type: "tab", id }),
    press: (id) => tell({ type: "press", id }),
    link: (url) => tell({ type: "link", url }),
    signOut: () => tell({ type: "sign-out" }),
    /** Reaches over the page, for something that drops down, or goes back. */
    grow: (open) => tell({ type: "grow", open }),
    read: (operation, input = {}) => ask({ type: "read", operation, input }),
    /** Asks once the typing pauses. A search that a later one replaces is refused as "replaced". */
    search(q) {
      typing?.();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          typing = undefined;
          ask({ type: "search", q }).then(resolve, reject);
        }, PAUSE);
        typing = () => {
          clearTimeout(timer);
          reject(Object.assign(new Error("A later search took its place"), { code: "replaced" }));
        };
      });
    },
  };
})();
