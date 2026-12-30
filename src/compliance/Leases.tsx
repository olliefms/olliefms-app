import { type Body, OllieApiError, type OllieClient } from "@olliefms/sdk";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { NotFound, useInstall, useMe, useTitle } from "../app.js";
import { TAXED } from "../fleet/model.js";
import { paper } from "../loads/model.js";
import { openedOn } from "../save.js";
import { sectionsFor } from "../sections.js";
import { addDays, dayFull, dayOf } from "../time.js";
import { useCan, useHolds, useNow, useOn, useTrucks } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { useBoxes } from "../ui/boxes.js";
import { DocumentList, fileNames, fileScan, ScanBox, useNamed } from "../ui/Documents.js";
import { Fact, FactGroup, FactGroups } from "../ui/Facts.js";
import { Pager, usePiece } from "../ui/Pages.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { dial } from "../ui/phone.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { type Column, listed, PlainTable, Say, Table } from "../ui/Table.js";
import {
  addressSays,
  findCarriers,
  isLive,
  LEASE_STATUS,
  type Lease,
  type LeaseTruck,
  leaseTone,
  trucksOn,
  useLease,
  useLeases,
} from "./carriers.js";
import { useComplianceSave } from "./queries.js";

const READS = ["compliance", "trucks", "documents", "permit-book", "customers", "history", "attention"];

/** The most units a row names before it only counts the rest. */
const NAMED = 6;

const columns = (today: string): Column<Lease>[] => [
  { name: "Carrier", cell: ({ id, carrier }) => <Link to={`/compliance/leases/${id}`}>{carrier.name}</Link> },
  { name: "Lease number", cell: ({ number }) => number },
  {
    name: "Trucks",
    cell: (lease) => {
      const on = lease.status === "ended" ? lease.trucks : trucksOn(lease, today);
      if (!on.length) return "None";
      return (
        <>
          {on
            .slice(0, NAMED)
            .map(({ unitNumber }) => unitNumber)
            .join(", ")}
          {on.length > NAMED && ` and ${on.length - NAMED} more`}
        </>
      );
    },
  },
  { name: "Starts", cell: ({ startsOn }) => dayFull(startsOn, today) },
  { name: "Ends", cell: ({ endsOn }) => (endsOn ? dayFull(endsOn, today) : "Open") },
  { name: "Status", cell: (lease) => <Say title={LEASE_STATUS[lease.status]} tone={leaseTone(lease)} /> },
];

const SHOW = { "": "Current", ended: "Ended", archived: "Archived" };

