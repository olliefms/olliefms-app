import { type OllieClient, reach } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useId, useState } from "react";
import { Link } from "react-router";
import { useInstall, useMe } from "../app.js";
import { hoursSay } from "../facilities/hours.js";
import { paper } from "../loads/model.js";
import { useSaveAbout } from "../save.js";
import { dayOf, duration, when } from "../time.js";
import { AddTip, StopTips, tipsOf, useTripTips } from "../tips/Tips.js";
import { Copy } from "../ui/Copy.js";
import { DocumentList, fileNames, ScanBox } from "../ui/Documents.js";
import { graceOf } from "../ui/Grace.js";
import { Icon } from "../ui/Icon.js";
import { dial } from "../ui/phone.js";
import { say } from "../ui/Said.js";
import { Sheet, Zoned } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { StopTime } from "./Actions.js";
import { CallList, useCheckCalls } from "./CheckCalls.js";
import { EditBooking, EditStop } from "./EditStop.js";
import {
  appointment,
  changesAt,
  currentStop,
  expected,
  type HoursPlan,
  hasNotes,
  ISSUES,
  KIND,
  leftToDrive,
  maySkip,
  milesSay,
  numberName,
  papersAt,
  place,
  running,
  SERVICE,
  type Stop,
  stopTitle,
  type Trip,
  withinGrace,
} from "./model.js";
import { useCan, useHolds } from "./queries.js";
import { mapsLink, streetOf } from "./Site.js";

type Planned = HoursPlan["stops"][number];

/** The number to give at the gate, ready to copy. */
export function StopNumber({ stop }: { stop: Stop }) {
  const { reference } = stop;
  if (!reference) return null;
  const name = numberName(stop);
  return (
    <span className="stop-number">
      {name} <Copy value={reference} what={name.toLowerCase()} />
    </span>
  );
}

/** One stop: a line or two of what matters now, and the rest of it when opened. */
export function StopStep(props: {
  trip: Trip;
  stop: Stop;
  planned?: Planned | undefined;
  /** What is left to it by road, as the map says too. The plan only estimates it. */
  miles?: number | null | undefined;
  now: number;
  open: boolean;
  toggle: () => void;
}) {
  const { trip, stop, planned, now, open, toggle } = props;
  const details = useId();
  const zone = stop.timezone;
  const time = stop.actualArrival ?? stop.eta ?? planned?.arriveAt ?? stop.appointmentStart;
  const source = stop.actualArrival ? "" : stop.eta ? "ETA" : planned ? "Estimated" : time ? "Due" : "";
  const measured = props.miles !== undefined;
  const miles = (measured ? props.miles : planned?.miles) ?? 0;
  // Between here and its next stop the plan only guesses how far the truck has come.
  const toNext = running(trip) && currentStop(trip)?.id === stop.id;
  const left = planned && leftToDrive(planned.hoursOnArrival);
  const { doubt, passed } = stop.actualArrival ? { doubt: "", passed: false } : expected(stop, planned, now);
  const facts = [
    KIND[stop.type],
    stop.load?.loadNumber,
    stop.facility && `${stop.facility.city}, ${stop.facility.state}`,
    stop.skipped && "Skipped",
    stop.actualDeparture && `Left ${when(stop.actualDeparture, zone, now)}`,
    stop.lateMinutes ? `Arrived ${duration(stop.lateMinutes)} late` : "",
    !["cancelled", "completed"].includes(trip.status) && withinGrace(stop, now) && "Within grace",
    !stop.actualDeparture && !stop.skipped && appointment(stop, now),
    !stop.actualArrival &&
      Math.round(miles) > 0 &&
      `${toNext && !measured ? "about " : ""}${milesSay(miles)}`,
    !stop.actualArrival && left && `${left} on arrival`,
  ].filter(Boolean);
  const late = !stop.actualArrival && !!stop.runningLateMinutes;
  const off = trip.status === "cancelled";
  const planLate = !stop.actualArrival && !doubt && !late && planned ? planned.lateMinutes : 0;
  const problems = [
    late && `${duration(stop.runningLateMinutes ?? 0)} late`,
    !off && !stop.skipped && passed && "ETA passed",
    planLate > 0 && `About ${duration(planLate)} late at current hours`,
    !off && stop.etaOpensAt && `Closed at ETA, opens ${when(stop.etaOpensAt, zone, now)}`,
    ...(off || stop.actualArrival ? [] : stop.facilityIssues.map((issue) => ISSUES[issue])),
    doubt,
  ].filter(Boolean);
  const noted = hasNotes(stop);
  const { data: known } = useTripTips(trip.id);
  // What could hurt somebody on the way there shows before the stop is opened.
  const hazards =
    off || stop.skipped || stop.actualDeparture
      ? []
      : tipsOf(known, stop.id).filter(({ topic }) => topic === "hazard");
  return (
    <li
      className={`step${stop.actualDeparture ? " done" : ""}${stop.actualArrival && !stop.actualDeparture ? " here" : ""}`}
    >
      <span className={`time${late ? " late" : ""}`}>
        {source && <small>{source} </small>}
        {time ? when(time, zone, now) : "No time"}
      </span>
      <i />
      <div>
        <button
          type="button"
          className="stop-title"
          aria-expanded={open}
          aria-controls={open ? details : undefined}
          onClick={toggle}
        >
          <strong>{stopTitle(stop)}</strong>
          {noted && !open && (
            <span className="noted" title="Has notes">
              <Icon name="note" size={15} />
              <span className="hidden">, has notes</span>
            </span>
          )}
          <Icon name="next" size={14} />
        </button>
        <p className="muted">
          <StopNumber stop={stop} />
          {stop.reference && facts.length > 0 && " · "}
          {facts.join(" · ")}
        </p>
        {problems.length > 0 && <p className="late">{problems.join(" · ")}</p>}
        {!open &&
          hazards.map(({ id, text }) => (
            <p key={id} className="late">
              Hazard: {text ?? "see tips"}
            </p>
          ))}
        {stop.load?.hazmat && !stop.actualDeparture && !stop.skipped && (
          <p>
            <strong>Hazmat, placarded</strong>
          </p>
        )}
      </div>
      {open && (
        <div className="stop-details" id={details}>
          <Details trip={trip} stop={stop} planned={planned} now={now} />
        </div>
      )}
    </li>
  );
}

