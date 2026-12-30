import type { Body } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useInstall, useOnline } from "../app.js";
import type { Item } from "../attention/attention.js";
import { openedOn } from "../save.js";
import { dayFull, dayOf } from "../time.js";
import { useCan } from "../trips/queries.js";
import { fileNames, fileScan, ScanBox, useNamed } from "../ui/Documents.js";
import { Glyph } from "../ui/Glyph.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { useSheets } from "../ui/Sheets.js";
import { findHolders, holderOf } from "../ui/units.js";
import { type ComplianceRecord, FIELDS, type Field, fieldOf, type Holder, type Paper } from "./model.js";
import { useComplianceSave, useRecord } from "./queries.js";

const UPDATES = {
  driver: "drivers.update",
  truck: "trucks.update",
  trailer: "trailers.update",
} as const;
type Kept = keyof typeof UPDATES;

/** Sets the day a date kept on a driver, truck or trailer runs out next, and files its scan. */
function SetDate({ holder, field, close }: { holder: Holder; field: Field; close: () => void }) {
  const kind = holder.kind as Kept;
  const { client } = useInstall().session;
  const query = useQuery({
    queryKey: [`${kind}s`, "date", holder.id, field],
    refetchOnMount: "always",
    queryFn: () => readDate(client, kind, holder.id, field),
  });
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <ReadingSheet query={fresh} what={FIELDS[field].what} close={close}>
      {query.data && <DateForm holder={holder} field={field} was={query.data.on} close={close} />}
    </ReadingSheet>
  );
}
type Client = ReturnType<typeof useInstall>["session"]["client"];
async function readDate(client: Client, kind: Kept, id: string, field: Field) {
  const record: Partial<Record<Field, string | null>> = await (kind === "driver"
    ? client.drivers.get(id)
    : kind === "truck"
      ? client.trucks.get(id)
      : client.trailers.get(id));
  return { on: record[field] ?? null };
}

function DateForm(props: { holder: Holder; field: Field; was: string | null; close: () => void }) {
  const { holder, field, close } = props;
  // As it was when opened: another's change meanwhile must not be written over.
  const [was] = useState(props.was);
  const kind = holder.kind as Kept;
  const { client } = useInstall().session;
  const may = useCan();
  const today = dayOf(Date.now());
  const [on, setOn] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [guard] = useState(() => openedOn(kind));
  const { what, type } = FIELDS[field];
  const save = useComplianceSave(async (asked: { on: string; names: string[] }, idempotencyKey) => {
    await guard(idempotencyKey, async () => (await readDate(client, kind, holder.id, field)).on !== was);
    const body = { [field]: asked.on };
    if (kind === "driver") await client.drivers.update(holder.id, body, { idempotencyKey });
    else if (kind === "truck") await client.trucks.update(holder.id, body, { idempotencyKey });
    else await client.trailers.update(holder.id, body, { idempotencyKey });
    return fileScan(
      client,
      { type, expiresOn: asked.on, links: [{ kind, id: holder.id }] },
      files,
      idempotencyKey,
    );
  });
  const inspection = field === "inspectionDueOn";
  return (
    <Sheet
      title={`${holder.name}'s ${what.toLowerCase()}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          { on, names: fileNames(files) },
          {
            onSuccess: (wrong) => {
              say(
                `${holder.name}'s ${what.toLowerCase()} ${inspection ? (on < today ? "was due" : "is due") : on < today ? "expired" : "expires"} ${dayFull(on, today)}.${wrong}`,
                !!wrong,
              );
              close();
            },
          },
        )
      }
    >
      <p className="muted">
        {was
          ? `Current: ${dayFull(was, today)}.`
          : `No date on record${inspection ? "" : " (no reminders)"}.`}
        {inspection &&
          may("maintenance.create") &&
          " Recording the inspection in Maintenance updates this date."}
      </p>
      <label className="field">
        {inspection ? "Next due" : "New expiration"}
        <input type="date" required max="2099-12-31" value={on} onChange={(e) => setOn(e.target.value)} />
      </label>
      {may("documents.create") && <ScanBox label="Document" onChange={setFiles} />}
    </Sheet>
  );
}

/** The papers of a policy. Only a certificate can be sent to whoever asks for one. */
export type PolicyPaper = "certificate_of_insurance" | "insurance";
export function PolicyPapers({
  type,
  onChange,
}: {
  type: PolicyPaper;
  onChange: (type: PolicyPaper) => void;
}) {
  return (
    <label className="field">
      Document type
      <select value={type} onChange={(e) => onChange(e.target.value as PolicyPaper)}>
        <option value="certificate_of_insurance">Certificate of insurance</option>
        <option value="insurance">Policy document</option>
      </select>
    </label>
  );
}

