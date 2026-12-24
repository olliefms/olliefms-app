import { type ReactNode, useEffect, useRef } from "react";
import { Link, useLocation } from "react-router";

export interface SideItem {
  to: string;
  label: string;
  /** Its address begins those of the other pages, so only the very same one is its own. */
  end?: boolean;
  /** Says in the menu that something on the page is wrong. */
  flag?: ReactNode;
}

/** The item a page belongs to: the one whose address its own begins with, and of several the longest. */
export function itemFor(items: SideItem[], pathname: string): SideItem | undefined {
  return items
    .filter(({ to, end }) => pathname === to || (!end && pathname.startsWith(`${to}/`)))
    .sort((a, b) => b.to.length - a.to.length)[0];
}

/** A section's pages listed down the side, with one showing beside them. On a phone they are a row above it. */
export function SideMenu(props: { label: string; items: SideItem[]; children: ReactNode }) {
  const { label, items, children } = props;
  const { pathname } = useLocation();
  const current = itemFor(items, pathname.replace(/\/+$/, ""));
  const menu = useRef<HTMLElement>(null);
  // On a phone the menu is one row that scrolls: the page's own name mustn't be off the end of it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for each page, and when the list grows
  useEffect(() => {
    const row = menu.current;
    if (!row) return;
    const show = () => {
      const here = row.querySelector<HTMLElement>('[aria-current="page"]');
      if (here) row.scrollLeft = here.offsetLeft - (row.clientWidth - here.offsetWidth) / 2;
    };
    // The names get wider when their font arrives, and when one is flagged.
    const watch = new ResizeObserver(show);
    for (const link of row.children) watch.observe(link);
    return () => watch.disconnect();
  }, [pathname, items.length]);
  return (
    <div className="sided">
      <nav aria-label={label} ref={menu}>
        {items.map((item) => (
          <Link key={item.to} to={item.to} aria-current={item === current ? "page" : undefined}>
            {item.label}
            {item.flag}
          </Link>
        ))}
      </nav>
      <div>{children}</div>
    </div>
  );
}
