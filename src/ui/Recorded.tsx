import { createContext, type ReactNode, useContext } from "react";
import { recorded } from "../time.js";

const Zones = createContext<readonly string[]>([]);

/** A page that also gives times on other clocks, such as those of a trip's stops. */
export const Clocks = ({ zones, children }: { zones: readonly string[]; children: ReactNode }) => (
  <Zones value={zones}>{children}</Zones>
);

/** When something was recorded, on the reader's clock. Its zone is named beside times on another clock. */
export const Recorded = ({ at, now }: { at: string; now?: number }) => (
  <time dateTime={at}>{recorded(at, useContext(Zones), now)}</time>
);
