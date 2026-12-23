import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { openPdf, PDFDocumentProxy, PDFPageProxy } from "./pdf.js";
import { LETTER, type Size, sharpness, shownSize } from "./size.js";
import { useNear } from "./useNear.js";

type Tools = typeof import("./pdf.js");
export interface Look {
  room: number;
  zoom: number;
  turn: number;
}

/** A PDF's pages, each drawn only while it is on the screen or close to it. */
export function Pdf(props: {
  blob: Blob;
  label: string;
  look: Look;
  failed: (words: string, again?: boolean) => void;
}) {
  const { blob, label, look, failed } = props;
  const [open, setOpen] = useState<{ tools: Tools; pdf: PDFDocumentProxy; size: Size }>();
  const tell = useRef(failed);
  useLayoutEffect(() => {
    tell.current = failed;
  });
  useEffect(() => {
    let gone = false;
    let task: Awaited<ReturnType<typeof openPdf>> | undefined;
    (async () => {
      let tools: Tools | undefined;
      try {
        tools = await import("./pdf.js");
        task = await tools.openPdf(blob);
        if (gone) return void task.destroy();
        const pdf = await task.promise;
        const size = sizeOf(await pdf.getPage(1));
        if (!gone) setOpen({ tools, pdf, size });
      } catch (e) {
        if (gone) return;
        if (tools?.locked(e)) tell.current("This PDF needs a password. Download it to open it.");
        else if (tools?.damaged(e)) tell.current("This PDF can't be shown. The file may be damaged.");
        // The viewer's own files didn't come: no connection, or a newer version of the app replaced them.
        else tell.current("The viewer couldn't load. Try again, or reload the page.", true);
      }
    })();
    return () => {
      gone = true;
      task?.destroy();
    };
  }, [blob]);
  if (!open)
    return (
      <div className="leaf" style={shownSize(LETTER, 0, look.room, look.zoom)}>
        <p className="muted">Loading…</p>
      </div>
    );
  const { pdf, tools, size } = open;
  return Array.from({ length: pdf.numPages }, (_, i) => (
    <Page
      // biome-ignore lint/suspicious/noArrayIndexKey: a page is its number
      key={i}
      pdf={pdf}
      tools={tools}
      number={i + 1}
      guess={size}
      look={look}
      label={pdf.numPages > 1 ? `${label}, page ${i + 1}` : label}
    />
  ));
}

const sizeOf = (page: PDFPageProxy): Size => {
  const { width, height } = page.getViewport({ scale: 1 });
  return { width, height };
};

function Page(props: {
  pdf: PDFDocumentProxy;
  tools: Tools;
  number: number;
  guess: Size;
  look: Look;
  label: string;
}) {
  const { pdf, tools, number, guess, look, label } = props;
  const leaf = useRef<HTMLDivElement>(null);
  const drawn = useRef<HTMLDivElement>(null);
  const near = useNear(leaf);
  const [page, setPage] = useState<PDFPageProxy>();
  const [failed, setFailed] = useState(false);
  const { width, height } = shownSize(page ? sizeOf(page) : guess, look.turn, look.room, look.zoom);
  useEffect(() => {
    if (!near || page) return;
    let gone = false;
    pdf.getPage(number).then(
      (page) => !gone && setPage(page),
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
    };
  }, [near, page, pdf, number]);
  useEffect(() => {
    const at = drawn.current;
    if (!at || !page) return;
    if (!near) {
      // Phones have little memory for pages nobody is looking at. Safari frees a canvas once it is empty.
      for (const canvas of at.querySelectorAll("canvas")) canvas.width = canvas.height = 0;
      at.replaceChildren();
      page.cleanup();
      return;
    }
    const rotation = (page.rotate + look.turn) % 360;
    const scale = width / page.getViewport({ scale: 1, rotation }).width;
    const viewport = page.getViewport({ scale, rotation });
    const sharp = sharpness({ width, height }, window.devicePixelRatio);
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(width * sharp);
    canvas.height = Math.floor(height * sharp);
    const words = document.createElement("div");
    words.className = "textLayer";
    words.style.setProperty("--total-scale-factor", String(scale));
    let gone = false;
    const drawing = page.render({
      canvas,
      viewport,
      ...(sharp === 1 ? {} : { transform: [sharp, 0, 0, sharp, 0, 0] }),
    });
    const text = new tools.TextLayer({
      textContentSource: page.streamTextContent(),
      container: words,
      viewport,
    });
    // The words over the picture can be read aloud, selected and copied. A scan has none.
    text.render().catch(() => {});
    drawing.promise.then(
      // The page as it was stays until the new one is ready, so zooming doesn't blink.
      () => !gone && at.replaceChildren(canvas, words),
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
      drawing.cancel();
      text.cancel();
    };
  }, [near, page, tools, look.turn, width, height]);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a page isn't a set of form fields
    <div ref={leaf} className="leaf" style={{ width, height }} role="group" aria-label={label}>
      <div ref={drawn} />
      {failed && <p className="muted">This page can't be shown.</p>}
    </div>
  );
}
