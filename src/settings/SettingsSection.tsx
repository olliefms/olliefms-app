import type { OperationId } from "@olliefms/sdk";
import type { ReactNode } from "react";
import { Link, Route, Routes } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { useTerminals } from "../fleet/queries.js";
import { useCan } from "../trips/queries.js";
import { Company } from "./Company.js";
import { Email } from "./Email.js";
import { ModulePage, Modules } from "./Modules.js";
import { People } from "./People.js";
import { Person } from "./Person.js";
import { ProgramPage, Programs } from "./Programs.js";
import {
  useAccounts,
  useCompany,
  useDevices,
  useEmail,
  useMessages,
  useModules,
  usePrograms,
  useRules,
} from "./queries.js";
import { Rules } from "./Rules.js";
import { Tablets } from "./Tablets.js";
import { Terminals } from "./Terminals.js";

const PAGES: { path: string; needs: OperationId[]; page: ReactNode }[] = [
  { path: "company", needs: ["brand.update", "brand.get"], page: <Company /> },
  { path: "people", needs: ["idp.users.list"], page: <People /> },
  { path: "people/:id", needs: ["idp.users.list"], page: <Person /> },
  { path: "terminals", needs: ["terminals.update", "terminals.list"], page: <Terminals /> },
  { path: "tablets", needs: ["devices.enrol", "devices.list"], page: <Tablets /> },
  { path: "rules", needs: ["settings.fleet.update"], page: <Rules /> },
  { path: "email", needs: ["email.settings"], page: <Email /> },
  { path: "programs", needs: ["idp.clients.list"], page: <Programs /> },
  { path: "programs/:id", needs: ["idp.clients.list"], page: <ProgramPage /> },
  { path: "modules", needs: ["modules.list"], page: <Modules /> },
  { path: "modules/:name", needs: ["modules.list"], page: <ModulePage /> },
];

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Row(props: { to: string; title: string; about: string; now?: string; wrong?: string }) {
  return (
    <li className="load">
      <span>
        <Link to={`/settings/${props.to}`}>
          <strong>{props.title}</strong>
        </Link>
        <span className="muted">{props.about}</span>
      </span>
      <span className="muted">{props.now}</span>
      <span className="late">{props.wrong}</span>
      <span />
    </li>
  );
}

/** What there is to set, how it is set now, and what is wrong with it. */
function All() {
  const may = useCan();
  useTitle("Settings");
  return (
    <>
      <h1>Settings</h1>
      <section className="card list settings" aria-label="Settings">
        <ul>
          {may("brand.update") && <CompanyRow />}
          {may("idp.users.list") && <PeopleRow />}
          {may("terminals.update") && may("terminals.list") && <TerminalsRow />}
          {may("devices.enrol") && may("devices.list") && <TabletsRow />}
          {may("settings.fleet.update") && <RulesRow />}
          {may("email.settings") && <EmailRow />}
          {may("idp.clients.list") && <ProgramsRow />}
          {may("modules.list") && <ModulesRow />}
        </ul>
      </section>
      <p className="muted">
        Your own name, and how the app looks on this device, are under <Link to="/account">your account</Link>
        .
      </p>
    </>
  );
}

function CompanyRow() {
  const { data } = useCompany();
  return (
    <Row to="company" title="Company" about="Your name and logo, as customers see them" now={data?.name} />
  );
}
function PeopleRow() {
  const active = useAccounts().data?.filter(({ status }) => status === "active");
  return (
    <Row
      to="people"
      title="People"
      about="Who can sign in, and what they can do"
      now={active && count(active.length, "person", "people")}
    />
  );
}
function TerminalsRow() {
  const open = useTerminals().data?.filter(({ archived }) => !archived);
  return (
    <Row
      to="terminals"
      title="Terminals"
      about="Where drivers and equipment are based, and the fleet's clock"
      now={open?.length ? count(open.length, "terminal") : undefined}
      wrong={open && !open.length ? "None yet, so the fleet's days go by UTC" : undefined}
    />
  );
}
function TabletsRow() {
  const working = useDevices().data?.filter(({ status }) => status !== "revoked");
  return (
    <Row
      to="tablets"
      title="Truck tablets"
      about="The tablets in your trucks"
      now={working && count(working.length, "tablet")}
    />
  );
}
function RulesRow() {
  const rules = useRules().data;
  const own = rules?.filter((rule) => rule.own !== null).length;
  return (
    <Row
      to="rules"
      title="How the fleet is run"
      about="Arrivals, warnings, hours of service and maintenance"
      now={
        own === undefined
          ? undefined
          : own
            ? `${own} of ${rules?.length} are your choice`
            : "As your server has it"
      }
    />
  );
}
function EmailRow() {
  const email = useEmail().data;
  const failed = useMessages("failed").data?.pages[0];
  const some = failed?.items.length ?? 0;
  return (
    <Row
      to="email"
      title="Email"
      about="How invoices, statements and tracking links go out"
      now={email?.available ? (email.sendsAs.address ?? undefined) : undefined}
      wrong={
        email && !email.available
          ? "Not set up, so nothing can be emailed"
          : some
            ? `${some}${failed?.nextCursor ? " or more" : ""} failed lately`
            : undefined
      }
    />
  );
}

function ProgramsRow() {
  const programs = usePrograms().data?.filter(({ status }) => status === "enabled");
  return (
    <Row
      to="programs"
      title="Connected programs"
      about="Other software that works with your records"
      now={programs && count(programs.length, "program")}
    />
  );
}
function ModulesRow() {
  const modules = useModules().data;
  const on = modules?.filter(({ enabled }) => enabled);
  const wrong = on?.filter(({ events, connection }) => events?.error || connection?.status === "error");
  return (
    <Row
      to="modules"
      title="Modules"
      about="Additions to your server, such as a link to other accounting software"
      now={modules && (modules.length ? `${on?.length} of ${modules.length} on` : "None installed")}
      wrong={wrong?.length ? `${count(wrong.length, "module")} stopped` : undefined}
    />
  );
}

export function SettingsSection() {
  const may = useCan();
  return (
    <Routes>
      <Route index element={<All />} />
      {PAGES.filter(({ needs }) => needs.every(may)).map(({ path, page }) => (
        <Route key={path} path={path} element={page} />
      ))}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
