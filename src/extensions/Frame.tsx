import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useNavigate, useParams } from "react-router";
import { NotFound, useInstall, useMe, useOnline, useTitle } from "../app.js";
import { onPaint, shownColors, shownMode } from "../theme/apply.js";
import { COLORS } from "../theme/theme.js";
import { here } from "../time.js";
import { answers, type Context, type Spent } from "./bridge.js";
import { type Extension, extensionsFor } from "./extensions.js";

/** How long one may take to say something before a person is told that it didn't open. */
const PATIENCE = 15_000;
const spending = new Map<string, Spent>();
const spentBy = (id: string) => {
  const spent = spending.get(id) ?? { running: 0, lately: [] };
  spending.set(id, spent);
  return spent;
};

/** The widgets that this install has for a trip or a load. */
export function Widgets({ kind, id, changed }: { kind: "trip" | "load"; id: string; changed?: string }) {
  const { extensions = [] } = useInstall();
  return extensionsFor(extensions, kind, useMe()).map((one) => (
    <section key={one.id} className="card widget" aria-labelledby={`widget-${one.id}`}>
      <h2 id={`widget-${one.id}`}>{one.name}</h2>
      <Frame key={id} extension={one} kind={kind} id={id} {...(changed ? { changed } : {})} />
    </section>
  ));
}

/** A page of the menu that is an extension. */
export function ExtensionPage() {
  const { id } = useParams();
  const { extensions = [] } = useInstall();
  const found = extensionsFor(extensions, "menu", useMe()).find((one) => one.id === id);
  return found ? <Page key={found.id} extension={found} /> : <NotFound />;
}

function Page({ extension }: { extension: Extension }) {
  useTitle(extension.name);
  return (
    <>
      <h1>{extension.name}</h1>
      <Frame extension={extension} />
    </>
  );
}

function Frame(props: { extension: Extension; kind?: "trip" | "load"; id?: string; changed?: string }) {
  const { extension, kind, id, changed } = props;
  const { theme, session } = useInstall();
  const online = useOnline();
  const go = useNavigate();
  const mode = useSyncExternalStore(onPaint, shownMode);
  const colors = useSyncExternalStore(onPaint, shownColors);
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort>(undefined);
  const [state, setState] = useState<"opening" | "open" | "silent">("opening");
  const [height, setHeight] = useState<number>();
  const [tries, setTries] = useState(0);

  const context: Context = {
    version: 1,
    place: kind ?? "menu",
    record: kind && id ? { kind, id } : null,
    timeZone: here,
    mode,
    colors: Object.fromEntries(COLORS.map((name) => [name, colors[name]])),
    radius: theme.radius,
  };
  const latest = useRef(context);
  latest.current = context;
  // biome-ignore lint/correctness/useExhaustiveDependencies: said again when any of these changes
  useEffect(() => port.current?.postMessage({ type: "context", ...latest.current }), [colors, changed]);
  useEffect(() => () => port.current?.close(), []);
  useEffect(() => {
    if (state !== "opening" || !online) return;
    const timer = setTimeout(() => setState("silent"), PATIENCE);
    return () => clearTimeout(timer);
  }, [state, online]);

  const connect = () => {
    const page = frame.current?.contentWindow;
    if (!page) return;
    port.current?.close();
    const { port1, port2 } = new MessageChannel();
    port.current = port1;
    const answer = answers(
      {
        extension,
        call: (operation, input) => session.client.transport.call(operation, input as never),
        height: setHeight,
        // Only for somebody who is in it, and never past a form that is open.
        open: (path) => {
          if (document.activeElement === frame.current && !document.querySelector("dialog[open]")) go(path);
        },
        heard: () => setState("open"),
        spent: spentBy(extension.id),
      },
      (message) => port1.postMessage(message),
    );
    port1.onmessage = ({ data }) => void answer(data);
    // A sealed page has no address of its own to name here. It is the only one to get the port, and what is
    // said is only what page it is on and how the app looks.
    page.postMessage({ type: "olliefms", ...latest.current }, "*", [port2]);
  };

  if (!online && state !== "open") return <p className="muted">Needs a connection.</p>;
  if (state === "silent")
    return (
      <div className="problem" role="alert">
        <p>{extension.name} didn't open.</p>
        <button
          type="button"
          className="button quiet"
          onClick={() => {
            setTries(tries + 1);
            setState("opening");
          }}
        >
          Try again
        </button>
      </div>
    );
  return (
    <iframe
      key={tries}
      ref={frame}
      className={kind ? "extension" : "extension whole"}
      title={extension.name}
      src={extension.url}
      // No "allow-same-origin": with it, one on the app's own address could read the sign-in.
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      height={height}
      onLoad={connect}
    />
  );
}
