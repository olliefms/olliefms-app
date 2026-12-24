import { reach } from "@olliefms/sdk";
import { type CSSProperties, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { useInstall, useOnline } from "../app.js";
import { useCounts } from "../attention/attention.js";
import type { Me } from "../auth/session.js";
import { AREAS, type Area } from "../chrome/chrome.js";
import { ChromeFrame } from "../chrome/Frame.js";
import { keepStandard, usePhone, useStandard } from "../chrome/layout.js";
import { useTold } from "../chrome/told.js";
import { useLine } from "../chrome/useLine.js";
import { closesSoon, closingSays } from "../export/model.js";
import { type Extension, extensionsFor } from "../extensions/extensions.js";
import { can } from "../features/model.js";
import { Arrived, Stopped } from "../notices/Banners.js";
import { useUnread } from "../notices/queries.js";
import { barOf, menuOf, type Section } from "../sections.js";
import { Brand } from "../ui/Brand.js";
import { Tips } from "../ui/Glyph.js";
import { Icon } from "../ui/Icon.js";
import { Said } from "../ui/Said.js";
import { Sheets } from "../ui/Sheets.js";

/** Whether the menu is only icons, in this browser. */
const MENU_KEY = "olliefms.menu";

/** The frame round every signed-in page: the menu, and on a phone a bar along the bottom. */
export function Shell(props: {
  me: Me;
  sections: Section[];
  stale: boolean;
  retry: () => void;
  children: ReactNode;
}) {
  const { me, sections, stale, retry, children } = props;
  const { theme, extensions = [], chrome } = useInstall();
  const added = extensionsFor(extensions, "menu", me);
  const online = useOnline();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const main = useRef<HTMLElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const before = useRef("/");

  // A new page starts at its top, with the keyboard and screen reader on it.
  useEffect(() => {
    setOpen(false);
    // Opening the app, or its first redirect to a section, leaves the keyboard at the top.
    if (before.current !== "/" && before.current !== pathname) {
      main.current?.focus({ preventScroll: true });
      scrollTo(0, 0);
    }
    before.current = pathname;
  }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      more.current?.focus();
    };
    addEventListener("keydown", close);
    return () => removeEventListener("keydown", close);
  }, [open]);

  // A wheel turned over a number box would change the number, where all that was meant was to scroll.
  useEffect(() => {
    const leave = () => {
      const box = document.activeElement;
      if (box instanceof HTMLInputElement && box.type === "number") box.blur();
    };
    addEventListener("wheel", leave, { capture: true, passive: true });
    return () => removeEventListener("wheel", leave, { capture: true });
  }, []);

  const [small, setSmall] = useState(() => localStorage.getItem(MENU_KEY) === "small");
  const resize = () => {
    localStorage.setItem(MENU_KEY, small ? "full" : "small");
    setSmall(!small);
  };

  const counts = useCounts();
  const countOf = (section: Section) => {
    // A driver's page is about the trip they are on, and has no list for a number to count.
    const own = section.id === "trips" && reach(me, "trips.list") === "own";
    return own ? 0 : (counts.get(section.id) ?? 0);
  };
  const link = (section: Section) => {
    return (
      <NavLink key={section.id} to={`/${section.id}`} onClick={() => setOpen(false)}>
        <Icon name={section.icon} />
        <span className="name">{section.label}</span>
        <Count of={countOf(section)} />
      </NavLink>
    );
  };
  const extra = ({ id, name }: Extension) => (
    <NavLink key={`x/${id}`} to={`/x/${id}`} onClick={() => setOpen(false)}>
      <Icon name="plug" />
      <span className="name">{name}</span>
    </NavLink>
  );
  const sees = can(me, "notifications.list");
  const { data: unread } = useUnread(me);
  const { groups, apart } = menuOf(sections);
  // Along the top there is room beside the account for no more than its own.
  const top = theme.navigation === "top";
  /** The menu's groups, leaving out what the bar already has. */
  const grouped = (shown: (section: Section) => boolean) => {
    const parts: { name?: string; links: ReactNode[] }[] = groups.map(({ name, sections }) => ({
      name,
      links: sections.filter(shown).map(link),
    }));
    const headed = parts.some(({ name }) => name);
    if (headed) parts.push({ name: "Add-ons", links: added.map(extra) });
    else parts[0]?.links.push(...added.map(extra));
    return parts
      .filter(({ links }) => links.length)
      .map(({ name, links }) =>
        name ? (
          // biome-ignore lint/a11y/useSemanticElements: a fieldset is for a form
          <div key={name} className="group" role="group" aria-label={name}>
            <p className="header" aria-hidden="true">
              {name}
            </p>
            {links}
          </div>
        ) : (
          <div key="all" className="group">
            {links}
          </div>
        ),
      );
  };
  const own = (shown: (section: Section) => boolean) => (
    <>
      {sees && (
        <NavLink to="/notifications" onClick={() => setOpen(false)}>
          <Icon name="bell" />
          <span className="name">Notifications</span>
          <Count of={unread?.count ?? 0} words="unread" />
        </NavLink>
      )}
      {apart.filter(shown).map(link)}
      <NavLink to="/account" onClick={() => setOpen(false)}>
        <Icon name="person" />
        <span className="name">{me.displayName}</span>
      </NavLink>
      <NavLink to="/about" onClick={() => setOpen(false)}>
        <Icon name="info" />
        <span className="name">About</span>
      </NavLink>
    </>
  );
  const onBar = barOf(sections);
  const inMore = sections.filter((section) => !onBar.includes(section));

  const phone = usePhone();
  const standard = useStandard();
  const [failed, setFailed] = useState<"connected" | "offline">();
  const fail = useCallback(() => setFailed(navigator.onLine ? "connected" : "offline"), []);
  // Another module, or another version of it, gets its own chance.
  // biome-ignore lint/correctness/useExhaustiveDependencies: it is the change that counts
  useEffect(() => setFailed(undefined), [chrome]);
  useEffect(() => {
    if (online) setFailed((was) => (was === "offline" ? undefined : was));
  }, [online]);
  // What is open stays when the connection goes. Without one, none can be opened.
  const used = useRef(false);
  const uses = !!chrome && !standard && !failed && (online || used.current);
  used.current = uses;
  const area = (name: Area) => {
    // The menu is a computer's, and the bar along the bottom a phone's.
    if (!uses || (name === "menu" && phone) || (name === "bottom" && !phone)) return undefined;
    return chrome.areas[name];
  };
  const takes = area("line")?.[phone ? "phoneTakes" : "takes"];
  /** How much of the screen a module's bars have, for what sticks beside them. */
  const height = (name: Area) => area(name)?.[phone ? "phoneSize" : "size"] ?? 0;
  const sizes = {
    "--top": `${height("top")}px`,
    "--bars": `${height("top") + height("line")}px`,
    ...(chrome ? { "--foot": "36px" } : {}),
    "--bottom": `${area("bottom")?.phoneSize ?? 0}px`,
  };
  const { line, element } = useLine(main, uses, theme.brand.name);
  const told = useTold({
    me,
    sections,
    added,
    countOf,
    unread: sees ? (unread?.count ?? 0) : null,
    line,
    phone,
    drawn: AREAS.some((name) => area(name)),
  });
  const drawn = (name: Area) => {
    const frame = area(name);
    return (
      chrome &&
      frame && (
        <ChromeFrame
          // A frame that goes on to another page would come back to the first one with the Back button.
          key={`${name} ${chrome.at}`}
          chrome={chrome}
          area={name}
          frame={frame}
          me={me}
          sections={sections}
          told={told}
          element={element}
          fail={fail}
        />
      )
    );
  };

  return (
    <div
      className="shell"
      data-navigation={area("menu") ? "side" : theme.navigation}
      data-menu={area("menu") ? "module" : small ? "small" : "full"}
      data-top={!!area("top") || undefined}
      data-bottom={!!area("bottom") || undefined}
      data-line={takes ? ["title", ...takes].join(" ") : undefined}
      style={sizes as CSSProperties}
    >
      <a className="skip" href="#main">
        Skip to content
      </a>
      {drawn("top")}
      {drawn("menu") || (
        <header className="menu">
          <div className="head">
            <Link to="/" className="home">
              <Brand on="nav" />
            </Link>
            <button type="button" className="resize" onClick={resize}>
              <Icon name="panel" />
              <span className="name">{small ? "Expand menu" : "Collapse menu"}</span>
            </button>
          </div>
          <nav aria-label="Sections">{[grouped(() => true), top && apart.map(link)]}</nav>
          <nav aria-label="Account and app" className="own">
            {own(() => !top)}
          </nav>
        </header>
      )}
      <div className="page">
        {drawn("line")}
        {(!online || stale) && (
          <div className="banner" role="status">
            <span>{online ? "Can't reach the server." : "You're offline."} Changes can't be saved.</span>
            <button type="button" className="button quiet" onClick={retry}>
              Try again
            </button>
          </div>
        )}
        {me.company && closesSoon(me.company) && pathname !== "/settings/export" && (
          <div className="banner" role="status">
            <span>{closingSays(me.company)}</span>
            <Link to="/settings/export">Export data</Link>
          </div>
        )}
        {chrome && failed === "connected" && !standard && can(me, "brand.update") && (
          <div className="banner" role="status">
            <span>{chrome.name} didn't open. The standard layout is shown.</span>
            <button type="button" className="button quiet" onClick={() => setFailed(undefined)}>
              Try again
            </button>
          </div>
        )}
        <Stopped />
        <div className="sayings">
          <Arrived />
          <Said />
        </div>
        <Tips />
        <main id="main" ref={main} tabIndex={-1}>
          <Sheets>{children}</Sheets>
        </main>
        {/* Always the app's own: the way to About, and out of a layout that doesn't work. */}
        {chrome && (
          <footer className="foot">
            <Link to="/about">About</Link>
            {(uses || online) && (
              <button
                type="button"
                onClick={() => {
                  keepStandard(uses);
                  setFailed(undefined);
                }}
              >
                {uses ? "Use the standard layout" : "Use the custom layout"}
              </button>
            )}
          </footer>
        )}
      </div>
      {drawn("bottom") || (
        <nav className="bar" aria-label="Main sections">
          {onBar.map(link)}
          <button
            type="button"
            ref={more}
            aria-expanded={open}
            aria-controls="more"
            onClick={() => setOpen((was) => !was)}
          >
            <Icon name="more" />
            <span>More</span>
            <Count
              of={inMore.reduce((sum, section) => sum + (counts.get(section.id) ?? 0), unread?.count ?? 0)}
            />
          </button>
        </nav>
      )}
      {open && !area("bottom") && (
        <>
          <button
            type="button"
            className="scrim"
            tabIndex={-1}
            aria-label="Close menu"
            onClick={() => setOpen(false)}
          />
          <nav id="more" className="more" aria-label="More">
            {grouped((section) => inMore.includes(section))}
            <div className="group own">{own((section) => inMore.includes(section))}</div>
          </nav>
        </>
      )}
    </div>
  );
}

const Count = ({ of, words = "to look at" }: { of: number; words?: string }) =>
  of > 0 && (
    <b className="count">
      {of > 99 ? "99+" : of}
      <span className="hidden"> {words}</span>
    </b>
  );
