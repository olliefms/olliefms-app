import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { Link, NavLink, Route, Routes } from "react-router";
import { NotFound, useInstall, useMe, useTitle } from "../app.js";
import { useTerminals } from "../fleet/queries.js";
import { money } from "../loads/model.js";
import { addDays, dayFull, dayOf } from "../time.js";
import { useCan, useHolds, useNow } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { NeedRow } from "../ui/NeedRow.js";
import { Reading } from "../ui/Reading.js";
import { Opens } from "../ui/Sheets.js";
import { ApproveById, Pay, Run } from "./Actions.js";
import { Deductions, DriverPage, Escrows, RateFacts } from "./DriverPage.js";
import { AddAdjustment, RatesForm, ScheduleForm } from "./Forms.js";
import { byPayDate, periodSays, STATUS, type Statement, scheduleSays, statementSays } from "./model.js";
import { useAdjustments, useOwnOnly, usePayees, useSchedule, useStatements } from "./queries.js";
import { AdjustmentRows, StatementRows } from "./Rows.js";
import { StatementPage } from "./StatementPage.js";

const VIEWS = { today: "Today", statements: "Statements", drivers: "Drivers", rates: "Rates" };

function Views({ view }: { view: keyof typeof VIEWS }) {
  const may = useCan();
  useTitle(view === "today" ? "Driver pay" : `Driver pay, ${VIEWS[view].toLowerCase()}`);
  return (
    <>
      <header className="top">
        <h1>Driver pay</h1>
        <div className="actions">
          <nav className="views" aria-label="What to look at">
            <NavLink to="/driver-pay" end>
              {VIEWS.today}
            </NavLink>
            <NavLink to="/driver-pay/statements">{VIEWS.statements}</NavLink>
            <NavLink to="/driver-pay/drivers">{VIEWS.drivers}</NavLink>
            <NavLink to="/driver-pay/rates">{VIEWS.rates}</NavLink>
          </nav>
          {may("settlements.run") && view !== "rates" && (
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
      ) : (
        <Setup />
      )}
    </>
  );
}

const SOON = 7;
const Some = () => <p className="old">There are more statements than this page can show.</p>;

