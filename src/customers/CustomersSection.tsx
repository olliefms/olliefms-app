import { type Body, OllieApiError, type Result } from "@olliefms/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, Route, Routes, useNavigate, useParams } from "react-router";
import { NotFound, useInstall, useOnline, useTitle } from "../app.js";
import { addressSays, useLeases } from "../compliance/carriers.js";
import { LeasesTo } from "../compliance/Leases.js";
import { CustomerFactoring } from "../factoring/CustomerFactoring.js";
import { LoadPages, useLoadPages } from "../loads/AllLoads.js";
import { money, PAPERS, paper } from "../loads/model.js";
import { openedOn, useSave, useSaveAbout } from "../save.js";
import { MINUTE } from "../time.js";
import { useCan, useHolds, useOn } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { COUNTRIES } from "../ui/countries.js";
import { Fact, FactGroup, FactGroups } from "../ui/Facts.js";
import { Glyph } from "../ui/Glyph.js";
import { GraceBox, graceSays, useKeepsGrace } from "../ui/Grace.js";
import { Paged, usePages } from "../ui/Pages.js";
import { dial } from "../ui/phone.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { type Column, Flag, Table } from "../ui/Table.js";
import { Statements } from "./Statements.js";

type Customer = Result<"customers.get">;
type Patch = Body<"customers.update">;
type Paper = NonNullable<Patch["requiredDocuments"]>[number];

const terms = (days: number | null) => (days === null || days === 0 ? "Due on receipt" : `Net ${days}`);

function useCustomer(id: string, fresh = false) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["customers", "one", id],
    refetchOnMount: fresh ? "always" : true,
    queryFn: () => client.customers.get(id),
  });
}

function List() {
  const on = useOn();
  const { client } = useInstall().session;
  const may = useCan();
  const { params, q, set, box } = useAsked();
  const archived = params.get("archived") === "true";
  useTitle("Customers");
  const customers = usePages({
    queryKey: ["customers", "all", archived, q],
    sorts: ["name"],
    usual: "name",
    read: (paging, options) =>
      client.customers.list(
        {
          archived: archived ? "true" : "false",
          ...(q ? { q } : {}),
          ...paging,
        },
        options,
      ),
  });
  const { rows } = customers;
  const owing = on("invoicing") && rows.some((customer) => customer.creditExposure);
  const columns: Column<Customer>[] = [
    {
      name: "Customer",
      sort: "name",
      cell: ({ id, name, creditExposure }) => (
        <>
          <Link to={`/customers/${id}`}>{name}</Link>
          {owing && creditExposure?.overLimit && <Flag>Over credit limit</Flag>}
        </>
      ),
    },
    {
      name: "City",
      cell: ({ billingAddress: at }) => at && `${at.city}, ${at.state}`,
    },
    { name: "Phone", cell: ({ phone }) => phone && <a href={dial(phone)}>{phone}</a> },
    { name: "Terms", cell: ({ paymentTermsDays }) => terms(paymentTermsDays) },
  ];
  if (owing)
    columns.push(
      {
        name: "Credit limit",
        amount: true,
        cell: ({ creditLimit }) => (creditLimit === null ? null : money(creditLimit)),
      },
      {
        name: "Overdue",
        amount: true,
        cell: ({ creditExposure }) =>
          !!creditExposure?.overdue && <span className="late">{money(creditExposure.overdue)}</span>,
      },
      {
        name: "Balance",
        amount: true,
        cell: ({ creditExposure }) => creditExposure && money(creditExposure.total),
      },
    );
  return (
    <>
      <header className="top">
        <h1>Customers</h1>
        <div className="actions">
          {may("customers.create") && (
            <Link className="button" to="/customers/new">
              <Glyph>New customer</Glyph>
            </Link>
          )}
          {may("settings.requiredDocuments.put") && may("settings.requiredDocuments.get") && (
            <Opens sheet={(close) => <UsualPapers close={close} />}>Default documents</Opens>
          )}
        </div>
      </header>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={200} placeholder="Name" {...box} />
        </label>
        <label className="field">
          Show
          <select value={archived ? "true" : ""} onChange={(e) => set("archived", e.target.value)}>
            <option value="">Active</option>
            <option value="true">Archived</option>
          </select>
        </label>
      </search>
      <Paged list={customers} what="Customers">
        <Table
          title="Customers"
          columns={columns}
          rows={rows}
          sorting={customers.sorting}
          empty="No customers found."
        >
          {owing && <p className="muted">Balances include uninvoiced loads.</p>}
        </Table>
      </Paged>
    </>
  );
}

