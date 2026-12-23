import type { OperationId } from "@olliefms/sdk";
import { type ReactNode, useEffect, useRef } from "react";
import { Navigate, NavLink, Route, Routes, useLocation } from "react-router";
import { NotFound } from "../app.js";
import { useTerminals } from "../fleet/queries.js";
import { useCan } from "../trips/queries.js";
import { Icon } from "../ui/Icon.js";
import { Company } from "./Company.js";
import { Email } from "./Email.js";
import { ModulePage, Modules } from "./Modules.js";
import { People } from "./People.js";
import { Person } from "./Person.js";
import { ProgramPage, Programs } from "./Programs.js";
import { useEmail, useModules } from "./queries.js";
import { Rules } from "./Rules.js";
import { Tablets } from "./Tablets.js";
import { Terminals } from "./Terminals.js";

interface Page {
  path: string;
  label: string;
  needs: OperationId[];
  page: ReactNode;
  /** One record of the page's list, at an address under it. */
  one?: { path: string; page: ReactNode };
  /** Says in the menu that something on the page is wrong. */
  flag?: ReactNode;
}

const PAGES: Page[] = [
  { path: "company", label: "Company", needs: ["brand.update", "brand.get"], page: <Company /> },
  {
    path: "people",
    label: "Users",
    needs: ["idp.users.list"],
    page: <People />,
    one: { path: ":id", page: <Person /> },
  },
  {
    path: "terminals",
    label: "Terminals",
    needs: ["terminals.update", "terminals.list"],
    page: <Terminals />,
    flag: <TerminalsFlag />,
  },
  { path: "tablets", label: "Truck tablets", needs: ["devices.enrol", "devices.list"], page: <Tablets /> },
  { path: "rules", label: "Fleet rules", needs: ["settings.fleet.update"], page: <Rules /> },
  { path: "email", label: "Email", needs: ["email.settings"], page: <Email />, flag: <EmailFlag /> },
  {
    path: "programs",
    label: "Integrations",
    needs: ["idp.clients.list"],
    page: <Programs />,
    one: { path: ":id", page: <ProgramPage /> },
  },
  {
    path: "modules",
    label: "Modules",
    needs: ["modules.list"],
    page: <Modules />,
    one: { path: ":name", page: <ModulePage /> },
    flag: <ModulesFlag />,
  },
];

const Flag = ({ children }: { children: string }) => (
  <span className="flag" title={children}>
    <Icon name="warn" size={16} />
    <span className="hidden">, {children}</span>
  </span>
);

function TerminalsFlag() {
  const { data } = useTerminals();
  return data && !data.some(({ archived }) => !archived) && <Flag>none yet</Flag>;
}
function EmailFlag() {
  const { data } = useEmail();
  return data && !data.available && <Flag>not set up</Flag>;
}
function ModulesFlag() {
  const wrong = useModules().data?.some(
    ({ enabled, events, connection }) => enabled && (events?.error || connection?.status === "error"),
  );
  return wrong && <Flag>stopped</Flag>;
}

/** The settings somebody may change, listed down the side, with one page showing beside them. */
export function SettingsSection() {
  const may = useCan();
  const pages = PAGES.filter(({ needs }) => needs.every(may));
  const { pathname } = useLocation();
  const menu = useRef<HTMLElement>(null);
  // On a phone the menu is one row that scrolls: the page's own name mustn't be off the end of it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for each page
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
  }, [pathname]);
  return (
    <div className="settings">
      <nav aria-label="Settings" ref={menu}>
        {pages.map(({ path, label, flag }) => (
          <NavLink key={path} to={`/settings/${path}`}>
            {label}
            {flag}
          </NavLink>
        ))}
      </nav>
      <div>
        <Routes>
          {pages[0] && <Route index element={<Navigate to={pages[0].path} replace />} />}
          {pages.map(({ path, page, one }) => (
            <Route key={path} path={path}>
              <Route index element={page} />
              {one && <Route path={one.path} element={one.page} />}
            </Route>
          ))}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </div>
    </div>
  );
}
