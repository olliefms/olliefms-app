import type { Query } from "@olliefms/sdk";
import { Link, NavLink } from "react-router";
import { useInstall } from "../app.js";
import { useFleetClock, useNames } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { dayFull, dayOf } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { Paged, usePages } from "../ui/Pages.js";
import { type Column, Say, Table } from "../ui/Table.js";
import { LOAD_STATES, type StatementLoad, type StatementRow, signed, statusSays } from "./carrier.js";

/** Statements from a carrier the company is leased to, and what they paid for each load. */
export function CarrierStatements({ show }: { show: "statements" | "loads" }) {
  return (
    <>
      <nav className="views below" aria-label="Carrier statements">
        <NavLink to="/billing/carrier" end>
          Statements
        </NavLink>
        <NavLink to="/billing/carrier/loads">Loads</NavLink>
      </nav>
      {show === "loads" ? <Loads /> : <Statements />}
    </>
  );
}

const WHICH: Record<string, { label: string; ask: Query<"carrierStatements.list"> }> = {
  "": { label: "All", ask: {} },
  draft: { label: "Drafts", ask: { status: ["draft"] } },
  unpaid: { label: "Not paid", ask: { unpaid: "true" } },
  recorded: { label: "Recorded", ask: { status: ["recorded"] } },
  void: { label: "Void", ask: { status: ["void"] } },
};

function Statements() {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const names = useNames();
  const { params, q, set, box } = useAsked();
  const asked = params.get("status") ?? "";
  const which = WHICH[asked] ? asked : "";
  const pages = usePages({
    queryKey: ["carrierStatements", "all", which, q],
    sorts: ["periodEnd", "customerName", "netPay"],
    usual: "-periodEnd",
    read: (paging, options) =>
      client.carrierStatements.list({ ...WHICH[which]?.ask, ...(q ? { q } : {}), ...paging }, options),
  });
  const columns: Column<StatementRow>[] = [
    {
      name: "Period end",
      sort: "periodEnd",
      cell: ({ id, periodEnd }) => <Link to={`/billing/carrier/${id}`}>{dayFull(periodEnd, today)}</Link>,
    },
    { name: "Carrier", sort: "customerName", cell: ({ customerName }) => customerName },
    { name: "Number", cell: ({ statementNumber }) => statementNumber },
    ...(pages.rows.some(({ accountRef, truckId }) => accountRef || truckId)
      ? [
          {
            name: "Account",
            cell: ({ accountRef, truckId }: StatementRow) =>
              [accountRef, truckId && names.get(truckId)].filter(Boolean).join(", "),
          },
        ]
      : []),
    { name: "Status", cell: (row) => <Say {...statusSays(row, today)} /> },
    { name: "Earnings", amount: true, cell: ({ earnings }) => money(earnings) },
    { name: "Deductions", amount: true, cell: ({ deductions }) => money(deductions) },
    { name: "Net pay", sort: "netPay", amount: true, cell: ({ netPay }) => money(netPay) },
  ];
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="Number, freight bill or description" {...box} />
        </label>
        <label className="field">
          Status
          <select value={which} onChange={(e) => set("status", e.target.value)}>
            {Object.entries(WHICH).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </search>
      <Paged list={pages} what="Carrier statements">
        <Table
          title="Carrier statements"
          columns={columns}
          rows={pages.rows}
          sorting={pages.sorting}
          empty={q || which ? "No statements found." : "No carrier statements yet."}
        />
      </Paged>
    </>
  );
}

function Loads() {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const may = useCan();
  const { params, q, set, box } = useAsked();
  const asked = params.get("state") ?? "";
  const state = asked in LOAD_STATES ? (asked as StatementLoad["state"]) : undefined;
  const pages = usePages({
    queryKey: ["carrierStatements", "loads", state ?? "", q],
    sorts: ["deliveredAt", "loadNumber", "difference"],
    usual: "-deliveredAt",
    read: async (paging, options) => {
      const answer = await client.carrierStatements.loads(
        { ...(state ? { state: [state] } : {}), ...(q ? { q } : {}), ...paging },
        options,
      );
      return { ...answer, items: answer.items.map((load) => ({ ...load, id: load.loadId })) };
    },
  });
  const columns: Column<StatementLoad & { id: string }>[] = [
    {
      name: "Load",
      sort: "loadNumber",
      cell: ({ loadId, loadNumber }) =>
        may("loads.get") ? <Link to={`/loads/${loadId}`}>{loadNumber}</Link> : loadNumber,
    },
    { name: "Freight bill", cell: ({ customerRef }) => customerRef },
    { name: "Carrier", cell: ({ customerName }) => customerName },
    {
      name: "Delivered",
      sort: "deliveredAt",
      cell: ({ deliveredAt }) => deliveredAt && dayFull(dayOf(deliveredAt), today),
    },
    {
      name: "Status",
      cell: ({ state, expectedBy }) => (
        <Say
          title={
            state === "missing" && expectedBy
              ? `${LOAD_STATES.missing.label}, due by ${dayFull(dayOf(expectedBy), today)}`
              : LOAD_STATES[state].label
          }
          tone={
            state === "missing" && expectedBy && dayOf(expectedBy) < today ? "bad" : LOAD_STATES[state].tone
          }
        />
      ),
    },
    {
      name: "Statements",
      cell: ({ statementIds }) =>
        statementIds.length > 0 &&
        statementIds.map((id, i) => (
          <span key={id}>
            {i > 0 && ", "}
            <Link to={`/billing/carrier/${id}`}>{statementIds.length > 1 ? `View ${i + 1}` : "View"}</Link>
          </span>
        )),
    },
    { name: "Quoted", amount: true, cell: ({ quoted }) => quoted !== null && money(quoted) },
    { name: "Paid", amount: true, cell: ({ paid }) => paid !== null && money(paid) },
    {
      name: "Difference",
      sort: "difference",
      amount: true,
      cell: ({ difference }) => !!difference && signed(difference),
    },
  ];
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="Load or freight bill" {...box} />
        </label>
        <label className="field">
          Status
          <select value={state ?? ""} onChange={(e) => set("state", e.target.value)}>
            <option value="">All</option>
            {Object.entries(LOAD_STATES).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </search>
      <Paged list={pages} what="Loads">
        <Table
          title="Loads"
          columns={columns}
          rows={pages.rows}
          sorting={pages.sorting}
          empty={q || state ? "No loads found." : "No loads yet."}
        />
      </Paged>
    </>
  );
}
