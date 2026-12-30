import { Link, Navigate, NavLink, Route, Routes } from "react-router";
import { NotFound, useInstall, useMe, useTitle } from "../app.js";
import { useNewerAttention } from "../attention/attention.js";
import { useFleets } from "../fleet/groups.js";
import { useTerminals } from "../fleet/queries.js";
import { money } from "../loads/model.js";
import { addDays, dayFull, dayOf } from "../time.js";
import { useCan, useHolds, useNow, useOn } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { Glyph } from "../ui/Glyph.js";
import { NeedRow } from "../ui/NeedRow.js";
import { Paged, Pager, usePages, usePiece } from "../ui/Pages.js";
import { Reading } from "../ui/Reading.js";
import { Opens } from "../ui/Sheets.js";
import { PlainTable } from "../ui/Table.js";
import { ApproveById, Pay, Run } from "./Actions.js";
import { BonusesView, DriverBonuses, ProgramPage } from "./Bonuses.js";
import { BonusFormPage } from "./BonusForm.js";
import { Deductions, DriverPage, Escrows } from "./DriverPage.js";
import { AddAdjustment, RatesForm, ScheduleForm } from "./Forms.js";
import { CompanyMinimum } from "./MinimumPay.js";
import { byPayDate, periodSays, STATUS, type Statement, scheduleSays, statementSays } from "./model.js";
import { CompanyPerDiem, DaysAway, EditTerminalPerDiem, TerminalPerDiem } from "./PerDiem.js";
import { OfferPlans, PlanPage, PlanTable } from "./Plans.js";
import { stuck } from "./perDiem.js";
import { planOf } from "./plans.js";
import {
  useAdjustments,
  useBonusPrograms,
  useOwnOnly,
  usePaidBy,
  usePayees,
  usePayPlans,
  useSchedule,
  useStatements,
} from "./queries.js";
import { RateFacts } from "./RateFacts.js";
import { AdjustmentRows, StatementRows } from "./Rows.js";
import { StatementPage } from "./StatementPage.js";

const VIEWS = {
  today: "Today",
  statements: "Statements",
  drivers: "Drivers",
  bonuses: "Bonuses",
  rates: "Rates",
};

function Views({ view }: { view: keyof typeof VIEWS }) {
  const may = useCan();
  const bonuses = useBonusPrograms();
  useTitle(view === "today" ? "Driver pay" : `Driver pay, ${VIEWS[view].toLowerCase()}`);
  return (
    <>
      <header className="top">
        <h1>Driver pay</h1>
        <div className="actions">
          <nav className="views" aria-label="Views">
            <NavLink to="/driver-pay" end>
              {VIEWS.today}
            </NavLink>
            <NavLink to="/driver-pay/statements">{VIEWS.statements}</NavLink>
            <NavLink to="/driver-pay/drivers">{VIEWS.drivers}</NavLink>
            {bonuses.data && <NavLink to="/driver-pay/bonuses">{VIEWS.bonuses}</NavLink>}
            <NavLink to="/driver-pay/rates">{VIEWS.rates}</NavLink>
          </nav>
          {view === "bonuses" && may("bonusPrograms.create") && (
            <Link className="button" to="/driver-pay/bonuses/new">
              <Glyph>Add program</Glyph>
            </Link>
          )}
          {may("settlements.run") && view !== "rates" && view !== "bonuses" && (
            <Opens main sheet={(close) => <Run close={close} />}>
              Start statements
            </Opens>
          )}
        </div>
      </header>
      {view === "today" ? (
        <Today />
      ) : view === "statements" ? (
        <Statements />
      ) : view === "drivers" ? (
        <Drivers />
      ) : view === "bonuses" ? (
        <BonusesView />
      ) : (
        <Setup />
      )}
    </>
  );
}

const SOON = 7;
const Some = () => <p className="old">Not all statements are shown.</p>;