const BY = { geofence: " (geofence)", manual: "" };

function Details(props: { trip: Trip; stop: Stop; planned: Planned | undefined; now: number }) {
  const { trip, stop, planned, now } = props;
  const zone = stop.timezone;
  const reached = reach(useMe(), "loads.get");
  const { facility, load, loadStop } = stop;
  const at = (iso: string) => when(iso, zone, now);
  // The stop's own row, right above, already gives the ETA, the plan's doubt of it, and an open appointment.
  const over = !!stop.actualDeparture || stop.skipped;
  const plannedToo =
    !stop.actualArrival &&
    planned &&
    stop.eta &&
    !expected(stop, planned, now).doubt &&
    at(planned.arriveAt) !== at(stop.eta);
  const opens = useCan()("facilities.get");
  // The title gives way to the stop's own name, so the place is named here.
  const named = facility && (opens || facility.name !== (stop.label ?? stop.name)) ? facility : null;
  const hours = stop.facilityHours && hoursSay(stop.facilityHours, dayOf(now, zone));
  const lines = (words: (string | null | undefined | false)[]) =>
    words.filter(Boolean).map((line) => <p key={String(line)}>{line}</p>);
  const rows: { name: ReactNode; key: string; says: ReactNode; wide?: boolean }[] = [
    {
      key: "Facility",
      name: named ? "Facility" : "Address",
      wide: true,
      says: facility && (
        <>
          {named && (
            <>
              {opens ? <Link to={`/facilities/${named.id}`}>{named.name}</Link> : named.name}
              {" · "}
            </>
          )}
          <a className="address" href={mapsLink(facility)} target="_blank" rel="noreferrer">
            {streetOf(facility)}
          </a>
        </>
      ),
    },
    {
      key: "Arrived",
      name: "Arrived",
      says: stop.actualArrival && `${at(stop.actualArrival)}${BY[stop.arrivalSource ?? "manual"]}`,
    },
    {
      key: "Left",
      name: "Left",
      says:
        stop.actualDeparture &&
        `${at(stop.actualDeparture)}${BY[stop.departureSource ?? "manual"]}${stop.dwellMinutes === null ? "" : `, after ${duration(stop.dwellMinutes)}`}`,
    },
    {
      key: "Appointment",
      name: load ? "Appointment" : "Planned",
      says:
        over &&
        (stop.appointmentStart || stop.unscheduled) &&
        appointment(stop, now)?.replace(/^(Appointment|Planned) /, ""),
    },
    {
      key: "Grace",
      name: "Arrival grace",
      says: (stop.appointmentStart || stop.arrivalGrace?.source === "stop") && graceOf(stop.arrivalGrace),
    },
    { key: "Service", name: "Service", says: stop.serviceType && SERVICE[stop.serviceType] },
    { key: "Hours", name: "From driver's hours", says: plannedToo && at(planned.arriveAt) },
    {
      key: "Load",
      name: "Load",
      says: load && reached === "all" && <Link to={`/loads/${load.id}`}>{load.loadNumber}</Link>,
    },
    {
      key: "Open",
      name: <Zoned words="Hours" zone={zone} />,
      wide: true,
      says:
        (hours?.length || stop.appointmentRequired !== null) &&
        lines([
          ...(hours ?? []),
          stop.appointmentRequired !== null &&
            (stop.appointmentRequired ? "Appointment required" : "No appointment needed"),
        ]),
    },
    {
      key: "Contacts",
      name: facility?.contacts.length === 1 ? "Contact" : "Contacts",
      wide: true,
      says:
        !!facility?.contacts.length &&
        facility.contacts.map(({ name, role, phone: number }) => (
          <p key={`${name} ${number}`}>
            {[name, role].filter(Boolean).join(", ")} <a href={dial(number)}>{number}</a>
          </p>
        )),
    },
    ...[
      ["Driver instructions", facility?.driverInstructions],
      ["Load instructions", load?.specialInstructions],
      ["Driver notes", stop.notes],
      ["Internal notes", loadStop?.notes],
    ].map(([name, words]) => ({
      key: name ?? "",
      name,
      wide: true,
      says: words && <p className="notes">{words}</p>,
    })),
  ];
  return (
    <>
      <dl className="stop-facts">
        {rows.map(
          ({ key, name, says, wide }) =>
            says && (
              <div key={key} className={wide ? "wide" : undefined}>
                <dt>{name}</dt>
                <dd>{says}</dd>
              </div>
            ),
        )}
      </dl>
      <StopActions trip={trip} stop={stop} now={now} />
      <StopTips trip={trip} stop={stop} now={now} />
      <Calls trip={trip} stop={stop} now={now} />
      <Papers trip={trip} stop={stop} />
    </>
  );
}

