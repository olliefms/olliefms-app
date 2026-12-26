import type { OperationId } from "@olliefms/sdk";
import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router";
import { NotFound, useMe } from "../app.js";
import type { Me } from "../auth/session.js";
import { useTimeZone } from "../expenses/queries.js";
import { ExportPage } from "../export/Export.js";
import { seesExport } from "../export/model.js";
import { can } from "../features/model.js";
import { useFleets } from "../fleet/groups.js";
import { useTerminals } from "../fleet/queries.js";
import { useCan } from "../trips/queries.js";
import { Icon } from "../ui/Icon.js";
import { SideMenu } from "../ui/SideMenu.js";
import { ImportPage } from "../v2import/ImportPage.js";
import { importNeedsSignIn, seesImport } from "../v2import/model.js";
import { RunPage } from "../v2import/RunPage.js";
import { Appearance } from "./Appearance.js";
import { Company } from "./Company.js";
import { Email } from "./Email.js";
import { Features } from "./Features.js";
import { Fleets } from "./Fleets.js";
import { ModulePage, Modules } from "./Modules.js";
import { People } from "./People.js";
import { Person } from "./Person.js";
import { ProgramPage, Programs } from "./Programs.js";
import { useCompanySignIn, useEmail, useModules, useOffered, useSupportLooks } from "./queries.js";
import { Rules } from "./Rules.js";
import { SignOn } from "./SignOn.js";
import { SupportAccess } from "./SupportAccess.js";
import { Tablets } from "./Tablets.js";
import { Terminals } from "./Terminals.js";

interface Page {
  path: string;
  label: string;
  needs: OperationId[];
  /** Who sees it, where that isn't only who may use all of those. */
  sees?: (me: Me, offered?: readonly string[]) => boolean;
  page: ReactNode;
  /** One record of the page's list, at an address under it. */
  one?: { path: string; page: ReactNode };
  /** Says in the menu that something on the page is wrong. */
  flag?: ReactNode;
}

const PAGES: Page[] = [
  { path: "company", label: "Company", needs: ["brand.update", "brand.get"], page: <Company /> },
  { path: "appearance", label: "Appearance", needs: ["brand.update", "brand.get"], page: <Appearance /> },
  {
    path: "people",
    label: "Users",
    needs: ["idp.users.list"],
    page: <People />,
    one: { path: ":id", page: <Person /> },
  },
  {
    path: "sign-on",
    label: "Single sign-on",
    needs: ["idp.companySignIn.set", "idp.companySignIn.get"],
    page: <SignOn />,
  },
  {
    path: "terminals",
    label: "Terminals",
    needs: ["terminals.update", "terminals.list"],
    page: <Terminals />,
    flag: <TerminalsFlag />,
  },
  { path: "fleets", label: "Fleets", needs: ["fleets.update", "fleets.list"], page: <Fleets /> },
  {
    path: "tablets",
    label: "Truck tablets",
    needs: ["devices.createPairingCode", "devices.list"],
    page: <Tablets />,
  },
  {
    path: "features",
    label: "Features",
    needs: ["settings.features.update"],
    // A server from before the switches says nothing of them.
    sees: (me) => !!me.features && can(me, "settings.features.update"),
    page: <Features />,
  },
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
  {
    path: "support-access",
    label: "Support access",
    needs: ["settings.supportAccess.list"],
    page: <SupportAccess />,
  },
  {
    path: "export",
    label: "Export data",
    needs: ["export.get"],
    sees: seesExport,
    page: <ExportPage />,
    flag: <ClosingFlag />,
  },
  {
    path: "import",
    label: "Import from v2",
    needs: ["v2Import.get"],
    sees: (me, offered) => seesImport(me) || importNeedsSignIn(me, offered),
    page: <ImportPage />,
    one: { path: ":id", page: <RunPage /> },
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
  // With a time zone of its own a company can do without.
  if (useTimeZone().data?.source === "company") return null;
  return data && !data.some(({ archived }) => !archived) && <Flag>none yet</Flag>;
}
function EmailFlag() {
  const { data } = useEmail();
  return data && !data.available && <Flag>not set up</Flag>;
}
function ClosingFlag() {
  const { company } = useMe();
  return company?.closing && <Flag>account closing</Flag>;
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
  const me = useMe();
  const offered = useOffered(may("brand.update") && !seesImport(me));
  const pages = PAGES.filter(({ needs, sees }) => (sees ? sees(me, offered) : needs.every(may)));
  // Whoever runs the server installs modules. Without one there is nothing to set.
  // Where they can't be read, the page says so.
  const modules = useModules();
  // Most who run their own server never get one of these.
  const looks = useSupportLooks();
  const signOn = useCompanySignIn();
  const fleets = useFleets();
  const some = ({ data, isError }: { data?: unknown[] | undefined; isError: boolean }) =>
    data ? data.length > 0 : isError;
  const there: Record<string, boolean> = {
    modules: some(modules),
    "support-access": some(looks),
    fleets: fleets.data ? true : fleets.isError,
    "sign-on": signOn.data ? true : signOn.isError,
  };
  const listed = pages.filter(({ path }) => there[path] ?? true);
  return (
    <SideMenu
      label="Settings"
      items={listed.map(({ path, label, flag }) => ({ to: `/settings/${path}`, label, flag }))}
    >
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
    </SideMenu>
  );
}