const amount = (typed: string) => (typed ? Number(typed) : null);

/** Records the next term of a permit, filing or policy. */
function Renew({ record: given, close }: { record: ComplianceRecord; close: () => void }) {
  const [record] = useState(given);
  const { client } = useInstall().session;
  const may = useCan();
  const go = useNavigate();
  const today = dayOf(Date.now());
  const insured = record.insurance;
  const [form, setForm] = useState({
    number: record.number ?? "",
    issuer: record.issuer ?? "",
    validFrom: "",
    expiresOn: "",
    premium: insured?.premium?.toString() ?? "",
  });
  const set = (change: Partial<typeof form>) => setForm((was) => ({ ...was, ...change }));
  const [files, setFiles] = useState<File[]>([]);
  const [paper, setPaper] = useState<PolicyPaper>("certificate_of_insurance");
  const save = useComplianceSave(
    async ({ body }: { body: Body<"compliance.records.renew">; names: string[] }, idempotencyKey) => {
      const next = await client.compliance.records.renew(record.id, body, { idempotencyKey });
      const type = insured ? paper : "permit";
      const links = [{ kind: "complianceRecord" as const, id: next.id }];
      const wrong = await fileScan(client, { type, links }, files, idempotencyKey);
      return { next, wrong };
    },
  );
  return (
    <Sheet
      title={`Renew ${record.label}`}
      submit="Record renewal"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            names: [paper, ...fileNames(files)],
            body: {
              number: form.number.trim() || null,
              issuer: form.issuer.trim() || null,
              ...(form.validFrom ? { validFrom: form.validFrom } : {}),
              expiresOn: form.expiresOn || null,
              ...(insured ? { premium: amount(form.premium) } : {}),
            },
          },
          {
            onSuccess: ({ next, wrong }) => {
              say(`Next term of ${record.label} added.${wrong}`, !!wrong);
              close();
              go(`/compliance/records/${next.id}`);
            },
          },
        )
      }
    >
      <p className="muted">
        {record.holder.kind === "company" ? "Company" : record.holder.label}.{" "}
        {record.expiresOn && `Current term expires ${dayFull(record.expiresOn, today)}. `}
        Other details carry over
        {insured && ", including coverages and listed items"}.
      </p>
      <div className="pair">
        <label className="field">
          {record.expiresOn ? "Starts (default: next day)" : "Starts"}
          <input type="date" value={form.validFrom} onChange={(e) => set({ validFrom: e.target.value })} />
        </label>
        <label className="field">
          Expires
          <input
            type="date"
            required={!!record.expiresOn}
            min={form.validFrom || record.expiresOn || undefined}
            max="2099-12-31"
            value={form.expiresOn}
            onChange={(e) => set({ expiresOn: e.target.value })}
          />
        </label>
        <label className="field">
          {insured ? "Policy number" : "Number"}
          <input maxLength={100} value={form.number} onChange={(e) => set({ number: e.target.value })} />
        </label>
        <label className="field">
          {insured ? "Insurer" : "Issued by"}
          <input maxLength={200} value={form.issuer} onChange={(e) => set({ issuer: e.target.value })} />
        </label>
        {insured && (
          <label className="field">
            Premium for the term, $
            <input
              type="number"
              min={0}
              step={0.01}
              value={form.premium}
              onChange={(e) => set({ premium: e.target.value })}
            />
          </label>
        )}
      </div>
      {may("documents.create") && <ScanBox label="New document" onChange={setFiles} />}
      {insured && files.length > 0 && <PolicyPapers type={paper} onChange={setPaper} />}
    </Sheet>
  );
}
function RenewById({ id, close }: { id: string; close: () => void }) {
  const query = useRecord(id, true);
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <ReadingSheet query={fresh} what="Record" close={close}>
      {query.data && <RenewOnce record={query.data} close={close} />}
    </ReadingSheet>
  );
}
/** Goes by the record as it was opened: once this form has renewed it, it reads as renewed too. */
function RenewOnce({ record, close }: { record: ComplianceRecord; close: () => void }) {
  const [next] = useState(record.renewedById);
  return next ? <Renewed id={next} close={close} /> : <Renew record={record} close={close} />;
}
function Renewed({ id, close }: { id: string; close: () => void }) {
  const go = useNavigate();
  return (
    <Sheet
      title="Already renewed"
      submit="View next term"
      dismiss="Close"
      busy={false}
      close={close}
      onSubmit={() => {
        close();
        go(`/compliance/records/${id}`);
      }}
    >
      <p className="muted">The next term is already recorded.</p>
    </Sheet>
  );
}

