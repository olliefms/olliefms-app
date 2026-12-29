import { OllieApiError, reach } from "@olliefms/sdk";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useInstall, useMe } from "../app.js";
import type { Item } from "../attention/attention.js";
import { useFleetClock } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { tooSlow } from "../problem.js";
import { addDays, MINUTE } from "../time.js";
import { useCan } from "../trips/queries.js";
import { Reading } from "../ui/Reading.js";
import { type Column, PlainTable } from "../ui/Table.js";
import { Bars } from "./Bars.js";
import {
  changed,
  type Figures,
  type Part,
  PERIODS,
  type Period,
  periodOf,
  ratios,
  share,
  short,
  unlisted,
} from "./model.js";

const count = (value: number) => Math.round(value).toLocaleString("en-US");
const dollars = (value: number) => (value >= 1_000 ? `$${count(value)}` : money(value));
const plural = (n: number, one: string, several = `${one}s`) => `${count(n)} ${n === 1 ? one : several}`;

const DATE = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const date = (day: string) => DATE.format(new Date(`${day}T12:00:00Z`));
const spanOf = ({ from, to }: { from: string; to: string }) =>
  from === to ? date(from) : `${date(from)} to ${date(to)}`;

/** The figures for some days up to yesterday. Null from a server that has none yet. */
function useFigures(period: Period, enabled: boolean) {
  const { client } = useInstall().session;
  const { today, waits } = useFleetClock();
  // Both ends, as the reader's day can be another than the company's.
  const from = addDays(today, -period.days);
  const to = addDays(today, -1);
  return useQuery<Figures | null>({
    queryKey: ["performance", from, period.every],
    enabled: enabled && !waits,
    // Whole days that are over change only when a record is corrected, and adding them up is work for the server.
    staleTime: 10 * MINUTE,
    placeholderData: keepPreviousData,
    // What is too much to add up isn't asked for again until a person does.
    refetchOnWindowFocus: ({ state }) => !tooSlow(state.error),
    queryFn: async ({ signal }) => {
      try {
        return await client.performance.get({ from, to, every: period.every }, { signal });
      } catch (e) {
        if (e instanceof OllieApiError && e.status === 404) return null;
        throw e;
      }
    },
  });
}

/** The kinds of things this person is told need attention, once that is read. */
type Listed = Item[] | undefined;

