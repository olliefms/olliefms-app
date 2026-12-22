import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { useLocation } from "react-router";

type Make = (close: () => void) => ReactNode;
const Show = createContext<(make: Make) => void>(() => {});

/** Opens a sheet that stays when the row it was opened from goes, as rows do when others settle them. */
export const useSheets = () => useContext(Show);

export function Sheets({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ make: Make; key: number }>();
  const { pathname } = useLocation();
  const close = useCallback(() => setOpen(undefined), []);
  const show = useCallback((make: Make) => setOpen({ make, key: Date.now() }), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another page has no use for this one's sheet
  useEffect(close, [pathname]);
  return (
    <Show value={show}>
      {children}
      {open && <div key={open.key}>{open.make(close)}</div>}
    </Show>
  );
}