/** Opens what puts a paper right: a new date, or the next term of a record. */
export function RenewButton({ paper, quiet = false }: { paper: Renewable; quiet?: boolean }) {
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  const { holder, field, record, what } = paper;
  const allowed = field
    ? holder.kind in UPDATES && may(UPDATES[holder.kind as Kept])
    : may("compliance.records.renew") && !!record && !record.renewedById;
  if (!allowed) return null;
  return (
    <button
      type="button"
      className={`button${quiet ? " quiet" : ""}`}
      disabled={!online}
      onClick={() =>
        show((close) =>
          field ? (
            <SetDate holder={holder} field={field} close={close} />
          ) : (
            <RenewById id={record?.id ?? ""} close={close} />
          ),
        )
      }
    >
      <Glyph>{field && paper.on === undefined ? "Set date" : "Record renewal"}</Glyph>
      <span className="hidden">
        : {holder.name}, {what}
      </span>
    </button>
  );
}
type Renewable = Omit<Paper, "key" | "record"> & { record?: { id: string; renewedById?: string | null } };

/** What can be done from the list about a paper that runs out. */
export function ItemActions({ item }: { item: Item }) {
  const { subject, operations, facts } = item;
  if (item.kind === "ifta_return_due")
    return (
      <div className="actions">
        <Link className="button quiet" to={`/fuel-tax/returns/${subject.id}`}>
          Open return
        </Link>
      </div>
    );
  const field = fieldOf(item);
  if (field) {
    const kind = subject.type as Kept;
    if (!(kind in UPDATES) || !operations.includes(UPDATES[kind])) return null;
    const name =
      kind === "driver" ? subject.label : `${kind === "truck" ? "Truck" : "Trailer"} ${subject.label}`;
    return (
      <div className="actions">
        <RenewButton
          paper={{ holder: { kind, id: subject.id, name }, field, what: FIELDS[field].what, on: facts.dueOn }}
        />
      </div>
    );
  }
  if (!operations.includes("compliance.records.renew")) return null;
  const holder: Holder = { kind: "company", id: "company", name: item.related[0]?.label ?? "Company" };
  return (
    <div className="actions">
      <RenewButton paper={{ holder, record: { id: subject.id }, what: subject.label, on: facts.dueOn }} />
    </div>
  );
}

function Archive({ record, close }: { record: ComplianceRecord; close: () => void }) {
  const { client } = useInstall().session;
  const save = useComplianceSave((archived: boolean, idempotencyKey) =>
    client.compliance.records.update(record.id, { archived }, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Archive ${record.label}?`}
      submit="Archive"
      dismiss="Cancel"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => save.mutate(true, { onSuccess: close })}
    >
      <p className="muted">Stops reminders and dispatch checks. You can restore it later.</p>
    </Sheet>
  );
}

function AddScan({ record, close }: { record: ComplianceRecord; close: () => void }) {
  const { client } = useInstall().session;
  const insurance = record.kind === "insurance";
  const [paper, setPaper] = useState<PolicyPaper>("certificate_of_insurance");
  const type = insurance ? paper : "permit";
  const [files, setFiles] = useState<File[]>([]);
  const save = useComplianceSave((_: string, idempotencyKey) =>
    client.documents.create(
      { metadata: { type, links: [{ kind: "complianceRecord", id: record.id }] }, pages: files },
      { idempotencyKey },
    ),
  );
  return (
    <Sheet
      title={`Add a document to ${record.label}`}
      submit="Add"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => save.mutate([type, ...fileNames(files)].join("\n"), { onSuccess: close })}
    >
      {insurance && <PolicyPapers type={paper} onChange={setPaper} />}
      <ScanBox label="PDF or page images" required onChange={setFiles} />
    </Sheet>
  );
}

const findCustomers = (client: Client) => async (q: string, signal: AbortSignal) =>
  (await client.customers.list({ limit: 10, ...(q ? { q } : {}) }, { signal })).items.map(({ id, name }) => ({
    id,
    label: name,
  }));

/** Emails the certificate on file to whoever asked for it. */
function SendCertificate({ record, close }: { record: ComplianceRecord; close: () => void }) {
  const { client } = useInstall().session;
  const may = useCan();
  const [customer, setCustomer] = useState<Choice>();
  const [form, setForm] = useState({ to: "", message: "" });
  const save = useComplianceSave((body: Body<"compliance.certificates.send">, idempotencyKey) =>
    client.compliance.certificates.send(record.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Send certificate: ${record.label}`}
      submit="Send"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            to: form.to.split(/[\s,;]+/).filter(Boolean),
            ...(customer ? { customerId: customer.id } : {}),
            ...(form.message.trim() ? { message: form.message.trim() } : {}),
          },
          {
            onSuccess: ({ to }) => {
              say(`Certificate queued to send to ${to.join(", ")}.`);
              close();
            },
          },
        )
      }
    >
      <p className="muted">Sends the latest certificate on file as a PDF.</p>
      <label className="field">
        To (comma-separated)
        <input
          required
          maxLength={2000}
          value={form.to}
          onChange={(e) => setForm({ ...form, to: e.target.value })}
        />
      </label>
      {may("customers.list") && (
        <Pick
          label="Customer"
          of="customers"
          optional
          find={findCustomers(client)}
          value={customer}
          onChange={setCustomer}
        />
      )}
      <label className="field">
        Message
        <textarea
          rows={3}
          maxLength={2000}
          value={form.message}
          onChange={(e) => setForm({ ...form, message: e.target.value })}
        />
      </label>
    </Sheet>
  );
}

