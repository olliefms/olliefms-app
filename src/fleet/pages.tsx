import { OllieApiError } from "@olliefms/sdk";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router";
import { NotFound, useMe, useTitle } from "../app.js";
import { tripSays, useTripItems } from "../attention/attention.js";
import { leftSays } from "../compliance/model.js";
import { allowed, isOn } from "../features/model.js";
import { MapFrame } from "../map/MapFrame.js";
import { OLD } from "../map/route.js";
import { useDevices } from "../settings/queries.js";
import { healthSays, STATUS as TABLET_STATUS } from "../settings/tablets.js";
import { ago, dayFull, dayOf, when } from "../time.js";
import { DriverHours } from "../trips/Hours.js";
import { routeName, running } from "../trips/model.js";
import { useCan, useNow, useOpenTrips, usePositions, useTrucks } from "../trips/queries.js";
import { TripMap } from "../trips/TripPage.js";
import { Glyph } from "../ui/Glyph.js";
import { Icon } from "../ui/Icon.js";
import { dial } from "../ui/phone.js";
import { Reading } from "../ui/Reading.js";
import { useAllDrivers, useTrailers } from "../ui/units.js";
import { FleetActions } from "./Actions.js";
import { useFleetName } from "./groups.js";
import {
  CLASSED,
  type Driver,
  ENDORSEMENTS,
  fleetPath,
  type Kind,
  nameOf,
  OWNED,
  TAXED,
  type Thing,
  TRAILER_OWNED,
  type Trailer,
  type Truck,
  trailerSays,
  truckSays,
} from "./model.js";
import { mayRead, usePlaceNames, useTerminals, useThing } from "./queries.js";
import { Referral } from "./Referral.js";

const Row = ({ name, children }: { name: string; children: ReactNode }) =>
  children || children === 0 ? (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  ) : null;

/** A driver's, truck's or trailer's name, and the way to its page for whoever may open it. */
export function FleetLink({ kind, id, name }: { kind: Kind; id: string; name: string }) {
  return useCan()(mayRead[kind]) ? <Link to={fleetPath(kind, id)}>{name}</Link> : name;
}

