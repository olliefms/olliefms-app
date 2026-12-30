import type { Query } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { useInstall, useOnline } from "../app.js";
import { useFleetClock, useNames } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { addDays, clock, dayFull } from "../time.js";
import { useCan, useEvery } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { DayBox } from "../ui/DayBox.js";
import { Glyph } from "../ui/Glyph.js";
import { Paged, Pager, usePages, usePiece } from "../ui/Pages.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Opens } from "../ui/Sheets.js";
import { type Column, listed, Say, Table } from "../ui/Table.js";
import { AccountSheet } from "./AccountPage.js";
import { useReady } from "./Book.js";
import { DisputeSheet, Settle, TollSheet } from "./Change.js";
import {
  type Account,
  BY,
  type By,
  charges,
  FLAGS,
  heldSays,
  holds,
  leftSays,
  plazaSays,
  readBy,
  type Toll,
  tollSays,
  unitOf,
} from "./model.js";
import { useAccounts, useTollSave } from "./queries.js";
import { TripName } from "./TripName.js";

type View = "open" | "all" | "totals" | "accounts";

/** Tolls plaza by plaza: what waits, all of them, what they come to, and who bills them. */
export function Tolls({ view }: { view: View }) {
  const accounts = useAccounts();
  if (accounts.data === null) return <p className="muted">Your server doesn't have tolls by plaza yet.</p>;
  return (
    <>
      <nav className="views below" aria-label="Tolls">
        <NavLink to="/expenses/tolls" end>
          To do
        </NavLink>
        <NavLink to="/expenses/tolls/all">All tolls</NavLink>
        <NavLink to="/expenses/tolls/totals">Totals</NavLink>
        <NavLink to="/expenses/tolls/accounts">Accounts</NavLink>
      </nav>
      <Reading query={accounts} what="Tolls">
        {view === "open" ? (
          <Open accounts={accounts.data ?? []} />
        ) : view === "all" ? (
          <All accounts={accounts.data ?? []} />
        ) : view === "totals" ? (
          <Totals accounts={accounts.data ?? []} />
        ) : (
          <Accounts accounts={accounts.data ?? []} />
        )}
      </Reading>
    </>
  );
}

/** What a list of tolls is made of. */
export function useTollColumns() {
  const { zone: fleet, today } = useFleetClock();
  const names = useNames();
  const may = useCan();
  // The day is the toll company's, so the time is on its clock too.
  const accounts = useAccounts().data;
  const zoneOf = (id: string) => accounts?.find((one) => one.id === id)?.timezone ?? fleet;
  const when: Column<Toll> = {
    name: "Date",
    cell: ({ occurredOn, occurredAt, accountId }) => (
      <>
        {dayFull(occurredOn, today)}
        {occurredAt && <span className="muted"> {clock(occurredAt, zoneOf(accountId))}</span>}
      </>
    ),
  };
  const plaza: Column<Toll> = {
    name: "Plaza",
    head: true,
    cell: (toll) => (
      <>
        {plazaSays(toll)}
        {toll.agency && <span className="muted"> {toll.agency}</span>}
      </>
    ),
  };
  const vehicle: Column<Toll> = {
    name: "Vehicle",
    cell: (toll) => {
      const unit = unitOf(toll);
      const name = unit && names.get(unit.id);
      return unit && name ? may(`${unit.kind}s.get`) ? <Link to={unit.path}>{name}</Link> : name : null;
    },
  };
  const driver: Column<Toll> = { name: "Driver", cell: ({ driverId }) => driverId && names.get(driverId) };
  const read: Column<Toll> = { name: "Billed to", cell: readBy };
  const amount: Column<Toll> = { name: "Amount", amount: true, cell: ({ amount }) => money(amount) };
  return { when, plaza, vehicle, driver, read, amount };
}

const about = (toll: Toll) => ` ${plazaSays(toll)}, ${money(toll.amount)}`;

function useTolls(name: string, ask: Query<"tolls.listCharges">, local = false) {
  const { client } = useInstall().session;
  return usePages({
    queryKey: ["tolls", "charges", name, ask],
    local,
    refetchInterval: useEvery(),
    read: (paging, options) => client.tolls.listCharges({ ...ask, ...paging }, options),
  });
}