export function LeaseList() {
  const today = dayOf(useNow());
  const { params, set } = useAsked();
  const adds = useAdds();
  const show = params.get("show") ?? "";
  const query = useLeases(show === "archived" ? "true" : "false");
  const leases = (query.data ?? [])
    .filter((lease) =>
      show === "archived" ? true : show === "ended" ? lease.status === "ended" : isLive(lease),
    )
    .sort((a, b) => a.carrier.name.localeCompare(b.carrier.name) || a.startsOn.localeCompare(b.startsOn));
  const list = usePiece(leases);
  if (query.data === null) return <NotFound />;
  return (
    <>
      <search className="filters">
        <label className="field">
          Show
          <select value={show in SHOW ? show : ""} onChange={(e) => set("show", e.target.value)}>
            {Object.entries(SHOW).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </search>
      <Reading query={query} what="Leases">
        <Table
          title="Leases"
          columns={columns(today)}
          rows={list.rows}
          empty={
            show || !adds
              ? "No leases found."
              : "No leases. Add one if your trucks run under another carrier's authority."
          }
        />
        <Pager list={list} what="leases" />
      </Reading>
    </>
  );
}

export function LeasePage() {
  const { id = "" } = useParams();
  const query = useLease(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/compliance/leases">Leases</Link>
      </p>
      <Reading query={query} what="Lease">
        {query.data && <Detail key={id} lease={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ lease }: { lease: Lease }) {
  const today = dayOf(useNow());
  const may = useCan();
  const { carrier } = lease;
  const { client } = useInstall().session;
  const edits = may("leases.update");
  const customer = sectionsFor(useMe()).some(({ id }) => id === "customers");
  useTitle(`Lease to ${carrier.name}`);
  return (
    <>
      <header className="top">
        <div>
          <h1 className="record">Lease to {carrier.name}</h1>
          <p className={`say tone-${leaseTone(lease)}`}>{LEASE_STATUS[lease.status]}</p>
        </div>
        <div className="actions">
          {edits && !lease.archived && (
            <Opens sheet={(close) => <EditLease id={lease.id} close={close} />}>Edit</Opens>
          )}
          {may("leases.create") && !lease.archived && lease.endsOn && (
            <Opens sheet={(close) => <LeaseForm after={lease} close={close} />}>Renew</Opens>
          )}
          {edits && (
            <Opens
              sheet={(close) => (
                <Sure
                  title={lease.archived ? "Restore this lease?" : "Archive this lease?"}
                  submit={lease.archived ? "Restore" : "Archive"}
                  dismiss="Cancel"
                  words={
                    lease.archived
                      ? "It counts again for the days it covers."
                      : "For a lease entered by mistake: it stops counting, also for the past. If it ended, set its last day instead."
                  }
                  done={lease.archived ? "Lease restored." : "Lease archived."}
                  change={(idempotencyKey) =>
                    client.leases.update(lease.id, { archived: !lease.archived }, { idempotencyKey })
                  }
                  reads={READS}
                  close={close}
                />
              )}
            >
              {lease.archived ? "Restore" : "Archive"}
            </Opens>
          )}
        </div>
      </header>
      <div className="trip">
        <div>
          <Trucks lease={lease} />
          <section className="card">
            <h2>Details</h2>
            <FactGroups>
              <FactGroup title="Lease">
                <Fact name="Number">{lease.number}</Fact>
                <Fact name="Starts">{dayFull(lease.startsOn, today)}</Fact>
                <Fact name="Last day">{lease.endsOn ? dayFull(lease.endsOn, today) : "Open"}</Fact>
                <Fact name="Agreement">{lease.agreementInCab ? "Shown to drivers" : "Office only"}</Fact>
              </FactGroup>
              <FactGroup title="Carrier">
                <Fact name="Name">
                  {customer ? (
                    <Link to={`/customers/${carrier.id}`}>{carrier.legalName ?? carrier.name}</Link>
                  ) : (
                    (carrier.legalName ?? carrier.name)
                  )}
                </Fact>
                <Fact name="MC number">{carrier.mcNumber}</Fact>
                <Fact name="DOT number">{carrier.dotNumber}</Fact>
                <Fact name="SCAC">{carrier.scac}</Fact>
                <Fact name="Address">{addressSays(carrier.address)}</Fact>
                <Fact name="Phone">{carrier.phone && <a href={dial(carrier.phone)}>{carrier.phone}</a>}</Fact>
                <Fact name="Email">
                  {carrier.email && <a href={`mailto:${carrier.email}`}>{carrier.email}</a>}
                </Fact>
              </FactGroup>
            </FactGroups>
            <p className="actions">
              <Link to={`/compliance/carriers/${carrier.id}`}>Carrier's permits and insurance</Link>
            </p>
            {lease.notes && <p className="notes">{lease.notes}</p>}
          </section>
        </div>
        <Papers lease={lease} />
      </div>
    </>
  );
}

function Trucks({ lease }: { lease: Lease }) {
  const today = dayOf(useNow());
  const may = useCan();
  const on = useOn();
  const acts = may("leases.removeTruck") && !lease.archived;
  const dated = lease.trucks.some(({ removedOn }) => removedOn);
  const cells: Column<LeaseTruck>[] = [
    {
      name: "Truck",
      cell: ({ truckId, unitNumber }) => <Link to={`/fleet/trucks/${truckId}`}>{unitNumber}</Link>,
    },
    { name: "From", cell: ({ addedOn }) => dayFull(addedOn, today) },
  ];
  // The day it is off, said as the last day it was on: that is how the lease's own end is said.
  if (dated)
    cells.push({
      name: "Last day",
      cell: ({ removedOn }) => removedOn && dayFull(addDays(removedOn, -1), today),
    });
  if (on("ifta"))
    cells.push({
      name: "Fuel tax",
      cell: ({ iftaCoverage }) => (TAXED as Record<string, string>)[iftaCoverage] ?? iftaCoverage,
    });
  if (acts)
    cells.push({
      name: "Actions",
      acts: true,
      cell: (entry) => (
        <Opens
          about={`truck ${entry.unitNumber}`}
          sheet={(close) => <TakeOff lease={lease} entry={entry} close={close} />}
        >
          {entry.removedOn ? "Edit" : "Remove"}
        </Opens>
      ),
    });
  return (
    <section className="card scroll">
      <div className="split">
        <h2>Trucks</h2>
        {may("leases.addTrucks") && isLive(lease) && (
          <Opens about="trucks" sheet={(close) => <AddTrucks lease={lease} close={close} />}>
            Add
          </Opens>
        )}
      </div>
      {lease.trucks.length ? (
        <PlainTable title="Trucks" columns={cells} rows={lease.trucks} />
      ) : (
        <p className="muted">None yet.</p>
      )}
    </section>
  );
}

/** The agreement and the statement of lease, and what is missing of what a truck has to carry. */
function Papers({ lease }: { lease: Lease }) {
  const may = useCan();
  const rates = useHolds()("rates:read");
  const { documents, pending, error, allowed } = useNamed(lease.documentIds);
  // To somebody who sees no rates the server answers that there is no such agreement.
  const hidden = !rates && error instanceof OllieApiError && error.status === 404;
  const carried = documents.some(
    ({ type }) => type === "lease_statement" || (type === "lease_agreement" && lease.agreementInCab),
  );
  return (
    <div>
      {isLive(lease) &&
        lease.trucks.length > 0 &&
        allowed &&
        !pending &&
        !carried &&
        (hidden ? !lease.agreementInCab : !error) && (
          <p className="old">Trucks must carry the lease or a statement of it. Add a lease statement.</p>
        )}
      {allowed && (
        <DocumentList
          documents={documents.map((document) => ({ document }))}
          pending={pending}
          error={hidden ? undefined : error}
        />
      )}
      {allowed && hidden && <p className="muted">A document with rates isn't shown to you.</p>}
      {may("documents.create") && may("leases.update") && !lease.archived && (
        <p className="actions">
          <Opens sheet={(close) => <AddPaper lease={lease} close={close} />}>Add document</Opens>
        </p>
      )}
    </div>
  );
}

const TYPES = ["lease_agreement", "lease_statement", "other"] as const;

function AddPaper({ lease, close }: { lease: Lease; close: () => void }) {
  const { client } = useInstall().session;
  const rates = useHolds()("rates:read");
  const boxes = useBoxes({ type: "", title: "" });
  const [files, setFiles] = useState<File[]>([]);
  const type = boxes.typed("type") as (typeof TYPES)[number];
  const metadata = {
    type,
    ...(boxes.typed("title") ? { title: boxes.typed("title") } : {}),
    links: [{ kind: "lease" as const, id: lease.id }],
  };
  const save = useComplianceSave((_: unknown[], idempotencyKey) =>
    client.documents.create({ metadata, pages: files }, { idempotencyKey }),
  );
  return (
    <Sheet
      title="Add document"
      submit="Add"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => save.mutate([metadata, ...fileNames(files)], { onSuccess: close })}
    >
      {boxes.choice(
        "type",
        "Document type",
        Object.fromEntries(
          TYPES.filter((one) => rates || one !== "lease_agreement").map((one) => [one, paper(one)]),
        ),
        "Select",
      )}
      {type === "lease_statement" && (
        <p className="muted">Shown in the permit book of the trucks' drivers.</p>
      )}
      {type === "lease_agreement" && !lease.agreementInCab && (
        <p className="muted">Drivers don't see it, as it says what the carrier pays.</p>
      )}
      <ScanBox label="PDF or page images" required onChange={setFiles} />
      {boxes.line("title", "Title, optional")}
    </Sheet>
  );
}

/** Ticks trucks, with a search once there are too many to see at once. */
function TruckTicks(props: { ticked: string[]; set: (ids: string[]) => void; without?: string[] }) {
  const { ticked, set, without = [] } = props;
  const today = dayOf(useNow());
  const query = useTrucks();
  const [q, setQ] = useState("");
  // Those ticked from the start come first: in a long list nobody would see them.
  const [first] = useState(ticked);
  const trucks = (query.data ?? [])
    .filter(({ id }) => !without.includes(id))
    .sort((a, b) => Number(first.includes(b.id)) - Number(first.includes(a.id)));
  const shown = trucks.filter(({ unitNumber }) => unitNumber.toLowerCase().includes(q.trim().toLowerCase()));
  // One leased elsewhere is taken by itself or not at all: the server refuses it for the same days.
  const several = shown.filter(({ id, leasedTo }) => !leasedTo || first.includes(id));
  const all = several.every(({ id }) => ticked.includes(id));
  return (
    <fieldset>
      <legend>Trucks{ticked.length > 0 && ` (${ticked.length} selected)`}</legend>
      <Reading query={query} what="Trucks">
        {trucks.length > 10 && (
          <label className="field">
            Search
            <input
              type="search"
              maxLength={100}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              // It searches as one types: Enter would send the form.
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            />
          </label>
        )}
        <div className="ticks many">
          {several.length > 1 && (
            <label>
              <input
                type="checkbox"
                checked={all}
                onChange={() => {
                  const ids = several.map(({ id }) => id);
                  set(all ? ticked.filter((id) => !ids.includes(id)) : [...new Set([...ticked, ...ids])]);
                }}
              />
              All {several.length}
              {several.length < shown.length && " not leased"}
            </label>
          )}
          {shown.map(({ id, unitNumber, leasedTo }) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={ticked.includes(id)}
                onChange={(e) => set(e.target.checked ? [...ticked, id] : ticked.filter((one) => one !== id))}
              />
              {unitNumber}
              {leasedTo && (
                <span className="muted">
                  {" "}
                  {leasedTo.carrierName}
                  {leasedTo.endsOn && ` until ${dayFull(leasedTo.endsOn, today)}`}
                </span>
              )}
            </label>
          ))}
        </div>
        {!shown.length && <p className="muted">{trucks.length ? "No matches." : "No trucks to add."}</p>}
      </Reading>
    </fieldset>
  );
}

/** The most trucks the server takes at once. */
const MOST = 200;
/** Puts trucks on a lease, however many. Sent again after a lost answer, each part goes by its own key. */
async function putOn(
  client: OllieClient,
  lease: Lease,
  truckIds: string[],
  on: { addedOn?: string | undefined },
  key: string,
): Promise<Lease> {
  let now = lease;
  for (let at = 0; at < truckIds.length; at += MOST)
    now = await client.leases.addTrucks(
      lease.id,
      { truckIds: truckIds.slice(at, at + MOST), ...(on.addedOn ? { addedOn: on.addedOn } : {}) },
      { idempotencyKey: `${key}-on${at}` },
    );
  return now;
}

/** A new lease, or the next one to the same carrier from the day after another. */
export function LeaseForm({ after, close }: { after?: Lease; close: () => void }) {
  const { client } = useInstall().session;
  const may = useCan();
  const rates = useHolds()("rates:read");
  const go = useNavigate();
  const [today] = useState(() => dayOf(Date.now()));
  const [carrier, setCarrier] = useState<Choice | undefined>(
    after && { id: after.carrier.id, label: after.carrier.name },
  );
  // Those that left before its end aren't on the next one.
  const [ticked, setTrucks] = useState<string[]>(() =>
    after?.endsOn
      ? after.trucks
          .filter(({ removedOn }) => !removedOn || removedOn > (after.endsOn ?? ""))
          .map((t) => t.truckId)
      : [],
  );
  const boxes = useBoxes({
    number: "",
    startsOn: after?.endsOn ? addDays(after.endsOn, 1) : "",
    endsOn: "",
  });
  // A truck sold since can't go on another lease, and isn't in the list to be left out.
  const fleet = useTrucks();
  const trucks = ticked.filter((id) => fleet.data?.some((truck) => truck.id === id));
  const drivers = !!after?.agreementInCab && rates;
  const [files, setFiles] = useState<File[]>([]);
  const scan = rates ? "lease_agreement" : "lease_statement";
  const save = useComplianceSave(
    async ({ body }: { body: Body<"leases.create">; names: string[] }, idempotencyKey) => {
      const { truckIds = [] } = body;
      let lease = await client.leases.create(
        { ...body, truckIds: truckIds.slice(0, MOST) },
        { idempotencyKey },
      );
      lease = await putOn(client, lease, truckIds.slice(MOST), {}, idempotencyKey);
      const links = [{ kind: "lease" as const, id: lease.id }];
      return { lease, wrong: await fileScan(client, { type: scan, links }, files, idempotencyKey) };
    },
  );
  return (
    <Sheet
      title={after ? `Renew lease to ${after.carrier.name}` : "New lease"}
      submit="Add lease"
      waiting={ticked.length > 0 && !fleet.data}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        carrier &&
        save.mutate(
          {
            names: fileNames(files),
            body: {
              carrierId: carrier.id,
              startsOn: boxes.typed("startsOn"),
              endsOn: boxes.typed("endsOn") || null,
              number: boxes.typed("number") || null,
              truckIds: trucks,
              ...(drivers ? { agreementInCab: true } : {}),
            },
          },
          {
            onSuccess: ({ lease, wrong }) => {
              say(`Lease to ${lease.carrier.name} added.${wrong}`, !!wrong);
              close();
              go(`/compliance/leases/${lease.id}`);
            },
          },
        )
      }
    >
      {!after && (
        <Pick
          label={may("customers.list") ? "Carrier (a customer)" : "Carrier"}
          of="lease carriers"
          find={async (q, signal) =>
            !may("customers.list")
              ? (await findCarriers(client)(q, signal)).map(({ id, label }) => ({
                  id: id.replace("carrier:", ""),
                  label,
                }))
              : (await client.customers.list({ limit: 10, ...(q ? { q } : {}) }, { signal })).items.map(
                  ({ id, name, mcNumber }) => ({ id, label: name, more: mcNumber ? `MC ${mcNumber}` : "" }),
                )
          }
          value={carrier}
          onChange={setCarrier}
        />
      )}
      <div className="pair">
        {boxes.day("startsOn", "Starts", { required: true, max: "2099-12-31" })}
        {boxes.day("endsOn", "Last day (blank: open)", { min: boxes.typed("startsOn"), max: "2099-12-31" })}
        {boxes.line("number", "Lease number, optional", { most: 100 })}
      </div>
      <TruckTicks ticked={trucks} set={setTrucks} />
      {drivers && <p className="muted">Drivers see the agreement, as on the lease before.</p>}
      {after?.endsOn && after.endsOn >= today && (
        <p className="muted">The current lease runs until {dayFull(after.endsOn, today)}.</p>
      )}
      {may("documents.create") && <ScanBox label={`${paper(scan)}, optional`} onChange={setFiles} />}
    </Sheet>
  );
}

function EditLease({ id, close }: { id: string; close: () => void }) {
  const query = useLease(id, true);
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <ReadingSheet query={fresh} what="Lease" close={close}>
      {fresh.data && <EditForm lease={fresh.data} close={close} />}
    </ReadingSheet>
  );
}
function EditForm({ lease: given, close }: { lease: Lease; close: () => void }) {
  const [lease] = useState(given);
  const { client } = useInstall().session;
  const rates = useHolds()("rates:read");
  const boxes = useBoxes({
    number: lease.number ?? "",
    startsOn: lease.startsOn,
    endsOn: lease.endsOn ?? "",
    notes: lease.notes ?? "",
  });
  const [inCab, setInCab] = useState(lease.agreementInCab);
  const [guard] = useState(() => openedOn("lease"));
  const save = useComplianceSave(async (body: Body<"leases.update">, idempotencyKey) => {
    await guard(
      idempotencyKey,
      async () => (await client.leases.get(lease.id)).updatedAt !== lease.updatedAt,
    );
    return client.leases.update(lease.id, body, { idempotencyKey });
  });
  const text = (name: "number" | "endsOn" | "notes") =>
    boxes.changed(name) ? { [name]: boxes.typed(name) || null } : {};
  return (
    <Sheet
      title={`Edit lease to ${lease.carrier.name}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const body = {
          ...text("number"),
          ...(boxes.changed("startsOn") ? { startsOn: boxes.typed("startsOn") } : {}),
          ...text("endsOn"),
          ...text("notes"),
          ...(inCab !== lease.agreementInCab ? { agreementInCab: inCab } : {}),
        };
        if (!Object.keys(body).length) return close();
        save.mutate(body, { onSuccess: close });
      }}
    >
      <div className="pair">
        {boxes.day("startsOn", "Starts", { required: true, max: "2099-12-31" })}
        {boxes.day("endsOn", "Last day (blank: open)", { min: boxes.typed("startsOn"), max: "2099-12-31" })}
        {boxes.line("number", "Lease number, optional", { most: 100 })}
      </div>
      {(rates || lease.agreementInCab) && (
        <label>
          <input type="checkbox" checked={inCab} onChange={(e) => setInCab(e.target.checked)} />
          Show drivers the agreement, with what the carrier pays
        </label>
      )}
      {boxes.text("notes", "Internal notes")}
    </Sheet>
  );
}

function AddTrucks({ lease, close }: { lease: Lease; close: () => void }) {
  const { client } = useInstall().session;
  const [today] = useState(() => dayOf(Date.now()));
  const [trucks, setTrucks] = useState<string[]>([]);
  const later = lease.startsOn > today;
  const boxes = useBoxes({ addedOn: later ? lease.startsOn : "" });
  const save = useComplianceSave(({ truckIds, ...on }: Body<"leases.addTrucks">, idempotencyKey) =>
    putOn(client, lease, truckIds, on, idempotencyKey),
  );
  return (
    <Sheet
      title={`Add trucks to the lease to ${lease.carrier.name}`}
      submit="Add"
      waiting={!trucks.length}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const addedOn = boxes.typed("addedOn");
        save.mutate({ truckIds: trucks, ...(addedOn ? { addedOn } : {}) }, { onSuccess: close });
      }}
    >
      <TruckTicks
        ticked={trucks}
        set={setTrucks}
        without={trucksOn(lease, today).map(({ truckId }) => truckId)}
      />
      {boxes.day("addedOn", later ? "From" : "From (default: today)", {
        required: later,
        min: lease.startsOn,
        max: lease.endsOn ?? "2099-12-31",
      })}
    </Sheet>
  );
}

function TakeOff({ lease, entry, close }: { lease: Lease; entry: LeaseTruck; close: () => void }) {
  const { client } = useInstall().session;
  const [today] = useState(() => dayOf(Date.now()));
  // One that isn't on it yet, or that leaves on a day already said.
  const [first] = useState(() => entry.removedOn ?? (entry.addedOn > today ? entry.addedOn : ""));
  const boxes = useBoxes({ removedOn: first });
  const save = useComplianceSave((body: Body<"leases.removeTruck">, idempotencyKey) =>
    client.leases.removeTruck(lease.id, entry.id, body, { idempotencyKey }),
  );
  const removedOn = boxes.typed("removedOn");
  return (
    <Sheet
      title={
        entry.removedOn
          ? `Truck ${entry.unitNumber}: day off the lease`
          : `Remove truck ${entry.unitNumber} from this lease?`
      }
      submit={entry.removedOn ? "Save" : "Remove"}
      dismiss="Cancel"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        // The day it leaves on already: nothing to change.
        removedOn && removedOn === entry.removedOn
          ? close()
          : save.mutate(removedOn ? { removedOn } : {}, { onSuccess: close })
      }
    >
      <p className="muted">{lease.carrier.name}'s permits and insurance stop counting for it that day.</p>
      {boxes.day("removedOn", `First day off the lease${first ? "" : " (default: today)"}`, {
        required: !!first,
        min: entry.addedOn,
        max: "2099-12-31",
      })}
    </Sheet>
  );
}

/** Whether this person can add one: somebody who sees no customers finds only the carriers leased to already. */
function useAdds() {
  const may = useCan();
  const leases = useLeases().data;
  return may("leases.create") && (may("customers.list") || !!leases?.some(isLive));
}

/** The button that adds one. */
export function AddLease() {
  return useAdds() ? (
    <Opens main sheet={(close) => <LeaseForm close={close} />}>
      New lease
    </Opens>
  ) : null;
}

/** The leases to one carrier, under its papers. */
export function LeasesTo({ carrierId }: { carrierId: string }) {
  const today = dayOf(useNow());
  const leases = (useLeases().data ?? []).filter(({ carrier }) => carrier.id === carrierId);
  if (!leases.length) return null;
  return (
    <p className="muted">
      {listed(
        leases.map((lease) => (
          <Link key={lease.id} to={`/compliance/leases/${lease.id}`}>
            Lease from {dayFull(lease.startsOn, today)}
            {lease.status !== "active" && ` (${LEASE_STATUS[lease.status].toLowerCase()})`}
          </Link>
        )),
      )}
    </p>
  );
}
