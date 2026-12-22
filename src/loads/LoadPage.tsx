import { OllieApiError } from "@olliefms/sdk";
import { useState } from "react";
import { Link } from "react-router";
import { useInstall, useTitle } from "../app.js";
import { type Item, tripSays, useAttention, useTripItems } from "../attention/attention.js";
import { BillLoad, unbilled } from "../billing/Actions.js";
import { dayName, when } from "../time.js";
import { crew } from "../trips/model.js";
import { useCan, useNow, useOpenTrips } from "../trips/queries.js";
import { NeedRow } from "../ui/NeedRow.js";
import { Reading } from "../ui/Reading.js";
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
  paper,
  phaseOf,
  RATES,
  tripsOf,
} from "./model.js";
import { useDocuments, useLoad, useOwnOnly } from "./queries.js";

export function LoadPage({ id }: { id: string }) {
  const query = useLoad(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data)
    return (
      <>
        <h1>There's no such load</h1>
        <p className="lead">It may have been deleted, or the address is wrong.</p>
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
  const own = useOwnOnly();
  const phase = phaseOf(load);
  const route = loadRoute(load);
  useTitle(`${load.loadNumber}, ${own ? "load" : route}`);
  if (own)
    return (
      <>
        <h1>{load.loadNumber}</h1>
        <p className="card notes">{load.specialInstructions ?? "There are no special instructions."}</p>
      </>
    );
  return (
    <>
      <header className="top">
        <div>
          <p className="muted">
            {load.loadNumber}
            {load.customer && `, ${load.customer.name}`}. {PHASE[phase]}.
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
          <Cancelled load={load} />
          {load.kind !== "administrative" && <Asked load={load} now={now} />}
          <Carried load={load} now={now} />
          <Freight load={load} />
        </div>
        <div>
          <Money load={load} />
          <Invoice load={load} />
          <Documents load={load} />
        </div>
      </div>
    </>
  );
}

function DoNext({ load, now }: { load: Load; now: number }) {
  const mine = (items: Item[] | undefined) =>
    (items ?? []).filter((item) => item.subject.id === load.id && loadStill(item, load));
  const items = mine(useAttention("loads").data);
  if (!items.length) return null;
  return (
    <section className="card list">
      <h2>Do next</h2>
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
  tonu: "A truck was ordered and not used",
  customer_cancelled: "The customer cancelled it",
  no_driver_available: "No driver was available",
  equipment_failure: "Equipment failed",
  weather: "Weather",
  other: "Another reason",
};
const Cancelled = ({ load }: { load: Load }) =>
  load.cancellation && (
    <section className="card">
      <h2>Cancelled {when(load.cancellation.cancelledAt)}</h2>
      <p>
        {CANCELLED[load.cancellation.reason]}. {load.cancellation.note}
      </p>
    </section>
  );

const ISSUES = {
  closed: "The place is closed at the booked time.",
  appointment_required: "The place takes appointments only, and none is booked.",
};

function stopSays(stop: LoadStop, now: number): string {
  const { trip, timezone } = stop;
  if (trip?.actualDeparture) return `Done, left ${when(trip.actualDeparture, timezone, now)}`;
  if (trip?.actualArrival) return `There since ${when(trip.actualArrival, timezone, now)}`;
  return trip ? `On ${trip.tripNumber}` : "Not on a trip";
}

function Asked({ load, now }: { load: Load; now: number }) {
  return (
    <section className="card list">
      <h2>What {load.customer?.name ?? "the customer"} asked for</h2>
      {!load.stops?.length && <p className="muted">No stops are entered yet.</p>}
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
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {stop.notes && <p className="notes">{stop.notes}</p>}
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
      <h2>Carried by</h2>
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

function Freight({ load }: { load: Load }) {
  const facts: [string, string | number | null | undefined | false][] = [
    ["Customer's reference", load.customerRef],
    ["Commodity", load.commodity],
    ["Equipment", load.equipmentType && EQUIPMENT[load.equipmentType]],
    ["Weight", load.weightLbs && `${load.weightLbs.toLocaleString("en-US")} lb`],
    ["Pieces", load.pieceCount],
    ["Miles", load.miles],
    ["Cargo value", load.cargoValue && money(load.cargoValue)],
    ["Hazardous", load.hazmat && "Yes, placarded"],
    ["Tags", load.tags?.join(", ")],
  ];
  const known = facts.filter(([, value]) => value || value === 0);
  return (
    <section className="card">
      <h2>{load.kind === "administrative" ? "About it" : "Freight"}</h2>
      {known.length ? (
        <dl className="facts">
          {known.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="muted">Nothing is entered yet.</p>
      )}
      {load.specialInstructions && (
        <>
          <h3>For the driver</h3>
          <p className="notes">{load.specialInstructions}</p>
        </>
      )}
      {load.notes && (
        <>
          <h3>For the office</h3>
          <p className="notes">{load.notes}</p>
        </>
      )}
    </section>
  );
}

function Money({ load }: { load: Load }) {
  if (!load.rateItems || load.rateTotal === undefined) return null;
  const extra = load.billableExpenses ?? [];
  return (
    <section className="card">
      <h2>What the customer pays</h2>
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
            <dt>For each loaded mile</dt>
            <dd>{money(load.rateTotal / load.miles)}</dd>
          </div>
        )}
      </dl>
      {extra.length > 0 && (
        <p className="muted">
          {extra.length} approved expense{extra.length === 1 ? "" : "s"} can be billed to the customer, and{" "}
          {extra.length === 1 ? "isn't" : "aren't"} in this total.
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
  // A load is billed for what was done, or for the fee when its truck wasn't used.
  const earned =
    phase === "delivered" ||
    phase === "extra" ||
    (phase === "cancelled" && load.rateItems?.some((line) => line.type === "tonu"));
  if (!invoice && !earned) return null;
  const added = !!invoice && load.status === "invoiced" && unbilled(load).length > 0;
  return (
    <section className="card">
      <h2>Invoice</h2>
      {invoice ? (
        <p>
          {may("invoices.create") || may("payments.list") ? (
            <Link to={`/billing/invoices/${invoice.id}`}>{invoice.invoiceNumber}</Link>
          ) : (
            <strong>{invoice.invoiceNumber}</strong>
          )}
          , dated {dayName(invoice.invoicedOn)}, due {dayName(invoice.dueOn)}. {PAID[invoice.status]}.
        </p>
      ) : (
        <p className="muted">Not invoiced yet.</p>
      )}
      {(!invoice || added) && <BillLoad load={load} id={load.id} />}
    </section>
  );
}

function Documents({ load }: { load: Load }) {
  const { client } = useInstall().session;
  const { allowed, pending, error, documents } = useDocuments(load);
  const [problem, setProblem] = useState("");
  if (!allowed) return null;
  const open = async (id: string, page: number) => {
    setProblem("");
    // Opened before the link is asked for: afterwards the browser takes it for a pop-up.
    const tab = window.open("", "_blank");
    try {
      const { url } = await client.documents.pageLink(id, page);
      if (tab) {
        tab.opener = null;
        tab.location.replace(url);
      } else window.location.assign(url);
    } catch (e) {
      tab?.close();
      setProblem(e instanceof Error ? e.message : "It can't be opened.");
    }
  };
  return (
    <section className="card list">
      <h2>Documents</h2>
      {!documents.length && (
        <p className="muted">{pending ? "Reading documents…" : error ? "" : "None are on file."}</p>
      )}
      {(error || problem) && (
        <p className="problem" role="alert">
          {problem || `Some documents can't be shown. ${error?.message}`}
        </p>
      )}
      <ul>
        {documents.map(({ document, trip }) => (
          <li key={document.id}>
            <strong>{document.title ?? paper(document.type)}</strong>
            <p className="muted">
              {document.title && `${paper(document.type)}. `}Added {when(document.createdAt)}
              {trip && `. Filed with ${trip}, not with this load`}
            </p>
            <div className="actions">
              {document.pages.map((page) => (
                <button
                  key={page.number}
                  type="button"
                  className="button quiet"
                  onClick={() => open(document.id, page.number)}
                >
                  {document.pages.length === 1 ? "Open" : `Page ${page.number}`}
                  <span className="hidden"> of {document.title ?? paper(document.type)}, in a new tab</span>
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