function Calls({ trip, stop, now }: { trip: Trip; stop: Stop; now: number }) {
  const { query } = useCheckCalls(trip.id);
  const calls = query.data?.filter((call) => call.tripStopId === stop.id);
  if (!calls?.length) return null;
  return (
    <div>
      <h3>Check calls</h3>
      <CallList calls={calls} now={now} />
    </div>
  );
}

/** The papers of this stop: those hung on it, and the load's own that belong at such a stop. */
function Papers({ trip, stop }: { trip: Trip; stop: Stop }) {
  const { client } = useInstall().session;
  const allowed = useCan()("documents.list");
  const { load, loadStop } = stop;
  const query = useQuery({
    queryKey: ["documents", "stop", stop.id, load?.id, loadStop?.id],
    enabled: allowed,
    queryFn: async ({ signal }) => {
      const asked: Parameters<OllieClient["documents"]["list"]>[0][] = [
        { tripStopId: stop.id },
        ...(loadStop ? [{ loadStopId: loadStop.id }] : []),
        ...(load ? [{ loadId: load.id }] : []),
      ];
      const found = await Promise.all(
        asked.map(async (link) => (await client.documents.list({ ...link, limit: 100 }, { signal })).items),
      );
      return found.flat();
    },
  });
  if (!allowed) return null;
  return (
    <DocumentList
      within
      documents={papersAt(stop, trip.stops ?? [], query.data ?? []).map((document) => ({ document }))}
      pending={query.isPending}
      error={query.data ? null : query.error}
    />
  );
}

const TYPES = {
  pickup: ["bol", "scale_ticket", "lumper_receipt", "other"],
  delivery: ["pod", "bol", "lumper_receipt", "other"],
  own: ["receipt", "fuel_receipt", "scale_ticket", "parking_receipt", "toll_receipt", "other"],
} as const;

