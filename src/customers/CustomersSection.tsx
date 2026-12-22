import { type Body, OllieApiError, type Result } from "@olliefms/sdk";
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, Route, Routes, useNavigate, useParams } from "react-router";
import { NotFound, useInstall, useOnline, useTitle } from "../app.js";
import { CustomerFactoring } from "../factoring/CustomerFactoring.js";
import { LoadPages, useLoadPages } from "../loads/AllLoads.js";
import { money, PAPERS, paper } from "../loads/model.js";
import { openedOn, useSave, useSaveAbout } from "../save.js";
import { MINUTE } from "../time.js";
import { useCan, useHolds } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { COUNTRIES } from "../ui/countries.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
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
  const { client } = useInstall().session;
  const may = useCan();
  const { params, q, set, box } = useAsked();
  const archived = params.get("archived") === "true";
  useTitle("Customers");
  const customers = useInfiniteQuery({
    queryKey: ["customers", "all", archived, q],
    initialPageParam: "",
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam, signal }) =>
      client.customers.list(
        {
          limit: 50,
          archived: archived ? "true" : "false",
          ...(q ? { q } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
  const rows = customers.data?.pages.flatMap((page) => page.items) ?? [];
  const owing = rows.some((customer) => customer.creditExposure);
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
            <Opens sheet={(close) => <UsualPapers close={close} />}>Usual papers</Opens>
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
      <Reading query={customers} what="Customers">
        <section className="card list loads">
          <ul>
            {rows.map((customer) => (
              <li key={customer.id} className="load">
                <span>
                  <Link to={`/customers/${customer.id}`}>
                    <strong>{customer.name}</strong>
                  </Link>
                  <span className="muted">
                    {customer.billingAddress &&
                      `${customer.billingAddress.city}, ${customer.billingAddress.state}`}
                  </span>
                </span>
                <span className="muted">{terms(customer.paymentTermsDays)}</span>
                <span className="late">
                  {customer.creditExposure?.overLimit
                    ? "Over its credit limit"
                    : customer.creditExposure && customer.creditExposure.overdue > 0
                      ? `${money(customer.creditExposure.overdue)} overdue`
                      : ""}
                </span>
                <span className="amount">
                  {customer.creditExposure && money(customer.creditExposure.total)}
                </span>
              </li>
            ))}
          </ul>
          {!rows.length && (
            <p className="muted" role="status">
              There are no such customers.
            </p>
          )}
          {owing && (
            <p className="muted">The amounts are what each one owes, with its loads not yet invoiced.</p>
          )}
        </section>
        {customers.hasNextPage && (
          <button
            type="button"
            className="button quiet"
            disabled={customers.isFetchingNextPage}
            onClick={() => customers.fetchNextPage()}
          >
            {customers.isFetchingNextPage ? "Reading…" : "Show more"}
          </button>
        )}
      </Reading>
    </>
  );
}

const WAYS = {
  email: "By email",
  portal: "Uploaded to the customer's site",
  mail: "By post",
  none: "Not sent",
  factoring: "Through the factor",
  edi: "By EDI",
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
      {customer.archived && <p className="old">This customer is archived, and takes no new loads.</p>}
      <div className="trip">
        <div>{may("loads.list") && <Loads id={customer.id} />}</div>
        <div>
          <Owes customer={customer} />
          <Statements customer={customer} />
          <CustomerFactoring id={customer.id} name={customer.name} />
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
              <dt>With each invoice</dt>
              <dd>{customer.requiredDocuments.map(paper).join(", ") || "Nothing more"}</dd>
            </dl>
          </section>
          <section className="card">
            <h2>Contact</h2>
            <dl className="facts">
              <dt>Phone</dt>
              <dd>
                {customer.phone ? (
                  <a href={`tel:${customer.phone.replace(/[^\d+]/g, "")}`}>{customer.phone}</a>
                ) : (
                  "None"
                )}
              </dd>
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
            </dl>
            {customer.notes && <p className="notes">{customer.notes}</p>}
          </section>
        </div>
      </div>
    </>
  );
}

