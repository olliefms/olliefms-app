import { OllieApiError } from "@olliefms/sdk";
import { useMemo } from "react";
import { Link } from "react-router";
import { useMe, useTitle } from "../app.js";
import { type Item, tripSays, useAttention, useTripItems } from "../attention/attention.js";
import { BillLoad, unbilled } from "../billing/Actions.js";
import { CATEGORIES } from "../expenses/model.js";
import { Widgets } from "../extensions/Frame.js";
import { allowed, isOn } from "../features/model.js";
import { History } from "../history/History.js";
import { MapFrame } from "../map/MapFrame.js";
import type { Scene } from "../map/provider.js";
import { boundsKey, endsOf, linesOf, routeNotes, useRoute } from "../map/route.js";
import { dayName, when, zonesOf } from "../time.js";
import { LoadMiles, Miles } from "../trips/Miles.js";
import { crew, ISSUES } from "../trips/model.js";
import { useCan, useNow, useOpenTrips } from "../trips/queries.js";
import { DocumentList } from "../ui/Documents.js";
import { Fact, FactGroup, FactGroups } from "../ui/Facts.js";
import { graceOf, graceSays } from "../ui/Grace.js";
import { NeedRow } from "../ui/NeedRow.js";
import { Notes } from "../ui/Notes.js";
import { Reading } from "../ui/Reading.js";
import { Clocks, Recorded } from "../ui/Recorded.js";
import { LoadActions } from "./Actions.js";
import {
  booked,
  EQUIPMENT,
  type Load,
  type LoadStop,
  loadRoute,
  loadStill,
  loadWords,
  money,
  PHASE,
  phaseOf,
  RATES,
  tripsOf,
} from "./model.js";
import { useDocuments, useLoad } from "./queries.js";

