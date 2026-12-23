import { type RefObject, useEffect, useState } from "react";

/** Whether something is on the screen, or within a screen of it. */
export function useNear(at: RefObject<Element | null>) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = at.current;
    if (!el) return;
    const watch = new IntersectionObserver((seen) => setNear(seen.at(-1)?.isIntersecting ?? false), {
      root: el.closest(".viewer > .pages"),
      rootMargin: "100% 0px",
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [at]);
  return near;
}