export function FleetPage({ kind }: { kind: Kind }) {
  const { id = "" } = useParams();
  const query = useThing(kind, id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to={`/fleet/${kind}s`}>
          {{ truck: "Trucks", trailer: "Trailers", driver: "Drivers" }[kind]}
        </Link>
      </p>
      <Reading query={query} what={{ truck: "Truck", trailer: "Trailer", driver: "Driver" }[kind]}>
        {query.data && <Detail key={id} kind={kind} thing={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ kind, thing }: { kind: Kind; thing: Thing }) {
  const name = nameOf(kind, thing);
  const today = dayOf(useNow());
  useTitle(name);
  const left = "terminatedOn" in thing && thing.terminatedOn;
  return (
    <>
      <header className="top">
        <div>
          <h1 className="record">{name}</h1>
          <p className="muted">
            {kind === "truck"
              ? truckSays(thing as Truck)
              : kind === "trailer"
                ? trailerSays(thing as Trailer)
                : CLASSED[(thing as Driver).classification]}
          </p>
        </div>
        <FleetActions kind={kind} thing={thing} />
      </header>
      {thing.archived && <p className="old">Archived{thing.archivedAt && ` ${when(thing.archivedAt)}`}</p>}
      {left && (
        <p className="old">
          {left <= today ? "Left" : "Leaves"} the company {dayFull(left, today)}.
        </p>
      )}
      {"outOfService" in thing && thing.outOfService && (
        <p className="old">
          Out of service{thing.outOfServiceAt && ` since ${when(thing.outOfServiceAt)}`}.{" "}
          {thing.outOfServiceReason}
        </p>
      )}
      {"needsReview" in thing && thing.needsReview && (
        <p className="old">Added by a driver. Confirm the details.</p>
      )}
      <div className="trip">
        <div>
          {kind === "truck" ? (
            <>
              <TruckNow truck={thing as Truck} />
              <TruckMap truck={thing as Truck} />
            </>
          ) : kind === "trailer" ? (
            <TrailerNow trailer={thing as Trailer} />
          ) : (
            <>
              <DriverNow driver={thing as Driver} />
              {!thing.archived && !(left && left <= today) && <HoursNow driver={thing as Driver} />}
            </>
          )}
          <Trips kind={kind} id={thing.id} />
        </div>
        <div>
          {kind === "driver" ? (
            <AboutDriver driver={thing as Driver} />
          ) : (
            <AboutUnit kind={kind} unit={thing as Truck | Trailer} />
          )}
          {thing.notes && (
            <section className="card">
              <h2>Notes</h2>
              <p className="notes">{thing.notes}</p>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function TruckNow({ truck }: { truck: Truck }) {
  const may = useCan();
  const now = useNow();
  const drivers = useAllDrivers();
  const trailers = useTrailers();
  const seen = usePositions().data?.find((p) => p.truck.id === truck.id);
  const tablets = useDevices().data?.filter((one) => one.truckId === truck.id && one.status !== "revoked");
  const names = new Map(drivers.data?.map((driver) => [driver.id, driver.name]));
  const units = new Map(trailers.data?.map((trailer) => [trailer.id, trailer]));
  return (
    <section className="card">
      <h2>Now</h2>
      <dl className="facts">
        <Row name={truck.driverIds.length > 1 ? "Drivers" : "Driver"}>
          {truck.driverIds.length
            ? truck.driverIds.map((id, i) => (
                <span key={id}>
                  {i > 0 && " and "}
                  <FleetLink kind="driver" id={id} name={names.get(id) ?? "Driver"} />
                </span>
              ))
            : "None"}
        </Row>
        <Row name={truck.trailerIds.length > 1 ? "Trailers" : "Trailer"}>
          {truck.trailerIds.length
            ? truck.trailerIds.map((id, i) => (
                <span key={id}>
                  {i > 0 && ", "}
                  <FleetLink kind="trailer" id={id} name={units.get(id)?.unitNumber ?? "Trailer"} />
                </span>
              ))
            : "None"}
        </Row>
        {may("positions.latest") && (
          <Row name="Location">
            {seen
              ? [seen.near && `Near ${seen.near}`, ago(seen.position.recordedAt, now)]
                  .filter(Boolean)
                  .join(", ")
              : "No position"}
          </Row>
        )}
        {tablets?.map((tablet) => (
          <Row key={tablet.id} name="Tablet">
            {[tablet.name, TABLET_STATUS[tablet.status], healthSays(tablet, now)].filter(Boolean).join(" · ")}
          </Row>
        ))}
      </dl>
    </section>
  );
}

/** Where the truck is, with the trip it is on. */
function TruckMap({ truck }: { truck: Truck }) {
  const now = useNow();
  const at = usePositions().data?.find((p) => p.truck.id === truck.id)?.position;
  const trips = useOpenTrips().data?.trips.filter((trip) => trip.truck?.id === truck.id && running(trip));
  const trip = trips?.find(({ status }) => status === "in_transit") ?? trips?.[0];
  if (trip) return <TripMap trip={trip} now={now} />;
  if (!at) return null;
  const { lat, lng } = at;
  return (
    <div className="card flush">
      <MapFrame
        still
        label={`Map of truck ${truck.unitNumber}`}
        scene={{
          trucks: [
            {
              id: truck.id,
              label: truck.unitNumber,
              description: `Truck ${truck.unitNumber}`,
              lat,
              lng,
              tone: "quiet",
              old: now - Date.parse(at.recordedAt) > OLD,
              chosen: false,
            },
          ],
          places: [],
          lines: [],
          credit: null,
        }}
        fit={[{ lat, lng }]}
        fitKey={`${lat},${lng}`}
      >
        <Link className="button expand" to={`/map?truck=${truck.id}`}>
          <Glyph>Open live map</Glyph>
        </Link>
      </MapFrame>
    </div>
  );
}

function TrailerNow({ trailer }: { trailer: Trailer }) {
  const trucks = useTrucks(!!trailer.truckId);
  const truck = trucks.data?.find(({ id }) => id === trailer.truckId);
  const { droppedFacilityId } = trailer;
  const place = usePlaceNames([droppedFacilityId]).get(droppedFacilityId ?? "");
  return (
    <section className="card">
      <h2>Now</h2>
      <dl className="facts">
        <Row name="Hooked to">
          {trailer.truckId ? (
            <FleetLink
              kind="truck"
              id={trailer.truckId}
              name={truck ? `Truck ${truck.unitNumber}` : "Truck"}
            />
          ) : (
            "No truck"
          )}
        </Row>
        <Row name="Dropped">{trailer.droppedAt && when(trailer.droppedAt)}</Row>
        <Row name="Left at">
          {!trailer.truckId &&
            trailer.droppedAt &&
            (place ?? (droppedFacilityId ? "Saved location" : "Not set"))}
        </Row>
      </dl>
    </section>
  );
}

function DriverNow({ driver }: { driver: Driver }) {
  const pays = useCan()("payAdjustments.list");
  const trucks = useTrucks(!!driver.truckId);
  const truck = trucks.data?.find(({ id }) => id === driver.truckId);
  return (
    <section className="card">
      <h2>Now</h2>
      <dl className="facts">
        <Row name="Truck">
          {driver.truckId ? (
            <FleetLink kind="truck" id={driver.truckId} name={truck?.unitNumber ?? "Assigned truck"} />
          ) : (
            "None"
          )}
        </Row>
        <Row name="Phone">{driver.phone && <a href={dial(driver.phone)}>{driver.phone}</a>}</Row>
        <Row name="Email">
          {driver.email && <a href={`mailto:${encodeURIComponent(driver.email)}`}>{driver.email}</a>}
        </Row>
        <Row name="Pay">{pays && <Link to={`/driver-pay/drivers/${driver.id}`}>View pay</Link>}</Row>
      </dl>
    </section>
  );
}

function HoursNow({ driver }: { driver: Driver }) {
  if (!useCan()("hos.available")) return null;
  return (
    <section className="card">
      <h2>Hours</h2>
      <div>
        <DriverHours driver={driver} />
      </div>
    </section>
  );
}

/** The trips it is on that aren't closed. */
function Trips({ kind, id }: { kind: Kind; id: string }) {
  const may = useCan();
  const now = useNow();
  const open = useOpenTrips();
  const items = useTripItems();
  if (!may("trips.list")) return null;
  const trips = (open.data?.trips ?? []).filter((trip) =>
    kind === "truck"
      ? trip.truck?.id === id
      : (kind === "driver" ? trip.drivers : trip.trailers).some((one) => one.id === id),
  );
  return (
    <section className="card list">
      <h2>Trips</h2>
      <Reading query={open} what="Trips">
        <ul>
          {trips.map((trip) => {
            const { title, tone } = tripSays(trip, items.get(trip.id), now);
            const route = routeName(trip);
            // The line above has just said the route.
            const says = title === route ? "" : title.replace(`, ${route}`, "");
            return (
              <li key={trip.id}>
                <Link to={`/trips/${trip.id}`}>
                  {trip.tripNumber}, {route}
                </Link>
                {says && <p className={`say tone-${tone}`}>{says}</p>}
              </li>
            );
          })}
        </ul>
        {!trips.length && <p className="muted">No open trip.</p>}
      </Reading>
    </section>
  );
}

function useHome(id: string | null): string | null | undefined {
  const terminals = useTerminals();
  return id && terminals.data?.find((terminal) => terminal.id === id)?.name;
}

function AboutUnit({ kind, unit }: { kind: "truck" | "trailer"; unit: Truck | Trailer }) {
  const may = useCan();
  const me = useMe();
  const today = dayOf(useNow());
  const home = useHome(unit.terminalId);
  const fleetName = useFleetName();
  const truck = kind === "truck" ? (unit as Truck) : undefined;
  return (
    <section className="card">
      <h2>Details</h2>
      <dl className="facts">
        <Row name="Owner">
          {[truck ? OWNED[truck.ownership] : TRAILER_OWNED[(unit as Trailer).ownership], unit.ownerName]
            .filter(Boolean)
            .join(", ")}
        </Row>
        <Row name="Home terminal">{home}</Row>
        <Row name="Fleet">{fleetName(unit)}</Row>
        <Row name="Year and make">{!truck && [unit.year, unit.make].filter(Boolean).join(" ")}</Row>
        <Row name="VIN">{unit.vin}</Row>
        <Row name="Plate">{[unit.plate, unit.plateState].filter(Boolean).join(", ")}</Row>
        <Row name="Annual inspection due">{unit.inspectionDueOn && dayFull(unit.inspectionDueOn, today)}</Row>
        <Row name="Registration expires">
          {unit.registrationExpiresOn && dayFull(unit.registrationExpiresOn, today)}
        </Row>
        {truck && (
          <>
            <Row name="Sleeper">
              {truck.sleeperBerth === null ? "Not set" : truck.sleeperBerth ? "Yes" : "No"}
            </Row>
            <Row name="Fuel tax">{isOn(me, "ifta") && TAXED[truck.iftaCoverage]}</Row>
            <Row name="Axles">{truck.axles}</Row>
            <Row name="Registered weight">
              {truck.registeredWeightLbs && `${truck.registeredWeightLbs.toLocaleString("en-US")} lb`}
            </Row>
          </>
        )}
      </dl>
      <p className="actions">
        {may("maintenance.list") && <Link to={`/maintenance/${kind}s/${unit.id}`}>Maintenance</Link>}
        {allowed(me, "compliance.records.list") && (
          <Link to={`/compliance/${kind}s/${unit.id}`}>Compliance</Link>
        )}
      </p>
    </section>
  );
}

/** The day a paper runs out, and how soon where that is near. */
export function Until({ on, today, brief }: { on: string; today: string; brief?: boolean }) {
  const { title, tone } = leftSays(on, today);
  return (
    <>
      {brief ? dayFull(on, today).replace(/^\w+, /, "") : dayFull(on, today)}
      {tone !== "quiet" && (
        <>
          {" · "}
          <span className={`say tone-${tone}`}>{title}</span>
        </>
      )}
    </>
  );
}

const said = (value: boolean | null, yes: string, no: string) => (value === null ? "" : value ? yes : no);

/** What is on file about a driver. `own`: read by the driver themselves. */
export function AboutDriver({ driver, own = false }: { driver: Driver; own?: boolean }) {
  const me = useMe();
  const today = dayOf(useNow());
  const home = useHome(driver.terminalId);
  const fleetName = useFleetName();
  const address = driver.mailingAddress;
  const contact = driver.emergencyContact;
  return (
    <>
      <section className="card">
        <h2>License and medical card</h2>
        <dl className="facts">
          <Row name="License">
            {[driver.cdlClass && `Class ${driver.cdlClass}`, driver.licenseState, driver.licenseNumber]
              .filter(Boolean)
              .join(", ") || "Not entered"}
          </Row>
          <Row name="Expires">
            {driver.licenseExpiresOn && <Until on={driver.licenseExpiresOn} today={today} />}
          </Row>
          <Row name="Endorsements">
            {driver.cdlEndorsements.map((letter) => ENDORSEMENTS[letter]).join(", ")}
          </Row>
          <Row name="Medical card expires">
            {driver.medicalCardExpiresOn ? (
              <Until on={driver.medicalCardExpiresOn} today={today} />
            ) : (
              "Not entered"
            )}
          </Row>
        </dl>
        {allowed(me, "compliance.records.list") && (
          <p>
            <Link to={`/compliance/drivers/${driver.id}`}>Compliance</Link>
          </p>
        )}
      </section>
      <section className="card">
        <h2>Details</h2>
        <dl className="facts">
          <Row name="Home terminal">{home}</Row>
          <Row name="Fleet">{fleetName(driver)}</Row>
          <Row name="Hired">{driver.hiredOn && dayFull(driver.hiredOn, today)}</Row>
          {!own && <Referral driver={driver} />}
          <Row name="Date of birth">{driver.dateOfBirth && dayFull(driver.dateOfBirth, today)}</Row>
          <Row name="Address">
            {address &&
              [address.line1, address.line2, address.city, address.state, address.postalCode]
                .filter(Boolean)
                .join(", ")}
          </Row>
          <Row name="Preferences">
            {[
              said(driver.hasPet, "Travels with a pet", "No pet"),
              said(driver.smokes, "smokes or vapes", "doesn't smoke"),
            ]
              .filter(Boolean)
              .join(", ")}
          </Row>
          <Row name="Emergency contact">
            {contact && (
              <>
                {[contact.name, contact.relationship].filter(Boolean).join(", ")}{" "}
                <a className="call" href={dial(contact.phone)}>
                  <Icon name="phone" size={16} /> {contact.phone}
                </a>
              </>
            )}
          </Row>
          <Row name="User account">{!own && (driver.principalId ? "Linked" : "Not linked")}</Row>
        </dl>
      </section>
    </>
  );
}
