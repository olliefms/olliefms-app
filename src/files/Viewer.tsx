import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { plain } from "../problem.js";
import { Glyph } from "../ui/Glyph.js";
import { useDialog } from "../ui/Sheet.js";
import { type Look, Pdf } from "./Pdf.js";
import { ending, kindOf, type Part, useSave } from "./save.js";
import { LETTER, type Size, shownSize, ZOOMS } from "./size.js";
import { useNear } from "./useNear.js";

/** A file over the page: a PDF's pages, or photos, one under another. */
export function Viewer({ title, parts, close }: { title: string; parts: Part[]; close: () => void }) {
  const { dialog, title: heading } = useDialog();
  const pages = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const [level, setLevel] = useState(ZOOMS.indexOf(1));
  const [turn, setTurn] = useState(0);
  const { busy, problem, save } = useSave();
  // Read once, for looking and for saving: the server notes each time a page of a document is read.
  const read = useRef(new Map<Part, Promise<Blob>>());
  const get = (part: Part) => {
    const had = read.current.get(part);
    if (had) return had;
    const file = part.get().then((sent) => sent.blob());
    read.current.set(part, file);
    file.catch(() => read.current.delete(part));
    return file;
  };
  useEffect(() => {
    const el = pages.current;
    if (!el) return;
    // The arrow keys scroll from the start.
    el.focus({ preventScroll: true });
    const watch = new ResizeObserver(() => setRoom(el.clientWidth - 2 * MARGIN));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // What was in the middle stays there when the pages grow or shrink.
  const middle = useRef({ x: 0.5, y: 0 });
  const zoom = ZOOMS[level] ?? 1;
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are what change the pages' size
  useLayoutEffect(() => {
    const el = pages.current;
    if (!el) return;
    el.scrollLeft = middle.current.x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTop = middle.current.y * el.scrollHeight - (middle.current.y ? el.clientHeight / 2 : 0);
  }, [zoom, room, turn]);
  const scrolled = () => {
    const el = pages.current;
    if (!el) return;
    middle.current = {
      x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      y: el.scrollTop ? (el.scrollTop + el.clientHeight / 2) / el.scrollHeight : 0,
    };
  };
  const tool = (words: string, act: () => void, off = false) => (
    // Not disabled: the keyboard's place would go with it.
    <button type="button" className="button quiet" aria-disabled={off} onClick={() => off || act()}>
      <Glyph>{words}</Glyph>
    </button>
  );
  const look = { room, zoom, turn };
  const pressed = useRef<EventTarget>(null);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes it for the keyboard
    <dialog
      ref={dialog}
      className="viewer"
      aria-labelledby={heading}
      onClose={close}
      onPointerDown={(e) => {
        pressed.current = e.target;
      }}
      // Beside the viewer, that is, and not where a drag that marked some words happened to end.
      onClick={(e) => e.target === e.currentTarget && pressed.current === e.target && close()}
    >
      <header>
        <h2 id={heading}>{title}</h2>
        <div className="actions">
          <span role="status" className="hidden">
            {zoom * 100}%
          </span>
          {tool("Zoom out", () => setLevel(level - 1), level === 0)}
          {tool("Zoom in", () => setLevel(level + 1), level === ZOOMS.length - 1)}
          {tool("Rotate", () => setTurn((turn + 90) % 360))}
          {tool(
            "Download",
            () => save(parts.map((part) => ({ name: part.name, get: () => get(part) }))),
            busy,
          )}
          {tool("Close", close)}
        </div>
      </header>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, and the keyboard has to reach it */}
      <section ref={pages} className="pages" aria-labelledby={heading} tabIndex={0} onScroll={scrolled}>
        {room > 0 &&
          parts.map((part, i) => (
            <div key={part.name} className="part">
              {parts.length > 1 && (
                <p>
                  Page {i + 1} of {parts.length}{" "}
                  <button
                    type="button"
                    className="button quiet"
                    aria-disabled={busy}
                    onClick={() => busy || save([{ name: part.name, get: () => get(part) }])}
                  >
                    <Glyph>Download</Glyph>
                    <span className="hidden"> page {i + 1}</span>
                  </button>
                </p>
              )}
              <Shown
                get={() => get(part)}
                label={parts.length > 1 ? `${title}, page ${i + 1}` : title}
                look={look}
              />
            </div>
          ))}
      </section>
    </dialog>
  );
}
const MARGIN = 12;

function Shown({ get, label, look }: { get: () => Promise<Blob>; label: string; look: Look }) {
  const box = useRef<HTMLDivElement>(null);
  const near = useNear(box);
  const [blob, setBlob] = useState<Blob>();
  const [failed, setFailed] = useState<{ words: string; again?: boolean }>();
  const wanted = near && !blob && !failed;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once it is wanted, not each time it is drawn
  useEffect(() => {
    if (!wanted) return;
    let gone = false;
    get().then(
      (blob) => !gone && setBlob(blob),
      (e) => !gone && setFailed({ words: plain(e, "Couldn't open it."), again: true }),
    );
    return () => {
      gone = true;
    };
  }, [wanted]);
  const kind = kindOf(blob?.type ?? null);
  // As tall as a page while it is on its way, or every page would seem close and be asked for at once.
  let inside: ReactNode = (
    <div className="leaf" style={shownSize(LETTER, 0, look.room, look.zoom)}>
      <p className="muted">Loading…</p>
    </div>
  );
  if (failed)
    inside = (
      <div className="card" role="alert">
        <p>{failed.words}</p>
        {failed.again && (
          <button type="button" className="button quiet" onClick={() => setFailed(undefined)}>
            Try again
          </button>
        )}
      </div>
    );
  else if (blob && kind === "application/pdf")
    inside = (
      <Pdf
        blob={blob}
        label={label}
        look={look}
        failed={(words, again = false) => setFailed({ words, again })}
      />
    );
  else if (blob)
    inside = (
      <Photo
        blob={blob}
        near={near}
        label={label}
        look={look}
        failed={() => {
          const type = ending(kind);
          setFailed({
            words: `This browser can't show ${type === "bin" ? "this file" : `${type.toUpperCase()} files`}. Download it to open it.`,
          });
        }}
      />
    );
  return <div ref={box}>{inside}</div>;
}

function Photo(props: { blob: Blob; near: boolean; label: string; look: Look; failed: () => void }) {
  const { blob, near, label, look, failed } = props;
  const [url, setUrl] = useState<string>();
  const [own, setOwn] = useState<Size>();
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    setUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  const box = shownSize(own ?? LETTER, own ? look.turn : 0, look.room, look.zoom);
  const across = own && (look.turn % 180 ? box.height : box.width);
  return (
    <div className="leaf" style={box}>
      {url && near && (
        <img
          src={url}
          alt={label}
          style={
            across ? { width: across, transform: `translate(-50%, -50%) rotate(${look.turn}deg)` } : undefined
          }
          onLoad={(e) => {
            const { naturalWidth, naturalHeight } = e.currentTarget;
            if (naturalWidth && naturalHeight) setOwn({ width: naturalWidth, height: naturalHeight });
            else failed();
          }}
          onError={failed}
        />
      )}
    </div>
  );
}