function Today() {
  const may = useCan();
  const today = dayOf(useNow());
  const drafts = useStatements("draft");
  const approved = useStatements("approved");
  const adjustments = useAdjustments();
  const waiting = useNewerAttention("driver_pay", true)?.data ?? [];
  const bonuses = waiting.filter(({ kind }) => kind === "bonus_to_review").length;
  const { by } = usePaidBy();
  const schedule = useSchedule();
  const { payees } = usePayees();
  const names = new Map(payees.map(({ id, name }) => [id, name]));
  const unpaid = approved.data?.statements ?? [];
  for (const { driverId, driverName } of [...unpaid, ...(drafts.data?.statements ?? [])])
    names.set(driverId, driverName);
  const due = unpaid.filter(({ payDate }) => payDate <= today);
  const later = unpaid.filter(({ payDate }) => payDate > today);
  // The ones that can't be approved come first, then those to be paid soonest.
  const open = [...(drafts.data?.statements ?? [])].sort(
    (a, b) =>
      Number(stuck(b)) - Number(stuck(a)) ||
      a.payDate.localeCompare(b.payDate) ||
      a.driverName.localeCompare(b.driverName),
  );
  return (
    <div className="today half">
      <div>
        <section className="card list" aria-labelledby="needs">
          <h2 id="needs">
            {!drafts.data
              ? "Statements to review"
              : open.length
                ? `${open.length} statement${open.length === 1 ? "" : "s"} to review`
                : "No statements to review"}
          </h2>
          <Reading query={drafts} what="Statements">
            {drafts.data?.more && <Some />}
            <ul>
              {open.map((statement) => {
                const says = statementSays(statement, today);
                const waiting = stuck(statement);
                return (
                  <NeedRow
                    key={statement.id}
                    to={`/driver-pay/statements/${statement.id}`}
                    title={waiting ? `${statement.driverName}: ${says.title}` : statement.driverName}
                    tone={statement.payDate < today ? "bad" : says.tone}
                    facts={[
                      `${periodSays(statement, today)}.`,
                      !waiting && `${money(statement.netPay)} to pay ${dayFull(statement.payDate, today)}.`,
                      statement.payDate < today && "Past pay date.",
                    ]}
                  >
                    {!waiting && may("settlements.approve") && (
                      <div className="actions">
                        <Opens
                          about={` ${statement.driverName}'s statement`}
                          sheet={(close) => <ApproveById id={statement.id} close={close} />}
                        >
                          Approve
                        </Opens>
                      </div>
                    )}
                  </NeedRow>
                );
              })}
            </ul>
          </Reading>
        </section>
        {bonuses > 0 && (
          <section className="card">
            <h2>
              <Link to="/driver-pay/bonuses">
                {bonuses} bonus{bonuses === 1 ? "" : "es"} to review
              </Link>
            </h2>
          </section>
        )}
      </div>
      <div>
        <Reading query={approved} what="Statements to pay">
          {approved.data?.more && <Some />}
          <StatementRows title="Due today" statements={due} today={today} empty="No statements to pay.">
            {due.length > 0 && may("settlements.pay") && (
              <div className="actions">
                <Opens main sheet={(close) => <Pay statements={due} close={close} />}>
                  {due.length === 1 ? "Record payment" : "Record as paid"}
                </Opens>
              </div>
            )}
          </StatementRows>
          {byPayDate(later)
            .reverse()
            .map(({ day, statements }) => (
              <StatementRows
                key={day}
                day={day}
                title={`To pay ${dayFull(day, today)}`}
                statements={statements}
                today={today}
              >
                {day <= addDays(today, SOON) && may("settlements.pay") && (
                  <div className="actions">
                    <Opens
                      about={` for ${dayFull(day, today)}`}
                      sheet={(close) => <Pay statements={statements} close={close} />}
                    >
                      Record as paid
                    </Opens>
                  </div>
                )}
              </StatementRows>
            ))}
        </Reading>
        {schedule.data === null && (
          <section className="card">
            <h2>No pay schedule</h2>
            <p>
              Required to create statements. <Link to="/driver-pay/rates">Set a schedule</Link> for the
              company{by === "plans" ? " or each pay plan" : by === "terminals" ? " or each terminal" : ""}.
            </p>
          </section>
        )}
        <Reading query={adjustments} what="Adjustments">
          <AdjustmentRows
            adjustments={adjustments.data?.adjustments ?? []}
            more={adjustments.data?.more}
            today={today}
            names={names}
            empty={may("payAdjustments.create") ? "None pending." : undefined}
          >
            {may("payAdjustments.create") && (
              <div className="actions">
                <Opens sheet={(close) => <AddAdjustment close={close} />}>Add adjustment</Opens>
              </div>
            )}
          </AdjustmentRows>
        </Reading>
      </div>
    </div>
  );
}