function Open({ accounts }: { accounts: Account[] }) {
  const may = useCan();
  const writes = may("tolls.updateCharge");
  const { when, plaza, vehicle, driver, read, amount } = useTollColumns();
  const unmatched = useTolls("unmatched", { status: "unmatched" }, true);
  const check = useTolls("to_check", { status: "to_check" }, true);
  const disputed = useTolls("disputed", { status: "disputed" }, true);
  const acts = (cell: Column<Toll>["cell"]): Column<Toll>[] =>
    writes ? [{ name: "Actions", acts: true, cell }] : [];
  if (!accounts.length)
    return (
      <section className="card">
        <p>
          No toll accounts yet.{" "}
          {may("tolls.createAccount") && "Add the company that bills your tolls, then load its statement."}
        </p>
        {may("tolls.createAccount") && (
          <div className="actions">
            <Opens main sheet={(close) => <AccountSheet close={close} />}>
              Add account
            </Opens>
          </div>
        )}
      </section>
    );
  const none = [unmatched, check, disputed].every(
    ({ query, count, page }) => query.data && !count && page === 1,
  );
  return (
    <>
      <Ready />
      {none && <p className="muted">Nothing to check.</p>}
      <Waits list={unmatched} title="No truck" act={may("tolls.match") && <Rematch />}>
        <Table
          title="No truck"
          empty="None."
          rows={unmatched.rows}
          columns={[
            when,
            plaza,
            read,
            amount,
            ...acts((toll) => (
              <Opens about={about(toll)} sheet={(close) => <TollSheet toll={toll} close={close} />}>
                Set truck
              </Opens>
            )),
          ]}
        />
      </Waits>
      <Waits list={check} title="To check">
        <Table
          title="To check"
          empty="None."
          rows={check.rows}
          columns={[
            when,
            plaza,
            {
              name: "Reason",
              cell: ({ flags = [] }) =>
                listed(
                  flags.map((flag) => (
                    <span key={flag} className="say tone-watch" title={FLAGS[flag].about}>
                      {FLAGS[flag].label}
                    </span>
                  )),
                ),
            },
            vehicle,
            driver,
            read,
            amount,
            ...acts((toll) => (
              <div className="actions">
                <Settle toll={toll} words="Approve" done="Approved." />
                <Opens about={about(toll)} sheet={(close) => <DisputeSheet toll={toll} close={close} />}>
                  Dispute
                </Opens>
                <Opens about={about(toll)} sheet={(close) => <TollSheet toll={toll} close={close} />}>
                  Edit
                </Opens>
              </div>
            )),
          ]}
        />
      </Waits>
      <Waits list={disputed} title="Disputed">
        <Table
          title="Disputed"
          empty="None."
          rows={disputed.rows}
          columns={[
            when,
            plaza,
            { name: "Note", cell: ({ reviewNote }) => reviewNote },
            vehicle,
            amount,
            ...acts((toll) => (
              <div className="actions">
                {!toll.expenseId && <Settle toll={toll} words="Mark settled" done="Settled." />}
                <Opens about={about(toll)} sheet={(close) => <TollSheet toll={toll} close={close} />}>
                  Edit
                </Opens>
              </div>
            )),
          ]}
        />
      </Waits>
    </>
  );
}

/** One of the lists that wait. With nothing in it, it doesn't show. */
function Waits(props: {
  list: ReturnType<typeof useTolls>;
  title: string;
  act?: ReactNode;
  children: ReactNode;
}) {
  const { list, title, act, children } = props;
  if (list.query.data && !list.count && list.page === 1) return null;
  return (
    <section className="toll-list">
      <header className="top">
        <h2>
          {title}
          {!!list.total && ` (${list.total.toLocaleString("en-US")})`}
        </h2>
        {act && <div className="actions">{act}</div>}
      </header>
      <Paged list={list} what={title}>
        {children}
      </Paged>
    </section>
  );
}

/** After a plate or a truck number was put right in Equipment, tolls find their truck only when asked. */
function Rematch() {
  const { client } = useInstall().session;
  const online = useOnline();
  const save = useTollSave((_: null, idempotencyKey) => client.tolls.match({}, { idempotencyKey }));
  return (
    <button
      type="button"
      className="button quiet"
      disabled={!online || save.isPending}
      onClick={() =>
        save.mutate(null, {
          onSuccess: ({ unmatched }) =>
            say(
              unmatched
                ? `Matched again. ${charges(unmatched)} without a truck.`
                : "Every toll has its truck.",
            ),
          onError: (e) => say(e.message, true),
        })
      }
    >
      <Glyph>Match again</Glyph>
    </button>
  );
}

/** What can become expenses now. */
function Ready() {
  const ready = useReady({});
  const may = useCan();
  if (!may("tolls.book")) return null;
  const { groups = [], amount = 0, left } = ready.data ?? {};
  const count = groups.reduce((sum, group) => sum + group.charges, 0);
  return (
    <Reading query={ready} what="Ready tolls">
      <section className="card toll-ready">
        <p>
          {count ? (
            <>
              <strong>{money(amount)}</strong> ready: {charges(count)} for {groups.length} expense
              {groups.length === 1 ? "" : "s"}.
            </>
          ) : (
            "No tolls ready for expenses."
          )}
          {!count && !!left?.credits && ` ${leftSays({ ...left, unmatched: 0, toCheck: 0, disputed: 0 })}.`}
        </p>
        {count > 0 && (
          <Link className="button" to="/expenses/tolls/book">
            Create expenses
          </Link>
        )}
      </section>
    </Reading>
  );
}