/** Asks the agent by email for a certificate that names somebody. */
function AskAgent({ record, close }: { record: ComplianceRecord; close: () => void }) {
  const { client } = useInstall().session;
  const may = useCan()("customers.list");
  const [customer, setCustomer] = useState<Choice>();
  const [form, setForm] = useState({ holderName: "", holderAddress: "", message: "", additional: "" });
  const save = useComplianceSave((body: Body<"compliance.certificates.request">, idempotencyKey) =>
    client.compliance.certificates.request(record.id, body, { idempotencyKey }),
  );
  const named = !customer;
  // Somebody who isn't a customer has no requirements on record to go by.
  const additional = named && !form.additional ? "no" : form.additional;
  return (
    <Sheet
      title="Request certificate from agent"
      submit="Send request"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            ...(customer
              ? { customerId: customer.id }
              : {
                  holderName: form.holderName.trim(),
                  ...(form.holderAddress.trim() ? { holderAddress: form.holderAddress.trim() } : {}),
                }),
            ...(additional ? { additionalInsured: additional === "yes" } : {}),
            ...(form.message.trim() ? { message: form.message.trim() } : {}),
          },
          {
            onSuccess: ({ to, holderName, additionalInsured }) => {
              say(
                `Certificate requested from ${to}, naming ${holderName}${additionalInsured ? " as additional insured" : ""}.`,
              );
              close();
            },
          },
        )
      }
    >
      <p className="muted">Sent to {record.insurance?.agentEmail}. Replies go to your company.</p>
      {may && (
        <Pick
          label="Certificate holder (customer)"
          of="customers"
          optional
          find={findCustomers(client)}
          value={customer}
          onChange={setCustomer}
        />
      )}
      {named && (
        <>
          <label className="field">
            {may ? "Or other name" : "Certificate holder"}
            <input
              required
              maxLength={200}
              value={form.holderName}
              onChange={(e) => setForm({ ...form, holderName: e.target.value })}
            />
          </label>
          <label className="field">
            Address
            <input
              maxLength={300}
              value={form.holderAddress}
              onChange={(e) => setForm({ ...form, holderAddress: e.target.value })}
            />
          </label>
        </>
      )}
      <label className="field">
        Additional insured?
        <select value={additional} onChange={(e) => setForm({ ...form, additional: e.target.value })}>
          {customer && <option value="">If the customer requires it</option>}
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </label>
      <label className="field">
        Message
        <textarea
          rows={3}
          maxLength={2000}
          value={form.message}
          onChange={(e) => setForm({ ...form, message: e.target.value })}
        />
      </label>
    </Sheet>
  );
}