function Loads({ id }: { id: string }) {
  return <LoadPages pages={useLoadPages({ customerId: id })} title="Newest loads shown" customer={false} />;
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
  const allowed = useCan()("customers.account");
  const account = useQuery({
    queryKey: ["customers", "account", customer.id],
    enabled: allowed,
    staleTime: MINUTE,
    queryFn: () => client.customers.account(customer.id),
  }).data;
  const { creditExposure: exposure, creditLimit } = customer;
  if (!exposure && !account) return null;
  return (
    <section className="card">
      <h2>What it owes</h2>
      {exposure?.overLimit && creditLimit !== null && (
        <p className="late">Over its credit limit by {money(exposure.total - creditLimit)}</p>
      )}
      <dl className="facts">
        {account
          ? Object.entries(AGES).map(([age, label]) => (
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
            <dt>Its credit with us</dt>
            <dd>{money(account.credit)}</dd>
          </>
        )}
        {exposure && (
          <>
            <dt>Loads not invoiced yet</dt>
            <dd>{money(exposure.uninvoiced)}</dd>
          </>
        )}
        <dt>Credit limit</dt>
        <dd>{creditLimit === null ? "None set" : money(creditLimit)}</dd>
        {account && account.payHistory.averageDaysToPay !== null && (
          <>
            <dt>Usually pays in</dt>
            <dd>{Math.round(account.payHistory.averageDaysToPay)} days</dd>
          </>
        )}
      </dl>
    </section>
  );
}

const draftOf = (c: Customer | undefined) => ({
  name: c?.name ?? "",
  phone: c?.phone ?? "",
  invoiceEmails: c?.invoiceEmails.join(", ") ?? "",
  paymentTermsDays: c?.paymentTermsDays?.toString() ?? "",
  creditLimit: c?.creditLimit?.toString() ?? "",
  mcNumber: c?.mcNumber ?? "",
  dotNumber: c?.dotNumber ?? "",
  notes: c?.notes ?? "",
  line1: c?.billingAddress?.line1 ?? "",
  line2: c?.billingAddress?.line2 ?? "",
  city: c?.billingAddress?.city ?? "",
  state: c?.billingAddress?.state ?? "",
  postalCode: c?.billingAddress?.postalCode ?? "",
  country: c?.billingAddress?.country ?? "US",
});
export type CustomerDraft = ReturnType<typeof draftOf>;
const ADDRESS = ["line1", "line2", "city", "state", "postalCode", "country"] as const;

/** Only what changed, as the server takes it. An address goes whole. */
export function customerPatch(now: CustomerDraft, was: CustomerDraft): Patch {
  const changed = (name: keyof CustomerDraft) => now[name].trim() !== was[name].trim();
  const text = (name: "phone" | "mcNumber" | "dotNumber" | "notes") =>
    changed(name) ? { [name]: now[name].trim() || null } : {};
  const count = (name: "paymentTermsDays" | "creditLimit") =>
    changed(name) ? { [name]: now[name].trim() ? Number(now[name]) : null } : {};
  const line = (name: (typeof ADDRESS)[number]) => now[name].trim();
  return {
    ...(changed("name") ? { name: now.name.trim() } : {}),
    ...text("phone"),
    ...text("mcNumber"),
    ...text("dotNumber"),
    ...text("notes"),
    ...count("paymentTermsDays"),
    ...count("creditLimit"),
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
      for (const key of ["customers", "find", "loads", "attention"])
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
          </div>
        </fieldset>
        <fieldset className="card">
          <legend>Billing address</legend>
          {box("line1", "Address", {
            required: !!(form.city || form.state || form.postalCode || form.line2),
          })}
          {box("line2", "Second line")}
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
          {box("invoiceEmails", "Email invoices to, separated by commas", { maxLength: 2000 })}
          <div className="pair">
            {box("paymentTermsDays", "Days to pay, empty for due on receipt", {
              type: "number",
              min: 0,
              max: 365,
            })}
            {box("creditLimit", "Credit limit, $, empty for none", { type: "number", min: 0, step: 0.01 })}
          </div>
          <fieldset>
            <legend>Papers needed before it can be invoiced</legend>
            {!customer && !required && <p className="muted">With none ticked, it needs your usual papers.</p>}
            <PaperTicks ticked={required ?? []} set={setRequired} />
          </fieldset>
        </fieldset>
        <fieldset className="card">
          <legend>Notes</legend>
          <label className="field">
            For the office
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
            {save.isPending ? "Saving…" : customer ? "Save changes" : "Add the customer"}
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
    <ReadingSheet query={fresh} what="Usual papers" close={close}>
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
      title="Usual papers"
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          { requiredDocuments: papers, podFromBol },
          {
            onSuccess: () => {
              say("The usual papers are saved.");
              close();
            },
          },
        )
      }
    >
      <p className="muted">
        What a new customer asks for with each invoice, when you name nothing else. Customers you already have
        keep their own.
      </p>
      <fieldset>
        <legend>Papers needed before a load can be invoiced</legend>
        <PaperTicks ticked={papers} set={setPapers} />
      </fieldset>
      <fieldset>
        <legend>Signed bills of lading</legend>
        <label>
          <input type="checkbox" checked={podFromBol} onChange={(e) => setPodFromBol(e.target.checked)} />
          Count one as the proof of delivery too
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