function Today() {
  const may = useCan();
  const today = dayOf(useNow());
  const drafts = useStatements("draft");
  const approved = useStatements("approved");
  const adjustments = useAdjustments();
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
      Number(b.incompleteTripIds.length > 0) - Number(a.incompleteTripIds.length > 0) ||
      a.payDate.localeCompare(b.payDate) ||
      a.driverName.localeCompare(b.driverName),
  );
  return (
    <div className="today half">
      <div>
        <section className="card list" aria-labelledby="needs">
          <h2 id="needs">
            {!drafts.data
              ? "Statements to check"
              : open.length
                ? `${open.length} statement${open.length === 1 ? "" : "s"} to check`
                : "No statement needs checking"}
          </h2>
          <Reading query={drafts} what="Statements">
            {drafts.data?.more && <Some />}
            <ul>
              {open.map((statement) => {
                const says = statementSays(statement, today);
                const stuck = statement.incompleteTripIds.length > 0;
                return (
                  <NeedRow
                    key={statement.id}
                    to={`/driver-pay/statements/${statement.id}`}
                    title={stuck ? `${statement.driverName}: ${says.title}` : statement.driverName}
                    tone={statement.payDate < today ? "bad" : says.tone}
                    facts={[
                      `${periodSays(statement, today)}.`,
                      !stuck && `${money(statement.netPay)} to pay ${dayFull(statement.payDate, today)}.`,
                      statement.payDate < today && "Its pay date has passed.",
                    ]}
                  >
                    {!stuck && may("settlements.approve") && (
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
      </div>
      <div>
        <Reading query={approved} what="Statements to pay">
          {approved.data?.more && <Some />}
          <StatementRows
            title="To pay today"
            statements={due}
            today={today}
            empty="Nothing approved is due to be paid."
          >
            {due.length > 0 && may("settlements.pay") && (
              <div className="actions">
                <Opens main sheet={(close) => <Pay statements={due} close={close} />}>
                  {due.length === 1 ? "Record its payment" : "Record as paid"}
                </Opens>
              </div>
            )}
          </StatementRows>
          {byPayDate(later)
            .reverse()
            .map(({ day, statements }) => (
              <StatementRows
                key={day}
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
            <h2>No pay schedule is set</h2>
            <p>
              Statements need one to know which days they cover. <Link to="/driver-pay/rates">Set one</Link>,
              for the company or for each terminal.
            </p>
          </section>
        )}
        <Reading query={adjustments} what="Adjustments">
          <AdjustmentRows
            adjustments={adjustments.data?.adjustments ?? []}
            more={adjustments.data?.more}
            today={today}
            names={names}
            empty={may("payAdjustments.create") ? "None wait for a statement." : undefined}
          >
            {may("payAdjustments.create") && (
              <div className="actions">
                <Opens sheet={(close) => <AddAdjustment close={close} />}>Add an adjustment</Opens>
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
  const pages = useInfiniteQuery({
    queryKey: ["settlements", "pages", status ?? "", driverId],
    initialPageParam: "",
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam, signal }) =>
      client.settlements.list(
        {
          limit: 50,
          ...(status ? { status } : {}),
          ...(driverId ? { driverId } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
  const statements = pages.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      {!own && (
        <search className="filters">
          <label className="field">
            Driver
            <select value={driverId} onChange={(e) => set("driver", e.target.value)}>
              <option value="">Everybody</option>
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
      <Reading query={pages} what="Statements">
        {!statements.length && <p className="muted">There are no such statements.</p>}
        {byPayDate(statements).map(({ day, statements: theirs }) => (
          <StatementRows
            key={day}
            title={`Pay date ${dayFull(day, today)}`}
            statements={theirs}
            today={today}
            named={!own}
            whole={!pages.hasNextPage}
          />
        ))}
        {pages.hasNextPage && (
          <button
            type="button"
            className="button quiet"
            disabled={pages.isFetchingNextPage}
            onClick={() => pages.fetchNextPage()}
          >
            {pages.isFetchingNextPage ? "Reading…" : "Show more"}
          </button>
        )}
      </Reading>
    </>
  );
}

function Drivers() {
  const { params, q, box } = useAsked();
  const { query, payees, everybody } = usePayees();
  const words = (params.get("q") ?? q).toLowerCase();
  const found = payees.filter(({ name }) => name.toLowerCase().includes(words));
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="Name" {...box} />
        </label>
      </search>
      {!everybody && <p className="muted">These are the drivers with a statement.</p>}
      <Reading query={query} what="Drivers">
        <section className="card list">
          <h2>Drivers ({found.length})</h2>
          {!found.length && <p className="muted">There are no such drivers.</p>}
          <ul>
            {found.map(({ id, name }) => (
              <li key={id}>
                <Link to={`/driver-pay/drivers/${id}`}>{name}</Link>
              </li>
            ))}
          </ul>
        </section>
      </Reading>
    </>
  );
}

/** How often drivers are paid, and at what rates unless they have their own. */
function Setup() {
  const may = useCan();
  const holds = useHolds();
  const schedule = useSchedule();
  const terminals = useTerminals();
  const open = (terminals.data ?? []).filter(({ archived }) => !archived);
  return (
    <>
      <Reading query={schedule} what="Pay schedule">
        <section className="card">
          <h2>The company's pay schedule</h2>
          <p>{schedule.data ? `${scheduleSays(schedule.data)}.` : "None is set."}</p>
          {may("settings.paySchedule.put") && (
            <div className="actions">
              <Opens sheet={(close) => <ScheduleForm schedule={schedule.data ?? null} close={close} />}>
                {schedule.data ? "Change it" : "Set it"}
              </Opens>
            </div>
          )}
        </section>
      </Reading>
      {terminals.isEnabled && (
        <Reading query={terminals} what="Terminals">
          {!open.length && (
            <p className="muted">
              Rates and schedules can also be kept for each terminal. There are no terminals yet.
            </p>
          )}
          {open.map((terminal) => (
            <section key={terminal.id} className="card">
              <h2>{terminal.name}</h2>
              <p>
                {terminal.paySchedule
                  ? `${scheduleSays(terminal.paySchedule)}.`
                  : "Paid on the company's schedule."}
              </p>
              {terminal.payRates && <RateFacts own={terminal.payRates} />}
              {may("terminals.update") && (
                <div className="actions">
                  {terminal.payRates && holds("pay:write") && (
                    <Opens
                      about={` of ${terminal.name}`}
                      sheet={(close) => <RatesForm terminal={terminal} close={close} />}
                    >
                      Change rates
                    </Opens>
                  )}
                  {holds("driver-settlements:write") && (
                    <Opens
                      about={` of ${terminal.name}`}
                      sheet={(close) => (
                        <ScheduleForm schedule={terminal.paySchedule} terminal={terminal} close={close} />
                      )}
                    >
                      Change schedule
                    </Opens>
                  )}
                </div>
              )}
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
          </div>
          <div>
            <Deductions driver={me} />
            <Escrows driver={me} />
          </div>
        </div>
      ) : (
        <p className="muted">
          Your sign-in isn't linked to a driver yet, so there are no statements to show. Ask your office to
          link it.
        </p>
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
      {!own && (
        <>
          <Route path="statements" element={<Views view="statements" />} />
          <Route path="drivers" element={<Views view="drivers" />} />
          <Route path="drivers/:id" element={<DriverPage />} />
          <Route path="rates" element={<Views view="rates" />} />
        </>
      )}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
