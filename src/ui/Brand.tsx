import { useSyncExternalStore } from "react";
import { useInstall } from "../app.js";
import { onPaint, shownMode } from "../theme/apply.js";
import { isDark } from "../theme/theme.js";

/** The install's logo, or its name when the theme has none. `on` is what it stands on. */
export function Brand({ on }: { on: "nav" | "background" }) {
  const { theme } = useInstall();
  const { name, logo, logoDark } = theme.brand;
  const behind = theme.colors[useSyncExternalStore(onPaint, shownMode)]?.[on];
  const src = behind && isDark(behind) ? (logoDark ?? logo) : (logo ?? logoDark);
  return src ? <img className="brand" src={src} alt={name} /> : <span className="brand">{name}</span>;
}
