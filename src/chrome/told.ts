import { useQuery } from "@tanstack/react-query";
import { useMemo, useSyncExternalStore } from "react";
import { useLocation } from "react-router";
import { useInstall } from "../app.js";
import type { Me } from "../auth/session.js";
import type { Extension } from "../extensions/extensions.js";
import { barOf, menuOf, type Section } from "../sections.js";
import { onPaint, shownColors, shownMode } from "../theme/apply.js";
import { COLORS } from "../theme/theme.js";
import { here } from "../time.js";
import { type IconName, outline } from "../ui/Icon.js";
import type { MenuLink, Told } from "./bridge.js";
import type { PageLine } from "./page.js";

/** Everything a chrome module is told. It is only what the app's own bars and menu show the same person. */
export function useTold(props: {
  me: Me;
  sections: Section[];
  added: Extension[];
  /** How many things wait in a section. */
  countOf: (section: Section) => number;
  unread: number | null;
  line: PageLine;
  phone: boolean;
}): Omit<Told, "area"> {
  const { me, sections, added, countOf, unread, line, phone } = props;
  const { theme, chrome, session } = useInstall();
  const { pathname } = useLocation();
  const mode = useSyncExternalStore(onPaint, shownMode);
  const shown = useSyncExternalStore(onPaint, shownColors);
  const colors = useMemo(
    () =>
      Object.fromEntries(
        [...COLORS, "button" as const, "onButton" as const].map((name) => [name, shown[name]]),
      ),
    [shown],
  );

  // It changes only when they sign in again. A server that has no such list says no, which comes to the same.
  const apps = useQuery({
    queryKey: ["apps"],
    enabled: !!chrome,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: () => session.client.me.apps(),
  }).data?.apps;

  const { groups, apart } = menuOf(sections);
  const onBar = barOf(sections);
  const link = (path: string, label: string, icon: IconName, count = 0, bar = false): MenuLink => ({
    path,
    label,
    icon: outline(icon),
    count,
    current: pathname === path || pathname.startsWith(`${path}/`),
    bar,
  });
  const ofSection = (section: Section) =>
    link(`/${section.id}`, section.label, section.icon, countOf(section), onBar.includes(section));
  const menu: Told["menu"] = groups.map(({ name, sections }) => ({
    name: name ?? null,
    links: sections.map(ofSection),
  }));
  if (added.length)
    menu.push({ name: "Add-ons", links: added.map(({ id, name }) => link(`/x/${id}`, name, "plug")) });
  menu.push({
    name: null,
    links: [
      ...(unread === null ? [] : [link("/notifications", "Notifications", "bell", unread)]),
      ...apart.map(ofSection),
      link("/account", "Your account", "person"),
      link("/about", "About", "info"),
    ],
  });

  const section = sections.find(({ id }) => pathname === `/${id}` || pathname.startsWith(`/${id}/`));
  return {
    version: 1,
    phone,
    app: { name: theme.brand.name },
    apps: apps ?? null,
    person: { name: me.displayName, unread },
    // A section's own pages are named after it or by their tab, so only what is further in needs the way back.
    page: {
      ...line,
      path: line.path.length
        ? line.path
        : section && pathname !== `/${section.id}` && !line.tabs.length && line.title !== section.label
          ? [{ label: section.label, path: `/${section.id}` }]
          : [],
    },
    menu,
    timeZone: here,
    mode,
    colors,
    radius: theme.radius,
    settings: chrome?.settings ?? {},
  };
}