/** How the company and its fleet did, as far as this person may see. */
export function Performance({ listed }: { listed: Listed }) {
  // The scopes that open the figures are the office's: a driver's own give none.
  const me = useMe();
  const allowed = useCan()("performance.get") && reach(me, "performance.get") !== "own";
  const [params] = useSearchParams();
  const period = periodOf(params.get("days"));
  const query = useFigures(period, allowed);
  if (!allowed || query.data === null) return null;
  // Each group of figures needs scopes of its own, and the server answers with any of them.
  const { work, revenue, spending } = query.data?.current ?? {};
  if (query.data && !work && !revenue && !spending) return null;
  return (
    <section className="home-performance" aria-labelledby="performance">
      <div className="split home-heading">
        <div>
          <h2 id="performance">Performance</h2>
          {query.data && (
            <p className="muted">
              {spanOf(query.data.current)}, compared with {spanOf(query.data.previous)}
            </p>
          )}
        </div>
        <nav className="views" aria-label="Period">
          {PERIODS.map(({ days, label }) => (
            <Link
              key={days}
              to={`/home?days=${days}`}
              replace
              preventScrollReset
              aria-current={days === period.days ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
      <Reading query={query} what="Performance">
        {query.data && <All figures={query.data} waiting={query.isPlaceholderData} listed={listed} />}
      </Reading>
    </section>
  );
}

function All({ figures, waiting, listed }: { figures: Figures; waiting: boolean; listed: Listed }) {
  const { current, previous, trucks, customers } = figures;
  const nothing = ![current, previous].some(
    (part) =>
      part.work?.trips ||
      part.revenue?.loads ||
      part.spending?.total ||
      part.work?.pickups.of ||
      part.work?.deliveries.of,
  );
  if (nothing) return <p className="card muted">Nothing recorded since {date(previous.from)}.</p>;
  return (
    <div className="home-figures" aria-busy={waiting}>
      <Summary current={current} previous={previous} listed={listed} timeZone={figures.timeZone} />
      <Charts series={figures.series} />
      {(trucks || customers) && (
        <div className="home-pair">
          {trucks && <Trucks trucks={trucks} />}
          {customers && <Customers customers={customers} total={current.revenue?.total ?? 0} />}
        </div>
      )}
    </div>
  );
}

type Line = [name: string, value: string | undefined, change: ReturnType<typeof changed>];

/** What was earned, driven, on time and spent: each its main figure, with what explains it under it. */
function Summary(props: { current: Part; previous: Part; listed: Listed; timeZone: string }) {
  const { current, previous } = props;
  const now = ratios(current);
  const then = ratios(previous);
  const { work, revenue, spending } = current;
  const as = (say: (value: number) => string, value?: number) =>
    value === undefined ? undefined : say(value);
  const groups: Line[][] = [
    [
      ["Revenue", as(dollars, revenue?.total), changed(revenue?.total, previous.revenue?.total)],
      ["Per mile", as(money, now.aMile), changed(now.aMile, then.aMile)],
      ["Loads", as(count, revenue?.loads), changed(revenue?.loads, previous.revenue?.loads)],
    ],
    [
      ["Miles", as(count, now.miles), changed(now.miles, then.miles)],
      ["Empty", as(share, now.empty), changed(now.empty, then.empty, true)],
      ["Trips", as(count, work?.trips), changed(work?.trips, previous.work?.trips)],
    ],
    [
      ["On-time deliveries", as(share, now.deliveries), changed(now.deliveries, then.deliveries, true)],
      [
        now.deliveries === undefined ? "On-time pickups" : "Pickups",
        as(share, now.pickups),
        changed(now.pickups, then.pickups, true),
      ],
    ],
    [
      ["Expenses", as(dollars, spending?.total), changed(spending?.total, previous.spending?.total)],
      ["Per mile", as(money, now.costAMile), changed(now.costAMile, then.costAMile)],
    ],
  ];
  const shown = groups
    .map((lines) => lines.filter(([, value]) => value !== undefined))
    .filter((g) => g.length);
  return (
    <div className="card home-numbers">
      <div className="home-groups">
        {shown.map((lines) => (
          <dl key={lines[0]?.[0]}>
            {lines.map(([name, value, change]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>
                  <strong>{value}</strong>
                  <Change change={change} />
                </dd>
              </div>
            ))}
          </dl>
        ))}
      </div>
      <Missing {...props} />
    </div>
  );
}

/** Up or down, never good or bad: green and red are kept for on time and late. */
function Change({ change }: { change: ReturnType<typeof changed> }) {
  if (!change) return null;
  if (change.up === null) return <span className="muted">No change</span>;
  return (
    <span className="muted">
      <span aria-hidden="true">{change.up ? "▲" : "▼"} </span>
      <span className="hidden">{change.up ? "up " : "down "}</span>
      {change.by}
    </span>
  );
}

/** What the figures lack beyond what is listed under "needs attention": it can't be entered, or not by this person. */
function Missing(props: { current: Part; previous: Part; listed: Listed; timeZone: string }) {
  const { current, previous, listed, timeZone } = props;
  if (!listed) return null;
  const lacks = (part: Part) => {
    const loads = unlisted(part.revenue?.loadsWithoutRevenue, "load_rate_missing", listed, part, timeZone);
    const trips = unlisted(part.work?.tripsWithoutMiles, "trip_miles_missing", listed, part, timeZone);
    return [
      loads > 0 && `${plural(loads, "load")} with no charges`,
      trips > 0 && `${plural(trips, "trip")} missing miles`,
    ]
      .filter(Boolean)
      .join(", ");
  };
  const now = lacks(current);
  const before = lacks(previous);
  if (!now && !before) return null;
  return (
    <p className="muted">
      Not complete: {[now, before && `${before} in ${spanOf(previous)}`].filter(Boolean).join("; ")}.
    </p>
  );
}

function Charts({ series }: { series: Part[] }) {
  // One bar says no more than its tile.
  if (series.length < 2) return null;
  const day = (part: Part) => date(part.from);
  const works = series.flatMap((part) => (part.work ? [{ ...part, work: part.work }] : []));
  const earns = series.flatMap((part) => (part.revenue ? [{ ...part, revenue: part.revenue }] : []));
  const step = series.at(-1)?.from === series.at(-1)?.to ? "day" : "week";
  const charts: ReactNode[] = [];
  if (earns.some(({ revenue }) => revenue.total > 0))
    charts.push(
      <Bars
        key="revenue"
        title={`Revenue by ${step}`}
        bars={earns.map((part) => ({
          key: part.from,
          label: day(part),
          top: `$${short(part.revenue.total)}`,
          values: [part.revenue.total],
          says: `${spanOf(part)}: ${dollars(part.revenue.total)}, ${plural(part.revenue.loads, "load")}`,
        }))}
      >
        <Numbers
          title={`Revenue by ${step}`}
          rows={earns}
          columns={[
            { name: "Loads", amount: true, cell: ({ revenue }) => count(revenue.loads) },
            { name: "Revenue", amount: true, cell: ({ revenue }) => dollars(revenue.total) },
          ]}
        />
      </Bars>,
    );
  if (works.some(({ work }) => work.loadedMiles + work.emptyMiles > 0))
    charts.push(
      <Bars
        key="miles"
        title={`Miles by ${step}`}
        names={["Loaded", "Empty"]}
        bars={works.map((part) => ({
          key: part.from,
          label: day(part),
          top: short(part.work.loadedMiles + part.work.emptyMiles),
          values: [part.work.loadedMiles, part.work.emptyMiles],
          says: `${spanOf(part)}: ${count(part.work.loadedMiles)} loaded, ${count(part.work.emptyMiles)} empty`,
        }))}
      >
        <Numbers
          title={`Miles by ${step}`}
          rows={works}
          columns={[
            { name: "Loaded", amount: true, cell: ({ work }) => count(work.loadedMiles) },
            { name: "Empty", amount: true, cell: ({ work }) => count(work.emptyMiles) },
          ]}
        />
      </Bars>,
    );
  if (!charts.length) return null;
  return (
    <div className="home-pair">
      {charts.map((chart, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: revenue comes first or not at all
        <div className="card" key={i}>
          {chart}
        </div>
      ))}
    </div>
  );
}

/** What the bars show, for whoever can't point at them. */
function Numbers<T extends Part>(props: { title: string; rows: T[]; columns: Column<T & { id: string }>[] }) {
  const { title, rows, columns } = props;
  return (
    <details className="home-details">
      <summary>Figures</summary>
      <PlainTable
        title={title}
        columns={[{ name: "Days", cell: spanOf }, ...columns]}
        rows={rows.map((row) => ({ ...row, id: row.from }))}
      />
    </details>
  );
}

type TruckRow = NonNullable<Figures["trucks"]>[number];
const FIRST = 10;

function Trucks({ trucks }: { trucks: TruckRow[] }) {
  const [all, setAll] = useState(false);
  const linked = useCan()("trucks.get");
  const named = ({ id, unitNumber }: TruckRow) =>
    linked ? <Link to={`/fleet/trucks/${id}`}>{unitNumber}</Link> : unitNumber;
  // A truck can have driven nothing to the end and still been on time at a stop.
  const worked = trucks.filter(({ trips, pickups, deliveries }) => trips || pickups.of || deliveries.of);
  const idle = trucks.filter((truck) => !worked.includes(truck));
  const columns: Column<TruckRow>[] = [
    { name: "Truck", cell: named },
    { name: "Trips", amount: true, cell: ({ trips }) => count(trips) },
    { name: "Miles", amount: true, cell: (truck) => count(truck.loadedMiles + truck.emptyMiles) },
    {
      name: "Empty",
      amount: true,
      cell: ({ loadedMiles, emptyMiles }) =>
        loadedMiles + emptyMiles > 0 && share(emptyMiles / (loadedMiles + emptyMiles)),
    },
    {
      name: "On time",
      amount: true,
      cell: ({ pickups, deliveries }) =>
        pickups.of + deliveries.of > 0 &&
        share((pickups.onTime + deliveries.onTime) / (pickups.of + deliveries.of)),
    },
  ];
  return (
    <section className="card scroll" aria-labelledby="home-trucks">
      <h3 id="home-trucks">Trucks</h3>
      {worked.length > 0 && (
        <PlainTable title="Trucks" columns={columns} rows={all ? worked : worked.slice(0, FIRST)} />
      )}
      {!all && Math.max(worked.length, idle.length) > FIRST && (
        <p>
          <button type="button" className="link" onClick={() => setAll(true)}>
            Show all {trucks.length}
          </button>
        </p>
      )}
      {idle.length > 0 && (
        <p>
          <span className="muted">No trips completed:</span>{" "}
          {(all ? idle : idle.slice(0, FIRST)).map((truck, i) => (
            <span key={truck.id}>
              {i > 0 && ", "}
              {named(truck)}
            </span>
          ))}
          {!all && idle.length > FIRST && ` and ${idle.length - FIRST} more`}
        </p>
      )}
    </section>
  );
}

type CustomerRow = NonNullable<Figures["customers"]>[number];

function Customers({ customers, total }: { customers: CustomerRow[]; total: number }) {
  const linked = useCan()("customers.get");
  if (!customers.length) return null;
  const columns: Column<CustomerRow>[] = [
    {
      name: "Customer",
      cell: ({ id, name }) => (linked ? <Link to={`/customers/${id}`}>{name}</Link> : name),
    },
    { name: "Loads", amount: true, cell: ({ loads }) => count(loads) },
    { name: "Revenue", amount: true, cell: (customer) => dollars(customer.total) },
    { name: "Share", amount: true, cell: (customer) => total > 0 && share(customer.total / total) },
  ];
  return (
    <section className="card scroll" aria-labelledby="home-customers">
      <h3 id="home-customers">Top customers</h3>
      <PlainTable title="Top customers" columns={columns} rows={customers} />
    </section>
  );
}
