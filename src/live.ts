import { OllieApiError, type OllieClient } from "@olliefms/sdk";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useInstall } from "./app.js";
import { type Item, stillTrue } from "./attention/attention.js";
import type { Me } from "./auth/session.js";
import { isClosed, isSuspended, noteClosed } from "./export/closed.js";
import { can } from "./features/model.js";
import type { HoursPlan, OpenTrips, Trip } from "./trips/model.js";
import { isListed, isOpen, runsIn } from "./trips/model.js";

// The server allows a person a handful of open streams, so one tab holds one and tells the rest.

export interface Change {
  id: number;
  kind: string;
  entity: string;
  /** The trip and driver it was about, where the event names them. */
  trip?: string;
  driver?: string;
}

/** More trips than this at once are read as a list instead of one by one. */
const ONE_BY_ONE = 20;

/** Each trip as last read by itself, and when: it can be newer than a list that was being read meanwhile. */
const alone = new WeakMap<QueryClient, Map<string, { at: number; trip?: Trip }>>();

/** A list whose reading began at a moment, with what trips read by themselves have said since. */
export function brought(
  queries: QueryClient,
  began: number,
  list: OpenTrips,
  belongs: (trip: Trip) => boolean,
): OpenTrips {
  let { trips } = list;
  for (const [id, { at, trip }] of alone.get(queries) ?? []) {
    if (at < began) continue;
    const listed = trips.find((t) => t.id === id);
    if (listed && trip && Date.parse(listed.updatedAt) > Date.parse(trip.updatedAt)) continue;
    trips = trips.filter((t) => t.id !== id);
    if (trip && belongs(trip)) trips.push(trip);
  }
  return { ...list, trips };
}

/** The trips read so far that follow one of these. */
function followers(queries: QueryClient, ids: string[]): Set<string> {
  const read = queries.getQueriesData<Trip>({ queryKey: ["trips", "one"] }).map(([, trip]) => trip);
  const open = queries.getQueryData<OpenTrips>(["trips", "open"])?.trips ?? [];
  return new Set(
    [...read, ...open].flatMap((trip) =>
      trip?.previousTripId && ids.includes(trip.previousTripId) && !ids.includes(trip.id) ? [trip.id] : [],
    ),
  );
}

/** Reads these trips again, and puts them in the lists on screen without reading every other one. */
export async function readTrips(queries: QueryClient, client: OllieClient, ids: Iterable<string>) {
  const changed = [...new Set(ids)];
  if (!changed.length) return;
  queries.invalidateQueries({ queryKey: ["trips", "all"] });
  for (const id of changed) {
    queries.invalidateQueries({ queryKey: ["plans", id] });
    queries.invalidateQueries({ queryKey: ["routes", "trip", id] });
    queries.invalidateQueries({ queryKey: ["check-calls", id] });
    queries.invalidateQueries({ queryKey: ["trips", "origin", id] });
  }
  // A trip starts where the one before it ended, so its empty miles and its plan go by that one.
  for (const id of followers(queries, changed)) {
    queries.invalidateQueries({ queryKey: ["plans", id] });
    queries.invalidateQueries({ queryKey: ["routes", "trip", id] });
    queries.invalidateQueries({ queryKey: ["trips", "one", id] });
  }
  if (changed.length > ONE_BY_ONE) {
    queries.invalidateQueries({ queryKey: ["trips"] });
    return;
  }
  await Promise.all(
    changed.map(async (id) => {
      let trip: Trip | undefined;
      try {
        trip = await client.trips.get(id);
      } catch (e) {
        // Deleted, or no longer this person's: it goes. Anything else is left for the next read.
        // A closed or suspended company refuses everything: that says nothing about this trip.
        if (
          !(e instanceof OllieApiError && (e.status === 404 || e.status === 403)) ||
          isClosed(e) ||
          isSuspended(e)
        ) {
          noteClosed(queries, e);
          queries.invalidateQueries({ queryKey: ["trips"] });
          return;
        }
      }
      const known = alone.get(queries) ?? new Map();
      alone.set(queries, known.set(id, { at: Date.now(), trip }));
      if (trip) queries.setQueryData(["trips", "one", id], trip);
      else queries.invalidateQueries({ queryKey: ["trips", "one", id] });
      // What a trip no longer needs goes at once, before the list is next read.
      if (!trip || trip.stops)
        queries.setQueriesData<Item[]>({ queryKey: ["attention", "list"] }, (was) =>
          was?.filter((item) =>
            item.kind === "tablet_silent"
              ? (trip && isOpen(trip)) || !item.related.some((one) => one.type === "trip" && one.id === id)
              : item.subject.id !== id ||
                item.kind === "trip_unconfirmed" ||
                (!!trip && stillTrue(item, trip)),
          ),
        );
      queries.setQueryData<OpenTrips>(["trips", "open"], (was) => {
        if (!was) return was;
        const kept = was.trips.filter((t) => t.id !== id);
        return { ...was, trips: trip && isListed(trip) ? [...kept, trip] : kept };
      });
      for (const [key, was] of queries.getQueriesData<OpenTrips>({ queryKey: ["trips", "between"] })) {
        if (!was) continue;
        const [, , from, to, status] = key as [string, string, number, number, Trip["status"][]];
        const kept = was.trips.filter((t) => t.id !== id);
        queries.setQueryData<OpenTrips>(key, {
          ...was,
          trips: trip && status.includes(trip.status) && runsIn(trip, from, to) ? [...kept, trip] : kept,
        });
      }
    }),
  );
}

