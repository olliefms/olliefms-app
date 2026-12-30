import { OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { Link, Route, Routes, useNavigate, useParams } from "react-router";
import { NotFound, useInstall, useTitle } from "../app.js";
import { MapFrame } from "../map/MapFrame.js";
import { dayOf, MINUTE } from "../time.js";
import type { Tip } from "../tips/model.js";
import { TipList, TipSheet, useTipOffice } from "../tips/Tips.js";
import { useCan, useNow } from "../trips/queries.js";
import { mapsLink, streetOf } from "../trips/Site.js";
import { useAsked } from "../ui/asked.js";
import { Fact, FactGroup, FactGroups } from "../ui/Facts.js";
import { Glyph } from "../ui/Glyph.js";
import { Notes } from "../ui/Notes.js";
import { Paged, usePages } from "../ui/Pages.js";
import { dial } from "../ui/phone.js";
import { Reading } from "../ui/Reading.js";
import { Zoned } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { type Column, Flag, Table } from "../ui/Table.js";
import { zoneName } from "../ui/zones.js";
import type { Facility } from "./draft.js";
import { FacilityForm } from "./FacilityForm.js";
import { hoursSay } from "./hours.js";

/** Why a facility isn't on the map, or nothing. */
const LOST: Partial<Record<Facility["geocode"]["status"], string>> = {
  not_found: "Address not found on the map",
  failed: "Address lookup failed",
};
/** What somebody looks a place up for: where it is, when it is open and whom to call. */
const facilityColumns = (today: string): Column<Facility>[] => [
  {
    name: "Facility",
    sort: "name",
    cell: ({ id, name, geocode }) => (
      <>
        <Link to={`/facilities/${id}`}>{name}</Link>
        {LOST[geocode.status] && <Flag>{LOST[geocode.status]}</Flag>}
      </>
    ),
  },
  { name: "City", sort: "city", cell: ({ address }) => `${address.city}, ${address.state}` },
  { name: "Address", cell: ({ address }) => address.line1 },
  {
    name: "Hours",
    cell: ({ hours }) =>
      hours &&
      hoursSay({ ...hours, exceptions: hours.exceptions.filter(({ date }) => date === today) }, today).map(
        (line) => <div key={line}>{line}</div>,
      ),
  },
  {
    name: "Appointment",
    cell: ({ appointmentRequired: required }) =>
      required === null ? null : required ? "Required" : "Not required",
  },
  {
    name: "Phone",
    cell: ({ contacts }) => {
      const phone = contacts.find((contact) => contact.phone)?.phone;
      return phone && <a href={dial(phone)}>{phone}</a>;
    },
  },
  { name: "Tags", cell: ({ tags }) => tags.join(", ") },
];
const READS = ["facilities", "find", "tips", "attention", "trips", "loads", "trailers"];

function List() {
  const { client } = useInstall().session;
  const may = useCan();
  const { params, q, set, box } = useAsked();
  const archived = params.get("archived") === "true";
  useTitle("Facilities");
  const facilities = usePages({
    queryKey: ["facilities", "all", archived, q],
    sorts: ["name", "city"],
    usual: "name",
    read: (paging, options) =>
      client.facilities.list(
        {
          archived: archived ? "true" : "false",
          ...(q ? { q } : {}),
          ...paging,
        },
        options,
      ),
  });
  const { rows } = facilities;
  return (
    <>
      <header className="top">
        <h1>Facilities</h1>
        {may("facilities.create") && (
          <div className="actions">
            <Link className="button" to="/facilities/new">
              <Glyph>New facility</Glyph>
            </Link>
          </div>
        )}
      </header>
      <ToReview />
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={200} placeholder="Name, city or address" {...box} />
        </label>
        <label className="field">
          Show
          <select value={archived ? "true" : ""} onChange={(e) => set("archived", e.target.value)}>
            <option value="">Active</option>
            <option value="true">Archived</option>
          </select>
        </label>
      </search>
      <Paged list={facilities} what="Facilities">
        <Table
          title="Facilities"
          columns={facilityColumns(dayOf(useNow()))}
          rows={rows}
          sorting={facilities.sorting}
          empty="No facilities found."
        />
      </Paged>
    </>
  );
}

/** As many tips as are shown at once for review. */
const REVIEWED = 200;

/** Tips somebody doubts, and new hazards, by facility. */
function ToReview() {
  const { client } = useInstall().session;
  const office = useTipOffice();
  const allowed = useCan()("facilityTips.list") && office;
  const now = useNow();
  const { data, error } = useQuery({
    queryKey: ["tips", "review"],
    refetchInterval: 2 * MINUTE,
    enabled: allowed,
    queryFn: ({ signal }) => client.facilityTips.list({ needsReview: "true", limit: REVIEWED }, { signal }),
  });
  if (!allowed) return null;
  if (error && !data)
    return (
      <p className="problem" role="alert">
        Tips to review couldn't be loaded. {error.message}
      </p>
    );
  if (!data?.items.length) return null;
  const by = new Map<string, Tip[]>();
  for (const tip of data.items) by.set(tip.facilityId, [...(by.get(tip.facilityId) ?? []), tip]);
  return (
    <section className="card">
      <h2>
        Tips to review ({data.items.length}
        {data.nextCursor && "+"})
      </h2>
      {[...by].map(([id, tips]) => (
        <div key={id}>
          <h3>
            <Link to={`/facilities/${id}`}>{tips[0]?.facilityName ?? "Facility"}</Link>
          </h3>
          <TipList tips={tips} now={now} />
        </div>
      ))}
    </section>
  );
}

function useFacility(id: string, fresh = false) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["facilities", id],
    refetchOnMount: fresh ? "always" : true,
    // Found on the map a moment after it is saved.
    refetchInterval: ({ state }) =>
      state.data?.geocode.status === "pending" && state.dataUpdateCount < 20 ? 3_000 : false,
    queryFn: () => client.facilities.get(id),
  });
}

