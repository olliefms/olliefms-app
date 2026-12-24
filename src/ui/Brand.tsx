import { useSyncExternalStore } from "react";
import { useInstall } from "../app.js";
import { onPaint, shownColors } from "../theme/apply.js";
import { isDark } from "../theme/theme.js";

/** The install's logo, or its name when the theme has none. `on` is what it stands on. */
export function Brand({ on }: { on: "nav" | "surface" }) {
  const { theme } = useInstall();
  const { name, logo, logoDark } = theme.brand;
  const behind = useSyncExternalStore(onPaint, shownColors)[on];
  const src = isDark(behind) ? (logoDark ?? logo) : (logo ?? logoDark);
  return src ? <img className="brand" src={src} alt={name} /> : <span className="brand">{name}</span>;
}