/** Statements, the newest first, under the days they are paid. */
function Statements({ own = false }: { own?: boolean }) {
  const { client } = useInstall().session;
  const today = dayOf(useNow());
  const { params, set } = useAsked();
  const { payees } = usePayees();
  const asked = params.get("status") ?? "";
  const status = asked in STATUS ? (asked as Statement["status"]) : undefined;
  const driverId = own ? "" : (params.get("driver") ?? "");
  const pages = usePages({
    queryKey: ["settlements", "pages", status ?? "", driverId],
    read: (paging, options) =>
      client.settlements.list(
        {
          ...(status ? { status } : {}),
          ...(driverId ? { driverId } : {}),
          ...paging,
        },
        options,
      ),
  });
  const statements = pages.rows;
  return (
    <>
      {!own && (
        <search className="filters">
          <label className="field">
            Driver
            <select value={driverId} onChange={(e) => set("driver", e.target.value)}>
              <option value="">All</option>
              {payees.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Status
            <select value={status ?? ""} onChange={(e) => set("status", e.target.value)}>
              <option value="">Any</option>
              {Object.entries(STATUS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </search>
      )}
      <Paged list={pages} what="Statements">
        <div>
          {!statements.length && <p className="card muted">No statements found.</p>}
          {byPayDate(statements).map(({ day, statements: theirs }) => (
            <StatementRows
              key={day}
              day={day}
              title={`Pay date ${dayFull(day, today)}`}
              statements={theirs}
              today={today}
              named={!own}
              whole={pages.page === 1 && !pages.next && !pages.turning}
            />
          ))}
        </div>
      </Paged>
    </>
  );
}

function Drivers() {
  const { params, q, box } = useAsked();
  const { query, payees, everybody } = usePayees();
  const words = (params.get("q") ?? q).toLowerCase();
  const found = payees.filter(({ name }) => name.toLowerCase().includes(words));
  const list = usePiece(found);
  const plans = usePayPlans().data;
  const fleets = useFleets().data;
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="Name" {...box} />
        </label>
      </search>
      {!everybody && <p className="muted">Drivers with a statement only.</p>}
      <Reading query={query} what="Drivers">
        <section className="card list">
          <h2>Drivers ({found.length})</h2>
          {!found.length && <p className="muted">No drivers found.</p>}
          {plans?.length ? (
            <PlainTable
              title="Drivers"
              rows={list.rows}
              columns={[
                {
                  name: "Driver",
                  cell: ({ id, name }) => <Link to={`/driver-pay/drivers/${id}`}>{name}</Link>,
                },
                { name: "Pay plan", cell: (driver) => planOf(driver, fleets, plans)?.name },
              ]}
            />
          ) : (
            <ul>
              {list.rows.map(({ id, name }) => (
                <li key={id}>
                  <Link to={`/driver-pay/drivers/${id}`}>{name}</Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <Pager list={list} what="drivers" />
      </Reading>
    </>
  );
}

/** How often drivers are paid, and at what rates unless they have their own. */
function Setup() {
  const may = useCan();
  const holds = useHolds();
  const on = useOn();
  const schedule = useSchedule();
  const terminals = useTerminals();
  const plans = usePayPlans();
  const { by } = usePaidBy();
  const open = (terminals.data ?? []).filter(({ archived }) => !archived);
  return (
    <>
      {plans.isEnabled && (
        <Reading query={plans} what="Pay plans">
          {plans.data && (by === "plans" ? <PlanTable plans={plans.data} /> : <OfferPlans />)}
        </Reading>
      )}
      <Reading query={schedule} what="Pay schedule">
        <section className="card">
          <h2>Company pay schedule</h2>
          <p>{schedule.data ? `${scheduleSays(schedule.data)}.` : "Not set."}</p>
          {may("settings.paySchedule.put") && (
            <div className="actions">
              <Opens sheet={(close) => <ScheduleForm schedule={schedule.data ?? null} close={close} />}>
                {schedule.data ? "Edit" : "Set"}
              </Opens>
            </div>
          )}
        </section>
      </Reading>
      <CompanyPerDiem />
      <CompanyMinimum />
      {terminals.isEnabled && by === "terminals" && (
        <Reading query={terminals} what="Terminals">
          {!open.length && <p className="muted">No terminals.</p>}
          {open.map((terminal) => (
            <section key={terminal.id} className="card">
              <h2>{terminal.name}</h2>
              <p>{terminal.paySchedule ? `${scheduleSays(terminal.paySchedule)}.` : "Company schedule."}</p>
              {terminal.payRates && <RateFacts own={terminal.payRates} />}
              <TerminalPerDiem terminal={terminal} />
              <div className="actions">
                {on("driver_pay") && may("terminals.update") && terminal.payRates && holds("pay:write") && (
                  <Opens
                    about={` of ${terminal.name}`}
                    sheet={(close) => <RatesForm terminal={terminal} close={close} />}
                  >
                    Edit rates
                  </Opens>
                )}
                {on("driver_pay") && may("terminals.update") && holds("driver-settlements:write") && (
                  <Opens
                    about={` of ${terminal.name}`}
                    sheet={(close) => (
                      <ScheduleForm
                        schedule={terminal.paySchedule}
                        of={{ kind: "terminal", id: terminal.id, name: terminal.name }}
                        close={close}
                      />
                    )}
                  >
                    Edit schedule
                  </Opens>
                )}
                <EditTerminalPerDiem terminal={terminal} />
              </div>
            </section>
          ))}
        </Reading>
      )}
    </>
  );
}

/** What a driver sees: their own statements, what is taken off them, and what is held for them. */
function Mine() {
  const { driverProfileId, displayName } = useMe();
  useTitle("Your pay");
  const me = { id: driverProfileId ?? "", name: displayName };
  return (
    <>
      <header className="top">
        <h1>Your pay</h1>
      </header>
      {driverProfileId ? (
        <div className="trip">
          <div>
            <Statements own />
            <DriverBonuses driver={me} />
            <DaysAway driver={me} />
          </div>
          <div>
            <Deductions driver={me} />
            <Escrows driver={me} />
          </div>
        </div>
      ) : (
        <p className="muted">Your account isn't linked to a driver. Ask your office to link it.</p>
      )}
    </>
  );
}

export function PaySection() {
  const own = useOwnOnly();
  return (
    <Routes>
      <Route index element={own ? <Mine /> : <Views view="today" />} />
      <Route path="statements/:id" element={<StatementPage />} />
      {/* A notice leads to the driver's page, which for a driver is their own pay. */}
      {own && <Route path="drivers/:id" element={<Navigate to="/driver-pay" replace />} />}
      {!own && (
        <>
          <Route path="statements" element={<Views view="statements" />} />
          <Route path="drivers" element={<Views view="drivers" />} />
          <Route path="drivers/:id" element={<DriverPage />} />
          <Route path="bonuses" element={<Views view="bonuses" />} />
          <Route path="bonuses/new" element={<BonusFormPage />} />
          <Route path="bonuses/:id" element={<ProgramPage />} />
          <Route path="bonuses/:id/edit" element={<BonusFormPage />} />
          <Route path="plans/:id" element={<PlanPage />} />
          <Route path="rates" element={<Views view="rates" />} />
        </>
      )}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