function Page() {
  const { id = "" } = useParams();
  const query = useFacility(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/facilities">Facilities</Link>
      </p>
      <Reading query={query} what="Facility">
        {query.data && <Detail facility={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ facility }: { facility: Facility }) {
  const now = useNow();
  const { appointmentRequired, timezone, contacts } = facility;
  const hours = facility.hours && hoursSay(facility.hours, dayOf(now, timezone ?? undefined));
  useTitle(facility.name);
  return (
    <>
      <header className="top">
        <h1>{facility.name}</h1>
        <Actions facility={facility} />
      </header>
      {facility.archived && <p className="old">Archived: not offered for new stops.</p>}
      <div className="trip">
        <div>
          <section className="card">
            <h2>Address and hours</h2>
            <FactGroups>
              <FactGroup>
                <Fact name="Address">
                  <a href={mapsLink(facility)} target="_blank" rel="noreferrer">
                    {streetOf(facility)}
                  </a>
                </Fact>
                <Fact name="Appointment">
                  {appointmentRequired === null
                    ? "Not known"
                    : appointmentRequired
                      ? "Required"
                      : "Not needed"}
                </Fact>
              </FactGroup>
              <FactGroup>
                <div>
                  <dt>{timezone ? <Zoned words="Hours" zone={timezone} /> : "Hours"}</dt>
                  <dd>{hours?.length ? hours.map((line) => <div key={line}>{line}</div>) : "Not known"}</dd>
                </div>
              </FactGroup>
            </FactGroups>
          </section>
          <section className="card">
            <h2 className="hidden">Notes</h2>
            <div className="pair">
              <Notes title="Driver instructions" words={facility.driverInstructions} />
              <Notes title="Internal notes" words={facility.notes} />
            </div>
          </section>
          <section className="card list">
            <h2>Contacts</h2>
            {!contacts.length && <p className="muted">None</p>}
            <ul>
              {contacts.map((contact, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: two contacts can be alike, and have nothing else of their own
                <li key={i}>
                  <strong>{contact.name ?? contact.role ?? contact.phone ?? contact.email}</strong>
                  {contact.name && contact.role && `, ${contact.role}`}
                  {contact.forDrivers && <span className="muted"> · Drivers see</span>}
                  <p>
                    {contact.phone && <a href={dial(contact.phone)}>{contact.phone}</a>}
                    {contact.phone && contact.email && " · "}
                    {contact.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
                  </p>
                  {contact.notes && <p className="notes">{contact.notes}</p>}
                </li>
              ))}
            </ul>
          </section>
          <Tips facility={facility} now={now} />
        </div>
        <div>
          <Where facility={facility} />
          <section className="card">
            <h2>Details</h2>
            <dl className="facts">
              <dt>Time zone</dt>
              <dd>
                {timezone ? zoneName(timezone) : "Not known"}
                {facility.timezoneSource === "state" && " (by state)"}
              </dd>
              <dt>Geofence</dt>
              <dd>
                {facility.geofencePolygon
                  ? `Drawn, ${facility.geofencePolygon.length} points`
                  : facility.geofenceRadiusMeters === null
                    ? "Default radius"
                    : `${facility.geofenceRadiusMeters.toLocaleString("en-US")} m radius`}
              </dd>
              {facility.tags.length > 0 && (
                <>
                  <dt>Tags</dt>
                  <dd>{facility.tags.join(", ")}</dd>
                </>
              )}
            </dl>
          </section>
        </div>
      </div>
    </>
  );
}

function Where({ facility }: { facility: Facility }) {
  const { client } = useInstall().session;
  const may = useCan();
  const { id, name, lat, lng, geocode } = facility;
  const lost = LOST[geocode.status];
  if (lat !== null && lng !== null) {
    const place = { name, lat, lng };
    return (
      <div className="card flush">
        <MapFrame
          still
          yard
          label={`Map of ${name}`}
          scene={{ trucks: [], lines: [], places: [place] }}
          fit={[place]}
          fitKey={`${lat},${lng}`}
        />
        {geocode.matchedAddress && <p className="muted">Matched to {geocode.matchedAddress}</p>}
      </div>
    );
  }
  return (
    <section className="card">
      <h2>Map</h2>
      <p className={lost ? "late" : "muted"}>{lost ?? "Finding the address…"}</p>
      {lost && may("facilities.update") && (
        <>
          <p>Correct the address, or enter its coordinates.</p>
          <div className="actions">
            <Opens
              sheet={(close) => (
                <Sure
                  title="Look up the address again?"
                  submit="Look up"
                  dismiss="Cancel"
                  words={streetOf(facility)}
                  done="Looking up the address."
                  change={(idempotencyKey) => client.facilities.geocode(id, { idempotencyKey })}
                  reads={READS}
                  close={close}
                />
              )}
            >
              Look up again
            </Opens>
          </div>
        </>
      )}
    </section>
  );
}

function Tips({ facility, now }: { facility: Facility; now: number }) {
  const { client } = useInstall().session;
  const may = useCan();
  const office = useTipOffice();
  const query = useQuery({
    queryKey: ["tips", "facility", facility.id],
    enabled: may("facilityTips.list"),
    queryFn: async ({ signal }) => {
      const [shown, hidden] = await Promise.all(
        ([{}, { hidden: "true" }] as const).map(async (which) => {
          const tips: Tip[] = [];
          for await (const tip of client.facilityTips.listAll(
            { facilityId: facility.id, limit: 200, ...which },
            { signal },
          ))
            tips.push(tip);
          return tips;
        }),
      );
      return { shown: shown ?? [], hidden: hidden ?? [] };
    },
  });
  if (!may("facilityTips.list")) return null;
  const { shown = [], hidden = [] } = query.data ?? {};
  const first = (tip: Tip) => (tip.topic === "hazard" ? 0 : tip.status === "current" ? 1 : 2);
  return (
    <section className="card">
      <h2>Driver tips</h2>
      {query.error && !query.data && (
        <p className="problem" role="alert">
          Tips couldn't be loaded. {query.error.message}
        </p>
      )}
      <TipList tips={shown.toSorted((a, b) => first(a) - first(b))} now={now} />
      {query.data && !shown.length && <p className="muted">None yet</p>}
      {office && (
        <div className="actions">
          <Opens sheet={(close) => <TipSheet to={{ facility: facility.id }} close={close} />}>Add tip</Opens>
        </div>
      )}
      {hidden.length > 0 && (
        <details>
          <summary>Hidden tips ({hidden.length})</summary>
          <TipList tips={hidden} now={now} />
        </details>
      )}
    </section>
  );
}

function Actions({ facility }: { facility: Facility }) {
  const { client } = useInstall().session;
  const may = useCan();
  const go = useNavigate();
  const { id, name, archived } = facility;
  return (
    <div className="actions">
      {may("facilities.update") && (
        <>
          <Link className="button quiet" to={`/facilities/${id}/edit`}>
            <Glyph>Edit</Glyph>
          </Link>
          <Opens
            sheet={(close) => (
              <Sure
                title={archived ? `Restore ${name}?` : `Archive ${name}?`}
                submit={archived ? "Restore" : "Archive"}
                dismiss="Cancel"
                words={
                  archived
                    ? "Offered for new stops again."
                    : "No longer offered for new stops. Existing loads and trips keep it."
                }
                done={archived ? `${name} restored.` : `${name} archived.`}
                change={(idempotencyKey) =>
                  client.facilities.update(id, { archived: !archived }, { idempotencyKey })
                }
                reads={READS}
                close={close}
              />
            )}
          >
            {archived ? "Restore" : "Archive"}
          </Opens>
        </>
      )}
      {may("facilities.delete") && (
        <Opens
          sheet={(close) => (
            <Sure
              title={`Delete ${name}?`}
              submit="Delete"
              dismiss="Cancel"
              words="Only for one never used. Otherwise, archive it."
              done={`${name} deleted.`}
              change={(idempotencyKey) => client.facilities.delete(id, { idempotencyKey })}
              after={() => go("/facilities")}
              reads={READS}
              close={close}
            />
          )}
        >
          Delete
        </Opens>
      )}
    </div>
  );
}

function Edit() {
  const { id = "" } = useParams();
  const query = useFacility(id, true);
  return (
    <Reading query={query} what="Facility">
      {query.data && query.isFetchedAfterMount && <FacilityForm key={id} facility={query.data} />}
    </Reading>
  );
}

export function FacilitiesSection() {
  const may = useCan();
  return (
    <Routes>
      <Route index element={<List />} />
      {may("facilities.create") && <Route path="new" element={<FacilityForm />} />}
      <Route path=":id" element={<Page />} />
      {may("facilities.update") && <Route path=":id/edit" element={<Edit />} />}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