export function LoadPage({ id }: { id: string }) {
  const query = useLoad(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data)
    return (
      <>
        <h1>Load not found</h1>
        <p className="lead">It may have been deleted.</p>
        <Link className="button" to="/loads">
          Go to Loads
        </Link>
      </>
    );
  return (
    <>
      <p>
        <Link to="/loads">Loads</Link>
      </p>
      <Reading query={query} what="Load">
        {query.data && <Detail load={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ load }: { load: Load }) {
  const now = useNow();
  const phase = phaseOf(load);
  const route = loadRoute(load);
  const { customer } = load;
  const opens = useCan()("customers.get");
  useTitle(`${load.loadNumber}, ${route}`);
  return (
    <Clocks zones={zonesOf(load.stops)}>
      <header className="top">
        <div>
          <p className="muted">
            <span className="record">{`${load.loadNumber}${customer ? ", " : ". "}`}</span>
            {customer &&
              (opens ? <Link to={`/customers/${customer.id}`}>{customer.name}</Link> : customer.name)}
            {customer && ". "}
            {PHASE[phase]}.
          </p>
          <h1>
            {route}
            {load.rateTotal !== undefined && `, ${money(load.rateTotal)}`}
          </h1>
        </div>
        <div>
          <LoadActions id={load.id} number={load.loadNumber} load={load} />
        </div>
      </header>
      <div className="trip">
        <div>
          <DoNext load={load} now={now} />
          <Canceled load={load} />
          {load.kind !== "administrative" && <Asked load={load} now={now} />}
          <Carried load={load} now={now} />
          <Freight load={load} />
          <section className="card">
            <h2 className="hidden">Notes</h2>
            <div className="pair">
              <Notes title="Driver instructions" words={load.specialInstructions} />
              <Notes title="Internal notes" words={load.notes} />
            </div>
          </section>
          <History kind="load" id={load.id} />
        </div>
        <div>
          <LoadMap load={load} />
          <Money load={load} />
          <Invoice load={load} />
          <Documents load={load} />
          <Widgets kind="load" id={load.id} changed={load.updatedAt} />
        </div>
      </div>
    </Clocks>
  );
}

function DoNext({ load, now }: { load: Load; now: number }) {
  const mine = (items: Item[] | undefined) =>
    (items ?? []).filter((item) => item.subject.id === load.id && loadStill(item, load));
  const items = mine(useAttention("loads").data);
  if (!items.length) return null;
  return (
    <section className="card list">
      <h2>Next steps</h2>
      <ul>
        {items.map((item) => {
          const { title, tone, more } = loadWords(item, load, now);
          return (
            <NeedRow key={item.key} to={`/loads/${load.id}`} title={title} tone={tone} facts={[more]}>
              <LoadActions id={load.id} number={load.loadNumber} load={load} about={item} />
            </NeedRow>
          );
        })}
      </ul>
    </section>
  );
}

const CANCELLED = {
  tonu: "TONU (truck ordered, not used)",
  customer_cancelled: "Customer canceled",
  no_driver_available: "No driver available",
  equipment_failure: "Equipment failed",
  weather: "Weather",
  other: "Other",
};
const Canceled = ({ load }: { load: Load }) =>
  load.cancellation && (
    <section className="card">
      <h2>
        Canceled <Recorded at={load.cancellation.cancelledAt} />
      </h2>
      <p>
        {CANCELLED[load.cancellation.reason]}. {load.cancellation.note}
      </p>
    </section>
  );

function stopSays(stop: LoadStop, now: number): string {
  const { trip, timezone } = stop;
  if (trip?.actualDeparture) return `Done, left ${when(trip.actualDeparture, timezone, now)}`;
  if (trip?.actualArrival) return `Arrived ${when(trip.actualArrival, timezone, now)}`;
  return trip ? `On ${trip.tripNumber}` : "Not on a trip";
}

function Asked({ load, now }: { load: Load; now: number }) {
  return (
    <section className="card list">
      <h2>Stops</h2>
      {!load.stops?.length && <p className="muted">No stops.</p>}
      <ol>
        {load.stops?.map((stop) => (
          <li key={stop.id}>
            <div className="split">
              <strong>
                {stop.type === "pickup" ? "Pick up at" : "Deliver to"} {stop.label ?? stop.facility.name}
              </strong>
              <span className={stop.trip ? "muted" : "say tone-watch"}>{stopSays(stop, now)}</span>
            </div>
            <p className="muted">
              {[
                `${stop.facility.city}, ${stop.facility.state}`,
                booked(stop, now),
                stop.appointmentKind === "fcfs" && "first come, first served",
                stop.reference && `number ${stop.reference}`,
                stop.arrivalGrace?.source === "stop" && `grace ${graceSays(stop.arrivalGrace.minutes)}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {stop.notes && <p className="notes">Internal: {stop.notes}</p>}
            {stop.facilityIssues.map((issue) => (
              <p key={issue} className="late">
                {ISSUES[issue]}
              </p>
            ))}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Carried({ load, now }: { load: Load; now: number }) {
  const may = useCan()("trips.list");
  const open = useOpenTrips();
  const items = useTripItems();
  const trips = tripsOf(load);
  if (!trips.length) return null;
  return (
    <section className="card list">
      <h2>Trip</h2>
      <ul>
        {trips.map(({ id, tripNumber }) => {
          const trip = open.data?.trips.find((t) => t.id === id);
          const says = trip && tripSays(trip, items.get(id), now);
          return (
            <li key={id} className="split">
              <span>
                {may ? <Link to={`/trips/${id}`}>{tripNumber}</Link> : <strong>{tripNumber}</strong>}
                {trip && `, ${crew(trip.drivers)}${trip.truck ? ` in truck ${trip.truck.unitNumber}` : ""}`}
              </span>
              {says && <span className={`say tone-${says.tone}`}>{says.title}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The way from the first pickup to the last delivery. */
function LoadMap({ load }: { load: Load }) {
  const route = useRoute("load", load.id, phaseOf(load) === "moving").data;
  const scene = useMemo((): Scene => {
    const ends = endsOf(route);
    return {
      trucks: [],
      places: (load.stops ?? []).flatMap((stop) => {
        const at = ends.get(stop.id);
        return at ? [{ ...at, name: stop.facility.city }] : [];
      }),
      lines: linesOf(route),
      credit: route?.attribution ?? null,
    };
  }, [load, route]);
  if (!scene.lines.length) return null;
  const notes = routeNotes(route, scene.lines, { over: load.status === "cancelled" });
  const fit = scene.lines.flatMap(({ points }) => points);
  return (
    <div className="card flush">
      <MapFrame still label={`Map of ${load.loadNumber}`} scene={scene} fit={fit} fitKey={boundsKey(fit)} />
      {notes.length > 0 && <p className="muted">{notes.join(" · ")}</p>}
    </div>
  );
}

/** What was ordered, and what is hauled. */
function Freight({ load }: { load: Load }) {
  return (
    <section className="card">
      <h2>Details</h2>
      <FactGroups>
        <FactGroup title="Order">
          <Fact name="Reference">{load.customerRef}</Fact>
          <Fact name="Arrival grace">
            {graceOf(
              typeof load.arrivalGraceMinutes === "number"
                ? { minutes: load.arrivalGraceMinutes, source: "load" }
                : load.stops?.find(({ arrivalGrace: grace }) => grace?.source === "customer")?.arrivalGrace,
            )}
          </Fact>
          <Fact name="Loaded miles">
            {((load.miles !== null && load.miles !== undefined) || load.suggestedMiles) && (
              <Miles
                miles={load.miles ?? null}
                source={load.milesSource}
                road={load.suggestedMiles?.miles}
                about={load.suggestedMiles}
              />
            )}
          </Fact>
          <Fact name="Tags">{load.tags?.join(", ")}</Fact>
        </FactGroup>
        <FactGroup title="Freight">
          <Fact name="Commodity">{load.commodity}</Fact>
          <Fact name="Hazardous">{load.hazmat && "Yes, placarded"}</Fact>
          <Fact name="Equipment">{load.equipmentType && EQUIPMENT[load.equipmentType]}</Fact>
          <Fact name="Weight">{load.weightLbs && `${load.weightLbs.toLocaleString("en-US")} lb`}</Fact>
          <Fact name="Pieces">{load.pieceCount}</Fact>
          <Fact name="Cargo value">{load.cargoValue && money(load.cargoValue)}</Fact>
        </FactGroup>
      </FactGroups>
      <LoadMiles load={load} />
    </section>
  );
}

function Money({ load }: { load: Load }) {
  const me = useMe();
  if (!load.rateItems || load.rateTotal === undefined) return null;
  const extra = (load.billableExpenses ?? []).filter(({ billed }) => !billed);
  return (
    <section className="card">
      <h2>Charges</h2>
      <dl className="facts">
        {load.rateItems.map((line) => (
          <div key={line.id}>
            <dt>
              {RATES[line.type]}
              {line.description && `, ${line.description}`}
            </dt>
            <dd>{money(line.amount)}</dd>
          </div>
        ))}
        <div className="total">
          <dt>Total</dt>
          <dd>{money(load.rateTotal)}</dd>
        </div>
        {!!load.miles && load.rateTotal > 0 && (
          <div>
            <dt>Per loaded mile</dt>
            <dd>{money(load.rateTotal / load.miles)}</dd>
          </div>
        )}
      </dl>
      {extra.length > 0 && (
        <p className="muted">
          {extra.length} approved billable expense{extra.length === 1 ? "" : "s"} not in this total:{" "}
          {extra.map(({ id, category, amount }, i) => {
            const words = `${CATEGORIES[category].toLowerCase()}, ${money(amount)}`;
            return (
              <span key={id}>
                {i > 0 && "; "}
                {allowed(me, "expenses.get") ? <Link to={`/expenses/${id}`}>{words}</Link> : words}
              </span>
            );
          })}
          .
        </p>
      )}
    </section>
  );
}

function Invoice({ load }: { load: Load }) {
  const phase = phaseOf(load);
  const { invoice } = load;
  const PAID = { issued: "Not paid yet", partial: "Partly paid", paid: "Paid" };
  const may = useCan();
  const me = useMe();
  // Also with invoicing off: a load that has one can be cancelled only once it is voided.
  const opens = allowed(me, "invoices.create") || allowed(me, "payments.list");
  // A load is billed for what was done, or for the fee when its truck wasn't used.
  const earned =
    phase === "delivered" ||
    phase === "extra" ||
    (phase === "cancelled" && load.rateItems?.some((line) => line.type === "tonu"));
  if (!invoice && !(earned && isOn(me, "invoicing"))) return null;
  const added = !!invoice && load.status === "invoiced" && unbilled(load).length > 0;
  return (
    <section className="card">
      <h2>Invoice</h2>
      {invoice ? (
        <p>
          {opens ? (
            <Link to={`/billing/invoices/${invoice.id}`}>{invoice.invoiceNumber}</Link>
          ) : (
            <strong>{invoice.invoiceNumber}</strong>
          )}
          , dated {dayName(invoice.invoicedOn)}, due {dayName(invoice.dueOn)}. {PAID[invoice.status]}.
        </p>
      ) : (
        <p className="muted">Not invoiced.</p>
      )}
      {(!invoice || added) && may("invoices.create") && (
        <div className="actions">
          <BillLoad load={load} id={load.id} />
        </div>
      )}
    </section>
  );
}

function Documents({ load }: { load: Load }) {
  const { allowed, pending, error, documents } = useDocuments(load);
  if (!allowed) return null;
  return (
    <DocumentList
      pending={pending}
      error={error}
      documents={documents.map(({ document, trip }) => ({
        document,
        ...(trip ? { note: `Filed with ${trip}` } : {}),
      }))}
    />
  );
}
