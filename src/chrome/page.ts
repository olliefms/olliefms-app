// What a page says at its top, read from the page as it is drawn, so that no page has to know of the bar
// that may show it instead. The bar presses the page's own links and buttons, never something in their place.

import type { Section } from "../sections.js";

export interface PageTab {
  id: string;
  label: string;
  current: boolean;
}
export interface PageButton {
  id: string;
  label: string;
  /** The outline of its icon, on a square of 24. */
  icon: string | null;
  /** The one that most come for. */
  main: boolean;
  disabled: boolean;
}
export interface PageLine {
  title: string;
  /** The way back: the pages this one is further in than, the outermost first. */
  path: { label: string; path: string }[];
  tabs: PageTab[];
  buttons: PageButton[];
}

/** A page's own line. A record's page has a headline there instead, which stays on the page with its buttons. */
export const PLAIN = "header.top:has(> h1)";
/** The link back that a page begins with. */
export const BACK = ":is(main, .sided > div) > p:first-child:not([class]) > a:only-child";
/**
 * The buttons a bar may show and press: those that only open a page or a form. One that saves something at once
 * stays on the page, out of reach of a module.
 */
export const OPENERS = "a.button, button[data-opens]";

const wordsOf = (element: Element): string => (element.textContent ?? "").replace(/\s+/g, " ").trim();

/** Which record a page is about: its tab is called that, that and then its headline, or its headline and more. */
function recordOf(tabTitle: string, headline: string): string {
  if (tabTitle === headline || (headline && tabTitle.startsWith(`${headline}, `))) return headline;
  if (headline && tabTitle.endsWith(`, ${headline}`)) return tabTitle.slice(0, -headline.length - 2);
  return tabTitle.split(", ")[0] ?? "";
}

/** Reads the line, and which link or button each id stands for. */
export function readLine(
  main: ParentNode,
  tabTitle: string,
): { line: PageLine; tabs: Map<string, HTMLElement>; buttons: Map<string, HTMLElement> } {
  const plain = main.querySelector(PLAIN);
  const heading = plain?.querySelector("h1") ?? main.querySelector("h1");
  const alone = heading && (plain || !heading.closest("header.top"));
  const tabs = new Map<string, HTMLElement>();
  const buttons = new Map<string, HTMLElement>();
  // Its words are part of an id: a button that has become another one since isn't pressed for it.
  const keep = (into: Map<string, HTMLElement>, element: HTMLElement, label: string) => {
    const id = `${into.size}:${label}`;
    into.set(id, element);
    return id;
  };
  const back = main.querySelector(BACK);
  const line: PageLine = {
    title: alone ? wordsOf(heading) : recordOf(tabTitle, heading ? wordsOf(heading) : ""),
    path: back ? [{ label: wordsOf(back), path: back.getAttribute("href") ?? "/" }] : [],
    tabs: [...(plain?.querySelectorAll<HTMLElement>("nav.views a") ?? [])].map((link) => {
      const label = wordsOf(link);
      return { id: keep(tabs, link, label), label, current: link.getAttribute("aria-current") === "page" };
    }),
    buttons: [...(plain?.querySelectorAll<HTMLElement>(OPENERS) ?? [])].map((button) => {
      const label = wordsOf(button);
      return {
        id: keep(buttons, button, label),
        label,
        icon: button.querySelector("svg path")?.getAttribute("d") ?? null,
        main: !button.classList.contains("quiet"),
        disabled: button instanceof HTMLButtonElement && button.disabled,
      };
    }),
  };
  return { line, tabs, buttons };
}

/** The whole way to a page from its section. The page itself links only to the last step before it. */
export function trailOf(
  line: PageLine,
  section: Pick<Section, "id" | "label" | "leadsOn"> | undefined,
  pathname: string,
) {
  if (!section) return line.path;
  const start = { label: section.label, path: `/${section.id}` };
  const [first] = line.path;
  if (first)
    return first.path.startsWith(`${start.path}/`) && first.label !== start.label
      ? [start, ...line.path]
      : line.path;
  // A section's own pages are named after it or by their tab, so only what is further in needs the way back.
  // Where the section only leads on to its first page, that would be the way to a page beside this one.
  return !section.leadsOn && pathname !== start.path && !line.tabs.length && line.title !== start.label
    ? [start]
    : [];
}
