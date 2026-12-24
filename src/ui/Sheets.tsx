import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { useLocation } from "react-router";
import { useOnline } from "../app.js";
import { useTerminals } from "../fleet/queries.js";
import { Glyph } from "./Glyph.js";

type Make = (close: () => void) => ReactNode;
const Show = createContext<(make: Make) => void>(() => {});

/** Opens a sheet that stays when the row it was opened from goes, as rows do when others settle them. */
export const useSheets = () => useContext(Show);

const View = createContext<(make: Make) => void>(() => {});
/** Opens a file over the page, or over the sheet that lists it, which stays as it was. */
export const useView = () => useContext(View);

export function Sheets({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ make: Make; key: number }>();
  const [viewed, setViewed] = useState<{ make: Make; key: number }>();
  const { pathname } = useLocation();
  // A form starts from today, and whose today that is comes with the terminals. Asked for here, it is
  // nearly always known before anybody opens one.
  const { isLoading } = useTerminals();
  const close = useCallback(() => setOpen(undefined), []);
  const put = useCallback(() => setViewed(undefined), []);
  const show = useCallback((make: Make) => setOpen({ make, key: Date.now() }), []);
  const view = useCallback((make: Make) => setViewed({ make, key: Date.now() }), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another page has no use for this one's sheet
  useEffect(() => {
    close();
    put();
  }, [pathname]);
  return (
    <Show value={show}>
      <View value={view}>
        {children}
        {open && !isLoading && <div key={open.key}>{open.make(close)}</div>}
        {viewed && <div key={viewed.key}>{viewed.make(put)}</div>}
      </View>
    </Show>
  );
}

/** A button that opens a sheet. */
export function Opens(props: {
  children: ReactNode;
  sheet: (close: () => void) => ReactNode;
  main?: boolean;
  /** What it is about, for whoever hears the button without seeing what is beside it. */
  about?: string;
}) {
  const online = useOnline();
  const show = useSheets();
  return (
    <button
      type="button"
      // A chrome module may press it: src/chrome/page.ts.
      data-opens
      className={`button${props.main ? "" : " quiet"}`}
      disabled={!online}
      onClick={() => show(props.sheet)}
    >
      <Glyph>{props.children}</Glyph>
      {props.about && <span className="hidden">{props.about.replace(/^(?!,)/, " ")}</span>}
    </button>
  );
}