const STATES = {
  open: "Not in an expense",
  unmatched: "No truck",
  to_check: "To check",
  disputed: "Disputed",
  booked: "In an expense",
};
const OF = ["truck", "trailer", "driver", "trip", "import"] as const;

function All({ accounts }: { accounts: Account[] }) {
  const names = useNames();
  const may = useCan();
  const { params, q, set, box } = useAsked();
  const { when, plaza, vehicle, driver, read, amount } = useTollColumns();
  const asked = params.get("status") ?? "";
  const status = asked in STATES ? (asked as keyof typeof STATES) : undefined;
  const accountId = accounts.find(({ id }) => id === params.get("account"))?.id;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const of = OF.find((name) => params.get(name));
  const ofId = (of && params.get(of)) ?? "";
  const list = useTolls("all", {
    ...(q ? { q } : {}),
    ...(status ? { status } : {}),
    ...(accountId ? { accountId } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(of ? { [`${of}Id`]: ofId } : {}),
  });
  const writes = may("tolls.updateCharge");
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="Plaza, agency, transponder or plate" {...box} />
        </label>
        <label className="field">
          Status
          <select value={status ?? ""} onChange={(e) => set("status", e.target.value)}>
            <option value="">Any</option>
            {Object.entries(STATES).map(([value, words]) => (
              <option key={value} value={value}>
                {words}
              </option>
            ))}
          </select>
        </label>
        {accounts.length > 1 && <AccountBox accounts={accounts} value={accountId} set={set} />}
        <DayBox label="From" value={from} max={to} onChange={(day) => set("from", day)} />
        <DayBox label="To" value={to} min={from} onChange={(day) => set("to", day)} />
      </search>
      {of && (
        <p>
          Filtered by{" "}
          {of === "import" ? (
            "one statement"
          ) : of === "trip" ? (
            <TripName id={ofId} />
          ) : (
            (names.get(ofId) ?? `one ${of}`)
          )}
          .{" "}
          <button type="button" className="button quiet" onClick={() => set(of, "")}>
            <Glyph>Show all</Glyph>
          </button>
        </p>
      )}
      {from && to && from > to && <p className="old">Start date is after end date.</p>}
      <Paged list={list} what="Tolls">
        <Table
          title="Tolls"
          empty={q || status || accountId || from || to || of ? "No tolls found." : "No tolls yet."}
          rows={list.rows}
          columns={[
            when,
            plaza,
            vehicle,
            driver,
            read,
            {
              name: "Status",
              cell: (toll) => {
                const says = <Say {...tollSays(toll)} />;
                return (
                  <>
                    {toll.expenseId ? <Link to={`/expenses/${toll.expenseId}`}>In expense</Link> : says}
                    {(holds(toll) || (!toll.review && !!toll.flags?.length)) && (
                      <span className="muted">
                        {" "}
                        {listed((toll.flags ?? []).map((flag) => FLAGS[flag].label.toLowerCase()))}
                      </span>
                    )}
                  </>
                );
              },
            },
            amount,
            {
              name: "Actions",
              acts: true,
              cell: (toll) => (
                <Opens about={about(toll)} sheet={(close) => <TollSheet toll={toll} close={close} />}>
                  {writes ? "Edit" : "View"}
                </Opens>
              ),
            },
          ]}
        />
      </Paged>
    </>
  );
}