/** What can move the hour a company's day begins, and with it what is counted by the day. */
const CLOCK = /^(terminal|company_time_zone)$/;

/** Reads again whatever these changes touched, and nothing else. */
export function readChanged(queries: QueryClient, client: OllieClient, changes: Change[]) {
  const trips = new Set<string>();
  // Many changes at once touch the same things, which are read once for all of them.
  const stale = new Map<string, string[]>();
  const again = (key: string[]) => stale.set(key.join("/"), key);
  const open = queries.getQueryData<OpenTrips>(["trips", "open"])?.trips ?? [];
  for (const { kind, entity, trip, driver } of changes) {
    if (kind === "trip") trips.add(entity);
    if (trip) trips.add(trip);
    if (kind === "load")
      for (const t of open) if (t.stops?.some((stop) => stop.load?.id === entity)) trips.add(t.id);
    if (kind === "driver_hours") {
      again(["hours"]);
      // Only the plans this driver is in. One that hasn't been worked out has nothing to be wrong.
      queries.invalidateQueries({
        queryKey: ["plans"],
        predicate: (query) =>
          !driver || !!(query.state.data as HoursPlan | undefined)?.drivers.some((d) => d.id === driver),
      });
    }
    if (/^(trip|load|facility)$/.test(kind) || trip) again(["trip-changes"]);
    if (kind === "load")
      for (const key of [
        ["loads", "one", entity],
        ["routes", "load", entity],
      ])
        again(key);
    // A load says when its trip reached each stop, so what happens to a trip shows on it too.
    if (kind === "trip" || trip)
      for (const key of [
        ["loads", "one"],
        ["routes", "load"],
      ])
        again(key);
    // What is owed changes with an invoice, and with a payment even where only the payment is named.
    if (/^(invoice|payment|receivable)/.test(kind))
      for (const key of ["invoices", "payments", "receivables", "customers"]) again([key]);
    // An invoice is sold, turned down and bought back with nothing else said of it.
    if (/^(factor|customer_factoring|invoice|payment)/.test(kind)) again(["factoring"]);
    // A job and a record name their papers one by one, and nothing else says that one was added.
    if (kind === "document")
      for (const key of [
        ["documents"],
        ["maintenance", "one"],
        ["maintenance", "defects"],
        ["maintenance", "inspections", "one"],
        ["compliance", "one"],
        ["compliance", "lease"],
        ["expenses", "one"],
        ["expenses", "list"],
        ["tips"],
      ])
        again(key);
    if (kind.startsWith("customer")) again(["customers"]);
    // Whether a truck is late goes by the customer's grace.
    if (kind === "customer") for (const key of ["trips", "loads", "plans", "attention"]) again([key]);
    if (kind === "facility_tip") again(["tips"]);
    // A stop shows its facility's address, hours and instructions, and tips say when a place has moved.
    if (kind === "facility")
      for (const key of [
        ["facilities"],
        ["find", "facilities"],
        // They name the place they were left.
        ["trailers"],
        ["tips"],
        ["trips", "one"],
        ["loads", "one"],
      ])
        again(key);
    if (kind === "driver")
      for (const key of [entity, "own", "all", "everyone", "payees", "date", "list"]) again(["drivers", key]);
    // A paper or a permit doesn't say which trip or load it was filed under.
    if (/^(trip|load)$/.test(kind)) again(["history", entity]);
    else if (trip) again(["history", trip]);
    if (/^(invoice|expense|document|scale_ticket|compliance)/.test(kind)) again(["history"]);
    if (kind.startsWith("compliance")) again(["compliance"]);
    // A lease puts a carrier's papers behind its trucks, and trucks say whom they are leased to.
    if (kind === "lease") for (const key of ["compliance", "permit-book", "trucks"]) again([key]);
    // A carrier goes by its customer's name everywhere, and a lease names its trucks.
    if (kind === "customer") for (const key of ["compliance", "permit-book", "trucks"]) again([key]);
    if (kind === "truck") for (const key of ["leases", "lease"]) again(["compliance", key]);
    // What a driver carries goes by the truck they sit in and what is hitched to it.
    if (/^(compliance|truck$|trailer$|trip$|document$)/.test(kind)) again(["permit-book"]);
    // Seats and hitches are kept on the truck, and nothing says that a driver or trailer changed trucks.
    if (kind === "truck") for (const key of ["trucks", "trailers", "drivers"]) again([key]);
    if (kind === "trailer") again(["trailers"]);
    // A fleet says how many are in it.
    if (/^(fleet|driver|truck|trailer)$/.test(kind)) again(["fleets"]);
    if (CLOCK.test(kind)) for (const key of [["settings", "time-zone"], ["receivables"]]) again(key);
    // Trips carry the names of their truck, trailers and drivers.
    if (kind === "truck" || kind === "trailer" || kind === "driver") again(["trips"]);
    if (/^(maintenance|inspection)/.test(kind))
      for (const key of ["maintenance", "trucks", "trailers"]) again([key]);
    // An expense can name a job or a load, and what those cost is worked out from it.
    if (kind === "expense")
      for (const key of [["expenses"], ["maintenance"], ["loads", "one"], ["tolls"]]) again(key);
    // Tolls find their truck by its plate, its transponder and who was in it.
    if (/^(toll_|truck$|trailer$)/.test(kind)) again(["tolls"]);
    if (/^(safety_record|driver_measure)/.test(kind)) for (const key of ["safety", "pay"]) again([key]);
    if (kind === "driver_referral")
      for (const key of [
        ["drivers", "referral"],
        ["pay", "bonuses"],
      ])
        again(key);
    // What is applied, on account or already entered is worked out each time a draft is read.
    if (/^(carrier_statement|load|invoice|payment|expense)/.test(kind)) again(["carrierStatements"]);
    if (/^(settlement|pay_|escrow|per_diem|minimum_pay|driver_away|bonus)/.test(kind))
      for (const key of ["settlements", "pay"]) again([key]);
    // What a driver is paid for days away can be their plan's, their terminal's, or the company's.
    if (kind === "driver" || CLOCK.test(kind))
      for (const what of ["perDiem", "minimum", "bonuses", "plans", "preview"]) again(["pay", what]);
    // A fleet can name the plan that pays its drivers.
    if (kind === "fleet") for (const key of ["pay", "settlements"]) again([key]);
    // A draft is worked out from these each time it is read. Trips change all day, so only the one
    // on screen is read again for them.
    if (kind === "expense" || kind === "driver" || CLOCK.test(kind)) again(["settlements"]);
    if (kind === "trip" || kind === "load" || kind === "invoice") again(["settlements", "one"]);
  }
  for (const queryKey of stale.values()) queries.invalidateQueries({ queryKey });
  // The company's figures add up weeks of records: read again when Home is next opened, not at each change.
  if (changes.some(({ kind, trip }) => trip || /^(trip|load|invoice|expense|truck|customer)/.test(kind)))
    queries.invalidateQueries({ queryKey: ["performance"], refetchType: "none" });
  return readTrips(queries, client, trips);
}

