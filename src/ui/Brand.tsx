import { useState, useSyncExternalStore } from "react";
import { useInstall } from "../app.js";
import { onPaint, shownColors } from "../theme/apply.js";
import { isDark, type Theme } from "../theme/theme.js";

/** The logo made for this color behind it, or the one there is. */
export const logoOn = ({ logo, logoDark }: Theme["brand"], behind: string) =>
  isDark(behind) ? (logoDark ?? logo) : (logo ?? logoDark);

/** The theme's logo, or its name when it has none or it can't be had. `on` is what it stands on. */
export function Brand({ on }: { on: "nav" | "surface" }) {
  const { theme } = useInstall();
  const [failed, setFailed] = useState<string>();
  const behind = useSyncExternalStore(onPaint, shownColors)[on];
  const { name } = theme.brand;
  const src = logoOn(theme.brand, behind);
  return src && src !== failed ? (
    <img className="brand" src={src} alt={name} onError={() => setFailed(src)} />
  ) : (
    <span className="brand">{name}</span>
  );
}