function AccountBox(props: {
  accounts: Account[];
  value: string | undefined;
  set: (name: string, value: string) => void;
}) {
  return (
    <label className="field">
      Account
      <select value={props.value ?? ""} onChange={(e) => props.set("account", e.target.value)}>
        <option value="">Any</option>
        {props.accounts.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The longest stretch the server adds up. */
const SPAN = 400;

function Totals({ accounts }: { accounts: Account[] }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const names = useNames();
  const { params, set } = useAsked();
  const asked = params.get("by") ?? "";
  const by: By = asked in BY ? (asked as By) : "plaza";
  const from = params.get("from") ?? addDays(today, -89);
  const to = params.get("to") ?? today;
  const accountId = accounts.find(({ id }) => id === params.get("account"))?.id;
  const wrong =
    from > to ? "Start date is after end date." : addDays(from, SPAN) < to ? "Choose at most 400 days." : "";
  const query = useQuery({
    queryKey: ["tolls", "totals", from, to, by, accountId ?? ""],
    enabled: !!from && !!to && !wrong,
    refetchInterval: useEvery(),
    queryFn: ({ signal }) =>
      client.tolls.totals({ from, to, groupBy: by, ...(accountId ? { accountId } : {}) }, { signal }),
  });
  const data = query.data;
  const rows = (data?.groups ?? []).map((group, i) => ({ ...group, id: String(i) }));
  const list = usePiece(rows, by);
  type Row = (typeof rows)[number];
  const name = (row: Row) => {
    const { key } = row;
    if (by === "plaza") return row.crossings || !row.fees ? plazaSays(row) : "Fees without a plaza";
    if (!key)
      return (
        { truck: "No truck", trailer: "No trailer", driver: "No driver", trip: "No trip" }[by as string] ??
        "Not given"
      );
    if (by === "trip") return <TripName id={key} />;
    if (by === "account") return accounts.find(({ id }) => id === key)?.name ?? "Account";
    if (by === "month")
      return new Date(`${key.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
    if (by === "truck" || by === "trailer" || by === "driver")
      return (
        <Link
          to={`/expenses/tolls/all?${new URLSearchParams({ [by]: key, from, to, ...(accountId ? { account: accountId } : {}) })}`}
        >
          {names.get(key) ?? BY[by]}
        </Link>
      );
    return key;
  };
  const columns: Column<Row>[] = [
    { name: BY[by], cell: name },
    ...(by === "plaza" ? [{ name: "Agency", cell: ({ agency }: Row) => agency }] : []),
    { name: "Crossings", amount: true, cell: ({ crossings }) => crossings.toLocaleString("en-US") },
    { name: "Tolls", amount: true, cell: (row) => money(row.tolls) },
    ...(data?.fees
      ? [{ name: "Fees", amount: true, cell: ({ fees }: Row) => (fees ? money(fees) : "") }]
      : []),
    ...(data?.disputed
      ? [{ name: "Disputed", amount: true, cell: ({ disputed }: Row) => (disputed ? money(disputed) : "") }]
      : []),
  ];
  return (
    <>
      <search className="filters">
        <DayBox label="From" value={from} max={to} onChange={(day) => set("from", day)} />
        <DayBox label="To" value={to} min={from} onChange={(day) => set("to", day)} />
        <label className="field">
          By
          <select value={by} onChange={(e) => set("by", e.target.value)}>
            {Object.entries(BY).map(([value, words]) => (
              <option key={value} value={value}>
                {words}
              </option>
            ))}
          </select>
        </label>
        {accounts.length > 1 && <AccountBox accounts={accounts} value={accountId} set={set} />}
      </search>
      {wrong ? (
        <p className="old">{wrong}</p>
      ) : (
        <Reading query={query} what="Totals">
          {data && (
            <>
              <p>
                <strong>{money(data.tolls)}</strong> for {data.crossings.toLocaleString("en-US")} crossing
                {data.crossings === 1 ? "" : "s"}
                {data.fees !== 0 && `, ${money(data.fees)} in fees`}
                {data.disputed !== 0 && `, ${money(data.disputed)} of it disputed`}
              </p>
              {data.more && <p className="old">Only the 500 largest are listed.</p>}
              <Table
                title="Toll totals"
                empty="No tolls in this period."
                rows={list.rows}
                columns={columns}
              />
              <Pager list={list} what="groups" />
            </>
          )}
        </Reading>
      )}
    </>
  );
}

function Accounts({ accounts }: { accounts: Account[] }) {
  const may = useCan();
  const prepaid = accounts.some(({ paidIn }) => paidIn);
  return (
    <>
      {may("tolls.createAccount") && (
        <div className="actions">
          <Opens main sheet={(close) => <AccountSheet close={close} />}>
            Add account
          </Opens>
        </div>
      )}
      <Table
        title="Toll accounts"
        empty="No toll accounts yet."
        rows={[...accounts].sort((a, b) => Number(a.archived) - Number(b.archived))}
        columns={[
          {
            name: "Name",
            cell: ({ id, name, archived }) => (
              <>
                <Link to={`/expenses/tolls/accounts/${id}`}>{name}</Link>
                {archived && <span className="muted"> Archived</span>}
              </>
            ),
          },
          { name: "Account number", cell: ({ accountNumber }) => accountNumber },
          { name: "Charged", amount: true, cell: ({ charged }) => money(charged) },
          ...(prepaid
            ? [
                {
                  name: "Paid in",
                  amount: true,
                  cell: ({ paidIn }: Account) => (paidIn ? money(paidIn) : ""),
                },
                { name: "Balance", amount: true, cell: heldSays },
              ]
            : []),
        ]}
      />
    </>
  );
}
