import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { type PageLine, readLine } from "./page.js";

const NONE: PageLine = { title: "", path: [], tabs: [], buttons: [] };

/** The page's own title, tabs and buttons as they are now, for a bar that shows them in its place. */
export function useLine(main: RefObject<HTMLElement | null>, on: boolean, appName: string) {
  const [line, setLine] = useState(NONE);
  const read = useCallback(() => {
    const end = ` · ${appName}`;
    const title = document.title.endsWith(end) ? document.title.slice(0, -end.length) : "";
    return readLine(main.current ?? document.createElement("main"), title);
  }, [main, appName]);
  const was = useRef("");
  useEffect(() => {
    if (!on) return;
    let due = 0;
    const look = () => {
      due = 0;
      const { line } = read();
      // Between two pages there is a moment without either.
      if (!line.title) return;
      const now = JSON.stringify(line);
      if (now === was.current) return;
      was.current = now;
      setLine(line);
    };
    const later = () => {
      due ||= window.setTimeout(look, 30);
    };
    const watch = new MutationObserver(later);
    if (main.current)
      watch.observe(main.current, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["aria-current", "disabled", "class"],
      });
    watch.observe(document.head, { subtree: true, childList: true, characterData: true });
    look();
    return () => {
      watch.disconnect();
      clearTimeout(due);
    };
  }, [on, main, read]);
  const element = useCallback((of: "tabs" | "buttons", id: string) => read()[of].get(id), [read]);
  return { line, element };
}
