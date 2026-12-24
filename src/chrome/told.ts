import { OllieApiError } from "@olliefms/sdk";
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

/** Everything a chrome module is told. It is only what the app's own bars and menu show the same
 *  person, and the list of their other apps. */
export function useTold(props: {
  me: Me;
  sections: Section[];
  added: Extension[];
  /** How many things wait in a section. */
  countOf: (section: Section) => number;
  unread: number | null;
  line: PageLine;
  phone: boolean;
  /** Any part of it is on the screen. */
  drawn: boolean;
}): Omit<Told, "area"> {
  const { me, sections, added, countOf, unread, line, phone, drawn } = props;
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

  // It changes only when they sign in again.
  const apps = useQuery({
    queryKey: ["apps"],
    enabled: drawn,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      try {
        return await session.client.me.apps();
      } catch (e) {
        // A server from before there were such lists, or one whose people sign in elsewhere.
        if (e instanceof OllieApiError && (e.status === 404 || e.status === 403)) return { apps: null };
        throw e;
      }
    },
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
    ...(apps === undefined ? {} : { apps }),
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