function AddPaper({ trip, stop, close }: { trip: Trip; stop: Stop; close: () => void }) {
  const { client } = useInstall().session;
  const types = TYPES[stop.type === "pickup" || stop.type === "delivery" ? stop.type : "own"];
  const [type, setType] = useState<string>(types[0]);
  const [files, setFiles] = useState<File[]>([]);
  // The key goes by what can be compared: a file by itself says nothing.
  const save = useSaveAbout(["documents", "loads", "attention"], (_: string[], idempotencyKey) =>
    client.documents.create(
      {
        metadata: {
          type: type as (typeof types)[number],
          // On its load too, where billing looks for it.
          links: [
            { kind: "tripStop", id: stop.id },
            ...(stop.load ? [{ kind: "load" as const, id: stop.load.id }] : []),
            // Another trip that takes the stop over finds it by this.
            ...(stop.loadStop ? [{ kind: "loadStop" as const, id: stop.loadStop.id }] : []),
          ],
        },
        pages: files,
      },
      { idempotencyKey },
    ),
  );
  return (
    <Sheet
      title={`Add document, ${place(stop, trip)}`}
      submit="Add"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate([type, ...fileNames(files)], {
          onSuccess: () => {
            say(`${paper(type)} added.`);
            close();
          },
        })
      }
    >
      <label className="field">
        Document type
        <select value={type} onChange={(e) => setType(e.target.value)}>
          {types.map((value) => (
            <option key={value} value={value}>
              {paper(value)}
            </option>
          ))}
        </select>
      </label>
      <ScanBox label="PDF or page images" required onChange={setFiles} />
    </Sheet>
  );
}

function StopActions({ trip, stop, now }: { trip: Trip; stop: Stop; now: number }) {
  const may = useCan();
  const office = useHolds()("stops:write");
  const at = place(stop, trip);
  const { record, times, notes, booking, booked } = changesAt(trip, stop, office);
  const mayUpdate = may("trips.updateStop");
  return (
    <div className="actions">
      {record && mayUpdate && (
        <Opens about={at} sheet={(close) => <StopTime trip={trip} stop={stop} close={close} />}>
          {stop.actualArrival ? "Record departure" : "Record arrival"}
        </Opens>
      )}
      {(times || notes) && mayUpdate && (
        <Opens
          about={at}
          sheet={(close) => <EditStop trip={trip} stop={stop} times={times} notes={notes} close={close} />}
        >
          {times && notes ? "Edit times and notes" : times ? "Edit times" : "Edit driver notes"}
        </Opens>
      )}
      {booking && may("loads.updateStop") && (
        <Opens about={at} sheet={(close) => <EditBooking trip={trip} stop={stop} close={close} />}>
          {!booked
            ? "Edit appointment and number"
            : stop.arrivalGrace
              ? "Edit number, grace and internal notes"
              : "Edit number and internal notes"}
        </Opens>
      )}
      {may("documents.create") && trip.status !== "cancelled" && !stop.skipped && (
        <Opens about={at} sheet={(close) => <AddPaper trip={trip} stop={stop} close={close} />}>
          Add document
        </Opens>
      )}
      <AddTip trip={trip} stop={stop} now={now} />
      <Skip trip={trip} stop={stop} />
    </div>
  );
}

/** Passes a stop by, or takes that back: until the truck has reached it, or one after it. */
function Skip({ trip, stop }: { trip: Trip; stop: Stop }) {
  const { client } = useInstall().session;
  if (!useHolds()("stops:write") || !maySkip(trip, stop)) return null;
  const at = place(stop, trip);
  const { skipped } = stop;
  const others = trip.stops?.filter((s) => s.id !== stop.id && !s.skipped) ?? [];
  // A trip ends with its last stop, unless that is only a point on the way.
  const last =
    others.length > 0 && others.every((s) => s.actualDeparture) && others.at(-1)?.type !== "waypoint";
  const words = skipped
    ? `Restores the stop.${trip.status === "delivered" ? " Trip returns to in transit. A dispatched next trip stays dispatched." : ""}`
    : [
        trip.loadedMilesSource === "calculated" || trip.deadheadMilesSource === "calculated"
          ? "Miles are recalculated."
          : "Entered miles don't change.",
        stop.load && `Add it to another trip: load ${stop.load.loadNumber} still needs it.`,
        last && "Last stop: this marks the trip delivered and dispatches the next planned trip.",
      ]
        .filter(Boolean)
        .join(" ");
  return (
    <Opens
      about={at}
      sheet={(close) => (
        <Sure
          title={skipped ? `Restore stop ${at}?` : `Skip ${at}?`}
          submit={skipped ? "Restore" : "Skip"}
          dismiss="Cancel"
          words={words}
          done={skipped ? `${at} restored.` : `${at} is skipped.`}
          change={(idempotencyKey) =>
            client.trips.updateStop(trip.id, stop.id, { skipped: !skipped }, { idempotencyKey })
          }
          reads={["trips", "plans", "routes", "loads", "attention"]}
          close={close}
        />
      )}
    >
      {skipped ? "Restore stop" : "Skip stop"}
    </Opens>
  );
}