/** Gathers changes, so that a busy minute costs a few reads and not one for each change. */
export function gather(read: (changes: Change[]) => void, soon = 500, atMostEvery = 5_000) {
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let last = 0;
  let changes: Change[] = [];
  return {
    add(change: Change) {
      changes.push(change);
      waiting ??= setTimeout(
        () => {
          waiting = undefined;
          last = Date.now();
          const all = changes;
          changes = [];
          read(all);
        },
        Math.max(soon, last + atMostEvery - Date.now()),
      );
    },
    stop: () => clearTimeout(waiting),
  };
}

/** A stream that opens within this follows the page's own first reads. */
const SLOW = 1_000;
/** What the books are made of, and what is posted to them. */
const BOOKED =
  /^(accounting|company_time_zone|ledger|vendor|bill|bank|invoice|payment|receivable|expense|settlement|pay_|escrow|factor|advance)/;
const text = (value: unknown) => (typeof value === "string" ? value : undefined);

/** Keeps what is on screen up to date with what others change, for whoever may read the journal. */
export function useLive(me: Me) {
  const { session, config } = useInstall();
  const queries = useQueryClient();
  const allowed = can(me, "events.stream");
  useEffect(() => {
    if (!allowed) return;
    const name = `olliefms.live:${config.clientId}@${config.server}:${me.id}`;
    const stopped = new AbortController();
    const channel = new BroadcastChannel(name);
    const gathered = gather((changes) => readChanged(queries, session.client, changes));
    // Nearly any change can add or settle something that needs somebody, and the list costs the server more.
    const attention = gather(() => queries.invalidateQueries({ queryKey: ["attention"] }), 1_000, 30_000);
    // Lists of loads are read whole, so a busy fleet's are read again now and then, not at each change.
    const loads = gather(
      (changes) => {
        if (changes.some(({ kind, trip }) => kind === "load" || kind === "trip" || trip))
          queries.invalidateQueries({
            queryKey: ["loads"],
            predicate: ({ queryKey }) => queryKey[1] !== "one",
          });
      },
      1_000,
      15_000,
    );
    // A fuel tax return is worked out from a quarter's miles and fuel each time it is read.
    const tax = gather(
      (changes) => {
        if (
          changes.some(({ kind }) =>
            /^(ifta|expense|truck$|terminal$|company_time_zone$|compliance)/.test(kind),
          )
        )
          queries.invalidateQueries({ queryKey: ["ifta"] });
      },
      1_000,
      30_000,
    );
    // The books follow money records within a minute or so, and a report adds up a year of them.
    const books = gather(
      (changes) => {
        if (changes.some(({ kind }) => BOOKED.test(kind)))
          queries.invalidateQueries({ queryKey: ["accounting"] });
        // What is delivered and not invoiced or paid stands in the list of what to do before a close.
        else if (changes.some(({ kind }) => kind === "load" || kind === "trip"))
          queries.invalidateQueries({ queryKey: ["accounting", "checklist"] });
      },
      1_000,
      30_000,
    );
    let last: number | undefined;
    const take = (change: Change) => {
      last = change.id;
      gathered.add(change);
      attention.add(change);
      loads.add(change);
      tax.add(change);
      books.add(change);
    };
    channel.onmessage = (e: MessageEvent<Change>) => take(e.data);
    const began = Date.now();
    const hold = async () => {
      const events = session.client.events.stream(
        {},
        {
          signal: stopped.signal,
          ...(last === undefined ? {} : { lastEventId: last }),
          // With no change to resume from, whatever happened before a slow start is only found by reading again.
          onStatus: (status) => {
            if (status === "open" && last === undefined && Date.now() - began > SLOW)
              queries.invalidateQueries();
          },
        },
      );
      for await (const event of events) {
        const trip = text(event.payload.tripId);
        const driver = text(event.payload.driverId);
        const change: Change = {
          id: event.id,
          kind: event.entityKind,
          entity: event.entityId,
          ...(trip ? { trip } : {}),
          ...(driver ? { driver } : {}),
        };
        take(change);
        channel.postMessage(change);
      }
    };
    // Whichever tab holds the lock listens; when it closes, the next one takes over from the last change.
    // A stream the server refuses ends here: the pages still read again on their own timers.
    (navigator.locks ? navigator.locks.request(name, { signal: stopped.signal }, hold) : hold()).catch((e) =>
      noteClosed(queries, e),
    );
    return () => {
      stopped.abort();
      gathered.stop();
      attention.stop();
      loads.stop();
      tax.stop();
      books.stop();
      channel.close();
    };
  }, [allowed, session, config, me.id, queries]);
}