export function RecordActions({ record }: { record: ComplianceRecord }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  const restore = useComplianceSave((archived: boolean, idempotencyKey) =>
    client.compliance.records.update(record.id, { archived }, { idempotencyKey }),
  );
  // The server sends the newest certificate on file, and only while the policy is in force.
  const { documents } = useNamed(record.insurance ? record.documentIds : []);
  // A carrier's certificates come from the carrier: the server sends none in this company's name.
  const ours = record.holder.kind !== "carrier";
  const sends =
    ours &&
    (record.status === "active" || record.status === "expiring") &&
    documents.some(({ type }) => type === "certificate_of_insurance");
  const holder: Holder = {
    kind: record.holder.kind,
    id: record.holder.id ?? "company",
    name: record.holder.label,
  };
  const button = (label: string, make: (close: () => void) => React.ReactNode) => (
    <button type="button" className="button quiet" disabled={!online} onClick={() => show(make)}>
      <Glyph>{label}</Glyph>
    </button>
  );
  if (record.archived)
    return may("compliance.records.update") ? (
      <div className="actions">
        <button
          type="button"
          className="button quiet"
          disabled={!online || restore.isPending}
          onClick={() => restore.mutate(false)}
        >
          <Glyph>Restore</Glyph>
        </button>
        {restore.error && (
          <p className="problem" role="alert">
            {restore.error.message}
          </p>
        )}
      </div>
    ) : null;
  return (
    <div className="actions">
      <RenewButton paper={{ holder, record, what: record.label, on: record.expiresOn }} />
      {may("compliance.records.update") && (
        <Link className="button quiet" to={`/compliance/records/${record.id}/edit`}>
          <Glyph>Edit</Glyph>
        </Link>
      )}
      {may("compliance.records.update") &&
        may("documents.create") &&
        button("Add document", (close) => <AddScan record={record} close={close} />)}
      {record.insurance &&
        may("compliance.certificates.send") &&
        sends &&
        button("Send certificate", (close) => <SendCertificate record={record} close={close} />)}
      {ours &&
        record.insurance?.agentEmail &&
        may("compliance.certificates.request") &&
        button("Request certificate", (close) => <AskAgent record={record} close={close} />)}
      {may("compliance.records.update") &&
        button("Archive", (close) => <Archive record={record} close={close} />)}
    </div>
  );
}

/** Lists a truck, trailer or driver on a policy. */
export function AddToPolicy({ record, close }: { record: ComplianceRecord; close: () => void }) {
  const { client } = useInstall().session;
  const kinds = [
    ...(record.insurance?.schedulesUnits ? (["truck", "trailer"] as const) : []),
    ...(record.insurance?.schedulesDrivers ? (["driver"] as const) : []),
  ];
  const [picked, setPicked] = useState<Choice>();
  const [form, setForm] = useState({ addedOn: "", value: "" });
  const save = useComplianceSave((body: Body<"compliance.schedule.add">, idempotencyKey) =>
    client.compliance.schedule.add(record.id, body, { idempotencyKey }),
  );
  const chosen = picked && holderOf(picked);
  return (
    <Sheet
      title={`List on ${record.label}`}
      submit="Add"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        chosen &&
        save.mutate(
          {
            ...(chosen.kind === "driver"
              ? { driverId: chosen.id }
              : chosen.kind === "truck"
                ? { truckId: chosen.id }
                : { trailerId: chosen.id }),
            ...(form.value && chosen.kind !== "driver" ? { statedValue: Number(form.value) } : {}),
            ...(form.addedOn ? { addedOn: form.addedOn } : {}),
          },
          { onSuccess: close },
        )
      }
    >
      <Pick
        label={
          kinds.length > 2
            ? "Truck, trailer or driver"
            : kinds[0] === "driver"
              ? "Driver"
              : "Truck or trailer"
        }
        of={kinds.join()}
        find={findHolders(client, kinds)}
        value={picked}
        onChange={setPicked}
      />
      <div className="pair">
        <label className="field">
          Covered from (default: today)
          <input
            type="date"
            value={form.addedOn}
            onChange={(e) => setForm({ ...form, addedOn: e.target.value })}
          />
        </label>
        {chosen?.kind !== "driver" && (
          <label className="field">
            Insured value, $
            <input
              type="number"
              min={0}
              step={0.01}
              value={form.value}
              onChange={(e) => setForm({ ...form, value: e.target.value })}
            />
          </label>
        )}
      </div>
    </Sheet>
  );
}

export function TakeOffPolicy(props: {
  record: string;
  entry: { id: string; addedOn: string };
  name: string;
  close: () => void;
}) {
  const { record, entry, name, close } = props;
  // One that isn't covered yet can come off no sooner than it goes on.
  const later = entry.addedOn > dayOf(Date.now()) ? entry.addedOn : "";
  const { client } = useInstall().session;
  const [removedOn, setRemovedOn] = useState(later);
  const save = useComplianceSave((body: Body<"compliance.schedule.remove">, idempotencyKey) =>
    client.compliance.schedule.remove(record, entry.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Remove ${name} from this policy?`}
      submit="Remove"
      dismiss="Cancel"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => save.mutate(removedOn ? { removedOn } : {}, { onSuccess: close })}
    >
      <p className="muted">Updates your record only. Notify the insurer.</p>
      <label className="field">
        Removed as of{!later && " (default: today)"}
        <input
          type="date"
          required={!!later}
          min={entry.addedOn}
          value={removedOn}
          onChange={(e) => setRemovedOn(e.target.value)}
        />
      </label>
    </Sheet>
  );
}
