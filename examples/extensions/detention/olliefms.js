// A small helper that talks to the app for an extension: docs/extensions.md says how.
//
//   olliefms.onContext((context) => { … });   when it opens, and again when the record or the colors change
//   await olliefms.read("trips.get", { path: { id } });
//   olliefms.open("/trips");
globalThis.olliefms = (() => {
  const waiting = new Map();
  const listeners = [];
  let port;
  let context;
  let last = 0;
  let opened;
  const ready = new Promise((resolve) => {
    opened = resolve;
  });

  const tell = () => port.postMessage({ type: "height", height: document.documentElement.offsetHeight });

  // A browser puts off measuring a frame that is scrolled out of view, so it is told once more by hand.
  async function hand(listener, next) {
    try {
      await listener(next);
    } finally {
      tell();
    }
  }

  function take(next) {
    context = next;
    const root = document.documentElement;
    root.style.colorScheme = next.mode;
    for (const [name, color] of Object.entries(next.colors))
      root.style.setProperty(`--${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, color);
    root.style.setProperty("--radius", `${next.radius}px`);
    for (const listener of listeners) hand(listener, next);
  }

  addEventListener("message", (event) => {
    if (event.source !== parent || event.data?.type !== "olliefms" || !event.ports[0]) return;
    port = event.ports[0];
    port.onmessage = ({ data }) => {
      if (data.type === "context") take(data);
      if (data.type !== "answer") return;
      const { resolve, reject } = waiting.get(data.id) ?? {};
      waiting.delete(data.id);
      if (data.ok) resolve?.(data.value);
      else reject?.(Object.assign(new Error(data.error.message), data.error));
    };
    new ResizeObserver(tell).observe(document.documentElement);
    take(event.data);
    tell();
    opened();
  });

  return {
    onContext(listener) {
      listeners.push(listener);
      if (context) hand(listener, context);
    },
    async read(operation, input = {}) {
      await ready;
      return new Promise((resolve, reject) => {
        last += 1;
        waiting.set(last, { resolve, reject });
        port.postMessage({ type: "read", id: last, operation, input });
      });
    },
    open(path) {
      port?.postMessage({ type: "open", path });
    },
  };
})();
