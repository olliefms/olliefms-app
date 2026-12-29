import { reach } from "@olliefms/sdk";
import { Link } from "react-router";
import { useInstall, useMe } from "../app.js";
import { when } from "../time.js";
import { useCan, useHolds, useNow } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { Paged, usePages } from "../ui/Pages.js";
import { type Column, listed, Say, Table } from "../ui/Table.js";
import { type Load, type LoadStop, loadSays, money, PHASE, phaseOf, tripsOf } from "./model.js";

const STATUS: Record<NonNullable<Load["status"]>, string> = {
  open: "Open",
  invoiced: "Invoiced",
  cancelled: "Canceled",
};

/** Loads a page at a time, newest first. A customer's are one card among others. */
export function useLoadPages(filter: { customerId?: string; q?: string; status?: string; order?: string }) {
  const { client } = useInstall().session;
  const status =
    filter.status && filter.status in STATUS ? (filter.status as keyof typeof STATUS) : undefined;
  const order = filter.order === "oldest" ? "oldest" : "newest";
  const me = useMe();
  const holds = useHolds();
  // The server refuses an order made from what somebody isn't shown.
  const sorts =
    reach(me, "loads.list") === "own"
      ? ["loadNumber"]
      : [
          ...["loadNumber", "customerName", "firstAppointment", "lastAppointment"],
          ...(holds("rates:read") ? ["rateTotal"] : []),
        ];
  return usePages({
    queryKey: ["loads", "all", filter.customerId ?? "", status ?? "", order, filter.q ?? ""],
    local: !!filter.customerId,
    sorts,
    read: (paging, options) =>
      client.loads.list(
        {
          order,
          ...(status ? { status: [status] } : {}),
          ...(filter.customerId ? { customerId: filter.customerId } : {}),
          ...(filter.q ? { q: filter.q } : {}),
          ...paging,
        },
        options,
      ),
  });
}

export function LoadPages(props: {
  pages: ReturnType<typeof useLoadPages>;
  title: string;
  customer?: boolean;
}) {
  const { pages, title, customer = true } = props;
  const now = useNow();
  const maySeeTrips = useCan()("trips.list");
  const trips = (load: Load) =>
    listed(
      tripsOf(load).map(({ id, tripNumber }) =>
        maySeeTrips ? (
          <Link key={id} to={`/trips/${id}`}>
            {tripNumber}
          </Link>
        ) : (
          tripNumber
        ),
      ),
    );
  const columns: Column<Load>[] = [
    {
      name: "Load",
      sort: "loadNumber",
      cell: ({ id, loadNumber, customerRef }) => (
        <>
          <Link to={`/loads/${id}`}>{loadNumber}</Link>
          {!customer && customerRef && (
            <span className="under">
              <span className="hidden">Reference </span>
              {customerRef}
            </span>
          )}
        </>
      ),
    },
    ...(customer
      ? [
          { name: "Customer", sort: "customerName", cell: (load: Load) => load.customer?.name },
          { name: "Reference", cell: (load: Load) => load.customerRef },
        ]
      : []),
    {
      name: "Pickup",
      sort: "firstAppointment",
      cell: (load) =>
        load.kind === "administrative" ? "Billing only" : <End stop={load.stops?.[0]} now={now} />,
    },
    {
      name: "Delivery",
      sort: "lastAppointment",
      cell: ({ stops = [] }) =>
        stops.length > 1 && <End stop={stops.at(-1)} now={now} more={stops.length - 2} />,
    },
    ...(customer ? [{ name: "Trip", cell: trips }] : []),
    {
      name: "Status",
      cell: (load) => {
        const { title: says, tone } = loadSays(load, now);
        // The columns beside it have the times, so only what they don't say is said.
        return (
          <>
            <Say title={tone === "bad" || tone === "good" ? says : PHASE[phaseOf(load)]} tone={tone} />
            {!customer && tripsOf(load).length > 0 && (
              <span className="under">
                <span className="hidden">Trip </span>
                {trips(load)}
              </span>
            )}
          </>
        );
      },
    },
    ...(pages.rows.some(({ rateTotal }) => rateTotal !== undefined)
      ? [
          {
            name: "Rate",
            sort: "rateTotal",
            amount: true,
            cell: ({ rateTotal }: Load) => (rateTotal === undefined ? null : money(rateTotal)),
          },
        ]
      : []),
  ];
  return (
    <Paged list={pages} what="Loads">
      <Table
        title={title}
        columns={columns}
        rows={pages.rows}
        sorting={pages.sorting}
        empty="No loads found."
      />
    </Paged>
  );
}

/** Where a load begins or ends, and when. */
function End({ stop, now, more = 0 }: { stop: LoadStop | undefined; now: number; more?: number }) {
  if (!stop) return null;
  const arrived = stop.trip?.actualArrival;
  const at = arrived ?? stop.appointmentStart;
  return (
    <>
      {stop.facility.city}, {stop.facility.state}
      <span className="under">
        {arrived && "Arrived "}
        {at ? when(at, stop.timezone, now) : "No appointment"}
        {more > 0 && `, ${more} more ${more === 1 ? "stop" : "stops"}`}
      </span>
    </>
  );
}

/** Every load there has been, to search and narrow. The address keeps what was asked. */
export function AllLoads() {
  const { params, q, set, box } = useAsked();
  const status = params.get("status") ?? "";
  const order = params.get("order") ?? "";
  const pages = useLoadPages({ q, status, order });
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input
            type="search"
            maxLength={200}
            placeholder="Load, reference, customer, trip or place"
            {...box}
          />
        </label>
        <label className="field">
          Status
          <select value={status in STATUS ? status : ""} onChange={(e) => set("status", e.target.value)}>
            <option value="">Any</option>
            {Object.entries(STATUS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {/* Without headings to press, and for an older link that asks for it. */}
        {((pages.query.data && !pages.sorting) || order === "oldest") && (
          <label className="field">
            Order
            <select
              value={order === "oldest" ? "oldest" : "newest"}
              onChange={(e) => set("order", e.target.value === "oldest" ? "oldest" : "")}
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
        )}
      </search>
      <LoadPages pages={pages} title="Loads" />
    </>
  );
}