const WAYS = {
  email: "Email",
  portal: "Customer portal",
  mail: "Mail",
  none: "Not sent",
  factoring: "Via factor",
  edi: "EDI",
};

function Page() {
  const { id = "" } = useParams();
  const query = useCustomer(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/customers">Customers</Link>
      </p>
      <Reading query={query} what="Customer">
        {query.data && <Detail customer={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ customer }: { customer: Customer }) {
  const may = useCan();
  const holds = useHolds();
  const address = customer.billingAddress;
  useTitle(customer.name);
  return (
    <>
      <header className="top">
        <h1>{customer.name}</h1>
        <div className="actions">
          {may("loads.create") && !customer.archived && (
            <Link
              className="button"
              to={`/loads/new?${new URLSearchParams({ customer: customer.id, name: customer.name })}`}
            >
              <Glyph>New load</Glyph>
            </Link>
          )}
          {may("invoices.create") && may("loads.list") && holds("rates:read") && (
            <Link
              className="button quiet"
              to={`/billing/invoices/new?${new URLSearchParams({ customer: customer.id, name: customer.name })}`}
            >
              <Glyph>Bill several loads</Glyph>
            </Link>
          )}
          {may("customers.update") && (
            <Link className="button quiet" to={`/customers/${customer.id}/edit`}>
              <Glyph>Edit</Glyph>
            </Link>
          )}
        </div>
      </header>
      {customer.archived && <p className="old">Archived: no new loads.</p>}
      <div className="trip">
        <div>{may("loads.list") && <Loads id={customer.id} />}</div>
        <div>
          <Owes customer={customer} />
          {customer.notes && (
            <section className="card">
              <h2>Internal notes</h2>
              <p className="notes">{customer.notes}</p>
            </section>
          )}
          <section className="card">
            <h2>Contact</h2>
            <dl className="facts">
              <dt>Phone</dt>
              <dd>{customer.phone ? <a href={dial(customer.phone)}>{customer.phone}</a> : "None"}</dd>
              <dt>Address</dt>
              <dd>
                {address
                  ? [address.line1, address.line2, address.city, address.state, address.postalCode]
                      .filter(Boolean)
                      .join(", ")
                  : "None"}
              </dd>
              {customer.mcNumber && (
                <>
                  <dt>MC number</dt>
                  <dd>{customer.mcNumber}</dd>
                </>
              )}
              {customer.dotNumber && (
                <>
                  <dt>DOT number</dt>
                  <dd>{customer.dotNumber}</dd>
                </>
              )}
              {!!customer.arrivalGraceMinutes && (
                <>
                  <dt>Arrival grace</dt>
                  <dd>{graceSays(customer.arrivalGraceMinutes)}</dd>
                </>
              )}
            </dl>
          </section>
          <section className="card">
            <h2>Billing</h2>
            <dl className="facts">
              <dt>Terms</dt>
              <dd>{terms(customer.paymentTermsDays)}</dd>
              <dt>Invoices go</dt>
              <dd>
                {customer.invoiceDelivery.method
                  ? WAYS[customer.invoiceDelivery.method]
                  : customer.invoiceEmails.length
                    ? WAYS.email
                    : WAYS.portal}
              </dd>
              {customer.invoiceEmails.length > 0 && (
                <>
                  <dt>To</dt>
                  <dd>{customer.invoiceEmails.join(", ")}</dd>
                </>
              )}
              <dt>Required documents</dt>
              <dd>{customer.requiredDocuments.map(paper).join(", ") || "None"}</dd>
            </dl>
          </section>
          <AsCarrier customer={customer} />
          <CustomerFactoring id={customer.id} name={customer.name} />
          <Statements customer={customer} />
        </div>
      </div>
    </>
  );
}

/** What it has as a carrier that trucks are leased to, with those leases. */
function AsCarrier({ customer: { id, carrier } }: { customer: Customer }) {
  const leases = useLeases().data?.some((lease) => lease.carrier.id === id);
  if (!carrier && !leases) return null;
  return (
    <section className="card">
      <h2>Carrier</h2>
      {carrier && (
        <dl className="facts">
          <Fact name="Legal name">{carrier.legalName}</Fact>
          <Fact name="SCAC">{carrier.scac}</Fact>
          <Fact name="Based at">{addressSays(carrier.address)}</Fact>
          <Fact name="Phone">{carrier.phone && <a href={dial(carrier.phone)}>{carrier.phone}</a>}</Fact>
          <Fact name="Email">{carrier.email && <a href={`mailto:${carrier.email}`}>{carrier.email}</a>}</Fact>
        </dl>
      )}
      <LeasesTo carrierId={id} />
    </section>
  );
}

function Loads({ id }: { id: string }) {
  return <LoadPages pages={useLoadPages({ customerId: id })} title="Recent loads" customer={false} />;
}

const AGES = {
  current: "Not due yet",
  days1to30: "1 to 30 days late",
  days31to60: "31 to 60 days late",
  days61to90: "61 to 90 days late",
  over90: "Over 90 days late",
} as const;

function Owes({ customer }: { customer: Customer }) {
  const { client } = useInstall().session;
  const on = useOn();
  const allowed = useCan()("customers.account");
  const account = useQuery({
    queryKey: ["customers", "account", customer.id],
    enabled: allowed,
    staleTime: MINUTE,
    queryFn: () => client.customers.account(customer.id),
  }).data;
  const { creditExposure: exposure, creditLimit } = customer;
  if (!on("invoicing") || (!exposure && !account)) return null;
  return (
    <section className="card">
      <h2>Receivables</h2>
      {exposure?.overLimit && creditLimit !== null && (
        <p className="late">Over credit limit by {money(exposure.total - creditLimit)}</p>
      )}
      <FactGroups>
        <FactGroup>
          {account
            ? Object.entries(AGES)
                .filter(([age]) => age === "current" || account.buckets[age as keyof typeof AGES])
                .map(([age, label]) => (
                  <div key={age}>
                    <dt>{label}</dt>
                    <dd>{money(account.buckets[age as keyof typeof AGES])}</dd>
                  </div>
                ))
            : exposure && (
                <>
                  <dt>Overdue</dt>
                  <dd>{money(exposure.overdue)}</dd>
                  <dt>Invoiced, not due yet</dt>
                  <dd>{money(exposure.invoiced)}</dd>
                </>
              )}
          {account && account.credit > 0 && (
            <>
              <dt>Credit</dt>
              <dd>{money(account.credit)}</dd>
            </>
          )}
          {exposure && (
            <>
              <dt>Uninvoiced loads</dt>
              <dd>{money(exposure.uninvoiced)}</dd>
            </>
          )}
        </FactGroup>
        <FactGroup>
          <Fact name="Credit limit">{creditLimit === null ? "None" : money(creditLimit)}</Fact>
          {account && account.payHistory.averageDaysToPay !== null && (
            <>
              <dt>Average days to pay</dt>
              <dd>{Math.round(account.payHistory.averageDaysToPay)} days</dd>
            </>
          )}
        </FactGroup>
      </FactGroups>
    </section>
  );
}

const draftOf = (c: Customer | undefined) => ({
  name: c?.name ?? "",
  phone: c?.phone ?? "",
  invoiceEmails: c?.invoiceEmails.join(", ") ?? "",
  paymentTermsDays: c?.paymentTermsDays?.toString() ?? "",
  creditLimit: c?.creditLimit?.toString() ?? "",
  // With nothing to take one from, 0 is the same as none.
  arrivalGraceMinutes: c?.arrivalGraceMinutes ? String(c.arrivalGraceMinutes) : "",
  mcNumber: c?.mcNumber ?? "",
  dotNumber: c?.dotNumber ?? "",
  notes: c?.notes ?? "",
  line1: c?.billingAddress?.line1 ?? "",
  line2: c?.billingAddress?.line2 ?? "",
  city: c?.billingAddress?.city ?? "",
  state: c?.billingAddress?.state ?? "",
  postalCode: c?.billingAddress?.postalCode ?? "",
  country: c?.billingAddress?.country ?? "US",
  legalName: c?.carrier?.legalName ?? "",
  scac: c?.carrier?.scac ?? "",
  carrierPhone: c?.carrier?.phone ?? "",
  carrierEmail: c?.carrier?.email ?? "",
  carrierLine1: c?.carrier?.address?.line1 ?? "",
  carrierLine2: c?.carrier?.address?.line2 ?? "",
  carrierCity: c?.carrier?.address?.city ?? "",
  carrierState: c?.carrier?.address?.state ?? "",
  carrierPostalCode: c?.carrier?.address?.postalCode ?? "",
  carrierCountry: c?.carrier?.address?.country ?? "US",
});
export type CustomerDraft = ReturnType<typeof draftOf>;
const ADDRESS = ["line1", "line2", "city", "state", "postalCode", "country"] as const;

const BASE = [
  "carrierLine1",
  "carrierLine2",
  "carrierCity",
  "carrierState",
  "carrierPostalCode",
  "carrierCountry",
] as const;
const AS_CARRIER = {
  legalName: "legalName",
  scac: "scac",
  carrierPhone: "phone",
  carrierEmail: "email",
} as const;

/** Only what changed, as the server takes it. An address goes whole. */
export function customerPatch(now: CustomerDraft, was: CustomerDraft): Patch {
  const changed = (name: keyof CustomerDraft) => now[name].trim() !== was[name].trim();
  const text = (name: "phone" | "mcNumber" | "dotNumber" | "notes") =>
    changed(name) ? { [name]: now[name].trim() || null } : {};
  const count = (name: "paymentTermsDays" | "creditLimit" | "arrivalGraceMinutes") =>
    changed(name) ? { [name]: now[name].trim() ? Number(now[name]) : null } : {};
  const line = (name: keyof CustomerDraft) => now[name].trim();
  const [line1, line2, city, state, postalCode, country] = BASE.map(line) as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const carrier = {
    ...Object.fromEntries(
      (Object.keys(AS_CARRIER) as (keyof typeof AS_CARRIER)[])
        .filter(changed)
        .map((name) => [AS_CARRIER[name], line(name) || null]),
    ),
    ...(BASE.some(changed)
      ? {
          address: line1
            ? { line1, line2: line2 || null, city, state, postalCode: postalCode || null, country }
            : null,
        }
      : {}),
  };
  return {
    ...(changed("name") ? { name: now.name.trim() } : {}),
    ...text("phone"),
    ...text("mcNumber"),
    ...text("dotNumber"),
    ...text("notes"),
    ...count("paymentTermsDays"),
    ...count("creditLimit"),
    ...count("arrivalGraceMinutes"),
    ...(changed("invoiceEmails")
      ? { invoiceEmails: now.invoiceEmails.split(/[\s,;]+/).filter(Boolean) }
      : {}),
    ...(ADDRESS.some(changed)
      ? {
          billingAddress: line("line1")
            ? {
                line1: line("line1"),
                line2: line("line2") || null,
                city: line("city"),
                state: line("state"),
                postalCode: line("postalCode") || null,
                country: line("country"),
              }
            : null,
        }
      : {}),
    ...(Object.keys(carrier).length ? { carrier } : {}),
  };
}

function Form({ customer }: { customer?: Customer }) {
  const { client } = useInstall().session;
  const queries = useQueryClient();
  const go = useNavigate();
  const online = useOnline();
  const [was] = useState(() => draftOf(customer));
  const [form, setForm] = useState(was);
  const [old] = useState(customer?.requiredDocuments as Paper[] | undefined);
  const [required, setRequired] = useState(old);
  useTitle(customer ? `Edit ${customer.name}` : "New customer");
  const [guard] = useState(() => openedOn("customer"));
  const save = useSave(
    async (body: Patch, idempotencyKey) => {
      if (!customer) return client.customers.create(body as Body<"customers.create">, { idempotencyKey });
      await guard(idempotencyKey, async () => {
        const now = await client.customers.get(customer.id);
        return (
          Object.keys(customerPatch(draftOf(now), was)).some((name) => name in body) ||
          (!!body.requiredDocuments && now.requiredDocuments.join() !== old?.join())
        );
      });
      return client.customers.update(customer.id, body, { idempotencyKey });
    },
    () => {
      // Whether a truck is late goes by the customer's grace.
      for (const key of [
        "customers",
        "find",
        "loads",
        "attention",
        "trips",
        "plans",
        "performance",
        "compliance",
      ])
        queries.invalidateQueries({ queryKey: [key] });
    },
  );
  const send = (e: FormEvent) => {
    e.preventDefault();
    const papers = required && required !== old ? { requiredDocuments: required } : {};
    const body = { ...customerPatch(form, was), ...papers };
    if (customer && !Object.keys(body).length) return go(`/customers/${customer.id}`);
    save.mutate(body, { onSuccess: (saved) => go(`/customers/${saved.id}`) });
  };
  const box = (name: keyof CustomerDraft, label: string, more: React.ComponentProps<"input"> = {}) => (
    <label className="field">
      {label}
      <input
        value={form[name]}
        onChange={(e) => setForm({ ...form, [name]: e.target.value })}
        maxLength={200}
        {...more}
      />
    </label>
  );
  const addressed = !!form.line1.trim();
  const graced = useKeepsGrace(customer);
  // A new one is no carrier yet as far as anybody knows: the server has to know the fields.
  const leases = useLeases().data;
  const carries = customer ? "carrier" in customer : !!leases;
  const [opened, setOpened] = useState(!!customer?.carrier);
  const based = !!form.carrierLine1.trim();
  return (
    <>
      <h1>{customer ? `Edit ${customer.name}` : "New customer"}</h1>
      <form className="form" onSubmit={send}>
        <fieldset className="card">
          <legend>Customer</legend>
          {box("name", "Name", { required: true })}
          <div className="pair">
            {box("phone", "Phone", { type: "tel", maxLength: 40 })}
            {box("mcNumber", "MC number", { maxLength: 20 })}
            {box("dotNumber", "DOT number", { maxLength: 20 })}
            {graced && (
              <GraceBox
                value={form.arrivalGraceMinutes}
                set={(arrivalGraceMinutes) => setForm({ ...form, arrivalGraceMinutes })}
              />
            )}
          </div>
          {graced && (
            <p className="muted">A truck is late only after the grace. Counts for past loads too.</p>
          )}
        </fieldset>
        <fieldset className="card">
          <legend>Billing address</legend>
          {box("line1", "Address", {
            required: !!(form.city || form.state || form.postalCode || form.line2),
          })}
          {box("line2", "Address line 2")}
          <div className="pair">
            {box("city", "City", { required: addressed, maxLength: 100 })}
            {box("state", "State or province, such as TX", { required: addressed, maxLength: 64 })}
            {box("postalCode", "Postal code", { maxLength: 20 })}
            <label className="field">
              Country
              <select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })}>
                {!COUNTRIES.some(([code]) => code === form.country) && <option>{form.country}</option>}
                {COUNTRIES.map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </fieldset>
        <fieldset className="card">
          <legend>Billing</legend>
          {box("invoiceEmails", "Invoice emails (comma-separated)", { maxLength: 2000 })}
          <div className="pair">
            {box("paymentTermsDays", "Terms, days (blank: due on receipt)", {
              type: "number",
              min: 0,
              max: 365,
            })}
            {box("creditLimit", "Credit limit, $ (blank: none)", { type: "number", min: 0, step: 0.01 })}
          </div>
          <fieldset>
            <legend>Documents required to invoice</legend>
            {!customer && !required && <p className="muted">None selected: uses your defaults.</p>}
            <PaperTicks ticked={required ?? []} set={setRequired} />
          </fieldset>
        </fieldset>
        {carries && (
          <details
            className="card"
            open={opened}
            onToggle={(e) => setOpened(e.currentTarget.open)}
            // A box that is wrong has to be in sight, or nothing would seem to happen.
            onInvalidCapture={() => setOpened(true)}
          >
            <summary>
              <h2>Carrier details</h2>
            </summary>
            <p className="muted">For a carrier your trucks are leased to.</p>
            <div className="pair">
              {box("legalName", "Legal name")}
              {box("scac", "SCAC", { maxLength: 4, pattern: "[A-Za-z]{2,4}", title: "2 to 4 letters" })}
              {box("carrierPhone", "Safety or permits phone", { type: "tel", maxLength: 40 })}
              {box("carrierEmail", "Safety or permits email", { type: "email", maxLength: 254 })}
            </div>
            {box("carrierLine1", "Based at", {
              required: !!(
                form.carrierCity ||
                form.carrierState ||
                form.carrierPostalCode ||
                form.carrierLine2
              ),
              placeholder: "Blank: its billing address",
            })}
            {box("carrierLine2", "Address line 2")}
            <div className="pair">
              {box("carrierCity", "City", { required: based, maxLength: 100 })}
              {box("carrierState", "State or province, such as TX", { required: based, maxLength: 64 })}
              {box("carrierPostalCode", "Postal code", { maxLength: 20 })}
              <label className="field">
                Country
                <select
                  value={form.carrierCountry}
                  onChange={(e) => setForm({ ...form, carrierCountry: e.target.value })}
                >
                  {!COUNTRIES.some(([code]) => code === form.carrierCountry) && (
                    <option>{form.carrierCountry}</option>
                  )}
                  {COUNTRIES.map(([code, name]) => (
                    <option key={code} value={code}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </details>
        )}
        <fieldset className="card">
          <legend>Notes</legend>
          <label className="field">
            Internal notes
            <textarea
              rows={4}
              maxLength={10_000}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </label>
        </fieldset>
        {save.error && (
          <p className="problem" role="alert">
            {save.error.message}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={save.isPending || !online}>
            {save.isPending ? "Saving…" : customer ? "Save changes" : "Add customer"}
          </button>
          <button
            type="button"
            className="button quiet"
            onClick={() => go(customer ? `/customers/${customer.id}` : "/customers")}
          >
            Cancel
          </button>
        </div>
      </form>
    </>
  );
}

function PaperTicks({ ticked, set }: { ticked: Paper[]; set: (papers: Paper[]) => void }) {
  return (Object.keys(PAPERS) as (keyof typeof PAPERS)[]).map((type) => (
    <label key={type}>
      <input
        type="checkbox"
        checked={ticked.includes(type)}
        onChange={(e) => {
          const others = ticked.filter((t) => t !== type);
          set(e.target.checked ? [...others, type] : others);
        }}
      />
      {PAPERS[type]}
    </label>
  ));
}

function UsualPapers({ close }: { close: () => void }) {
  const { client } = useInstall().session;
  const query = useQuery({
    queryKey: ["customers", "papers"],
    refetchOnMount: "always",
    queryFn: () => client.settings.requiredDocuments.get(),
  });
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <ReadingSheet query={fresh} what="Default documents" close={close}>
      {fresh.data && <UsualPapersForm was={fresh.data} close={close} />}
    </ReadingSheet>
  );
}

function UsualPapersForm(props: { was: Result<"settings.requiredDocuments.get">; close: () => void }) {
  const { close } = props;
  const { client } = useInstall().session;
  const [was] = useState(props.was);
  const [papers, setPapers] = useState(was.requiredDocuments as Paper[]);
  const [podFromBol, setPodFromBol] = useState(was.podFromBol);
  const [guard] = useState(() => openedOn("list"));
  const save = useSaveAbout(["customers"], async (body: typeof was, idempotencyKey) => {
    await guard(idempotencyKey, async () => {
      const now = await client.settings.requiredDocuments.get();
      return (
        now.podFromBol !== was.podFromBol || now.requiredDocuments.join() !== was.requiredDocuments.join()
      );
    });
    return client.settings.requiredDocuments.put(body, { idempotencyKey });
  });
  return (
    <Sheet
      title="Default documents"
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          { requiredDocuments: papers, podFromBol },
          {
            onSuccess: () => {
              say("Default documents saved.");
              close();
            },
          },
        )
      }
    >
      <p className="muted">Applies to new customers only.</p>
      <fieldset>
        <legend>Documents required to invoice</legend>
        <PaperTicks ticked={papers} set={setPapers} />
      </fieldset>
      <fieldset>
        <legend>Signed BOL</legend>
        <label>
          <input type="checkbox" checked={podFromBol} onChange={(e) => setPodFromBol(e.target.checked)} />
          Accept as proof of delivery
        </label>
      </fieldset>
    </Sheet>
  );
}

function Edit() {
  const { id = "" } = useParams();
  const query = useCustomer(id, true);
  return (
    <Reading query={query} what="Customer">
      {query.data && query.isFetchedAfterMount && <Form key={id} customer={query.data} />}
    </Reading>
  );
}

export function CustomersSection() {
  const may = useCan();
  return (
    <Routes>
      <Route index element={<List />} />
      {may("customers.create") && <Route path="new" element={<Form />} />}
      <Route path=":id" element={<Page />} />
      {may("customers.update") && <Route path=":id/edit" element={<Edit />} />}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
