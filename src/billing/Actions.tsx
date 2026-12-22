import { type Body, OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useInstall, useOnline } from "../app.js";
import type { Item } from "../attention/attention.js";
import { type Load, loadRoute, money, RATES } from "../loads/model.js";
import { useLoad } from "../loads/queries.js";
import { plain } from "../problem.js";
import { dayOf } from "../time.js";
import { useCan } from "../trips/queries.js";
import { download as save } from "../ui/download.js";
import { Glyph } from "../ui/Glyph.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { useSheets } from "../ui/Sheets.js";
import { cents, type Invoice, isOwed, LOWERINGS, type Lowering, REASONS, type Reason } from "./model.js";
import { useBillingSave, useInvoice } from "./queries.js";

const addresses = (typed: string) => typed.split(/[\s,;]+/).filter(Boolean);

function useCustomer(id: string | undefined) {
  const { client } = useInstall().session;
  const allowed = useCan()("customers.get");
  return useQuery({
    queryKey: ["customers", "one", id],
    enabled: allowed && !!id,
    queryFn: () => client.customers.get(id ?? ""),
  }).data;
}

/** The charges of a load that no invoice bills yet. */
export const unbilled = (load: Load) => (load.rateItems ?? []).filter((line) => !line.billedOn);

/** Bills a load, several of one customer together, or the charges a load gained since it was billed. */
function MakeInvoice({ load, more = [], close }: { load: Load; more?: Load[]; close: () => void }) {
  const { client } = useInstall().session;
  const go = useNavigate();
  const customer = useCustomer(load.customer?.id);
  const mayRead = useCan()("customers.get");
  const loads = [load, ...more];
  const lines = loads.flatMap((one) => unbilled(one).map((line) => ({ ...line, load: one.loadNumber })));
  const total = lines.reduce((sum, line) => sum + cents(line.amount), 0) / 100;
  // As it was when opened: a load that others invoice meanwhile isn't to be billed for more by this.
  const [{ adds, before }] = useState({
    adds: load.status === "invoiced" && !more.length ? load.invoice : undefined,
    before: total,
  });
  const [form, setForm] = useState({ invoicedOn: "", dueOn: "", notes: "", waive: "", send: false });
  const set = (change: Partial<typeof form>) => setForm((was) => ({ ...was, ...change }));
  const save = useBillingSave((body: Body<"invoices.create">, idempotencyKey) =>
    client.invoices.create(body, { idempotencyKey }),
  );
  const missing =
    save.error instanceof OllieApiError && save.error.code === "documents-missing" ? save.error : undefined;
  // Kept, because trying again clears the refusal that asked for a reason.
  const [asks, setAsks] = useState(false);
  const delivery = customer?.invoiceDelivery;
  return (
    <Sheet
      title={
        adds
          ? `Bill what was added to ${load.loadNumber}`
          : more.length
            ? `One invoice for ${loads.length} loads`
            : `Invoice ${load.loadNumber}`
      }
      submit={form.send ? "Make it and send it" : "Make the invoice"}
      busy={save.isPending}
      problem={missing ? undefined : save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            ...(adds
              ? { supplementsId: adds.id }
              : more.length
                ? { loadIds: loads.map(({ id }) => id) }
                : { loadId: load.id }),
            ...(form.invoicedOn ? { invoicedOn: form.invoicedOn } : {}),
            ...(form.dueOn ? { dueOn: form.dueOn } : {}),
            ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
            ...(form.waive.trim() ? { waiveDocuments: { reason: form.waive.trim() } } : {}),
            ...(form.send ? { send: true } : {}),
          },
          {
            onSuccess: (invoice) => {
              say(`${invoice.invoiceNumber} is made${form.send ? ", and is on its way" : ""}.`);
              close();
              go(`/billing/invoices/${invoice.id}`);
            },
            onError: (e) => {
              if (e instanceof OllieApiError && e.code === "documents-missing") setAsks(true);
            },
          },
        )
      }
    >
      <p className="muted">
        {more.length ? "Billed together" : loadRoute(load)}, for {load.customer?.name ?? "the customer"}.
      </p>
      {lines.length > 0 && (
        <dl className="facts">
          {lines.map((line) => (
            <div key={line.id}>
              <dt>
                {more.length > 0 && `${line.load}, `}
                {RATES[line.type]}
                {line.description && `, ${line.description}`}
              </dt>
              <dd>{money(line.amount)}</dd>
            </div>
          ))}
          <div className="total">
            <dt>Total</dt>
            <dd>{money(total)}</dd>
          </div>
        </dl>
      )}
      {total !== before && (
        <p className="old" role="status">
          Somebody changed the charges while this was open. They came to {money(before)}.
        </p>
      )}
      <div className="pair">
        <label className="field">
          Invoice date, empty for today
          <input type="date" value={form.invoicedOn} onChange={(e) => set({ invoicedOn: e.target.value })} />
        </label>
        <label className="field">
          Due, empty for the customer's terms
          <input
            type="date"
            min={form.invoicedOn || undefined}
            value={form.dueOn}
            onChange={(e) => set({ dueOn: e.target.value })}
          />
        </label>
      </div>
      <label className="field">
        Notes printed on it
        <textarea
          rows={2}
          maxLength={2000}
          value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </label>
      {delivery?.effectiveMethod === "email" &&
        (delivery.autoSend ? (
          <p className="muted">
            It is emailed to {customer?.invoiceEmails.join(", ")} as soon as it is made, unless a factor is to
            be paid.
          </p>
        ) : (
          <label>
            <input type="checkbox" checked={form.send} onChange={(e) => set({ send: e.target.checked })} />
            Email it now{customer?.invoiceEmails.length ? ` to ${customer.invoiceEmails.join(", ")}` : ""}
          </label>
        ))}
      {!mayRead && (
        <p className="muted">Customers set to be emailed on their own are sent it as soon as it is made.</p>
      )}
      {asks && (
        <>
          <p className="problem" role="alert">
            {missing?.message ?? "The customer's papers aren't all on file."}
          </p>
          <label className="field">
            To invoice without them, say why
            <input
              maxLength={500}
              required
              value={form.waive}
              onChange={(e) => set({ waive: e.target.value })}
            />
          </label>
        </>
      )}
    </Sheet>
  );
}

/** Opens the sheet that bills a load, where this person may and there is something to bill. */
export function BillLoad({ load, id, quiet = false }: { load?: Load; id: string; quiet?: boolean }) {
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  if (!may("invoices.create")) return null;
  return (
    <button
      type="button"
      className={`button${quiet ? " quiet" : ""}`}
      disabled={!online}
      onClick={() => show((close) => <ReadLoad id={id} close={close} />)}
    >
      <Glyph>{load?.status === "invoiced" ? "Bill what was added" : "Make invoice"}</Glyph>
    </button>
  );
}
/** The same for several loads, each read again: others can have changed them since they were listed. */
export function BillLoads({ ids, close }: { ids: string[]; close: () => void }) {
  const { client } = useInstall().session;
  const query = useQuery({
    queryKey: ["loads", "bill", ids],
    refetchOnMount: "always",
    // In turn, a few at a time, so that a long list doesn't use up the server's patience.
    queryFn: async () => {
      const loads: Load[] = [];
      for (let i = 0; i < ids.length; i += 8)
        loads.push(...(await Promise.all(ids.slice(i, i + 8).map((id) => client.loads.get(id)))));
      return loads;
    },
  });
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  const [load, ...more] = fresh.data ?? [];
  return (
    <ReadingSheet query={fresh} what="Loads" close={close}>
      {load && <MakeInvoice load={load} more={more} close={close} />}
    </ReadingSheet>
  );
}
function ReadLoad({ id, close }: { id: string; close: () => void }) {
  const query = useLoad(id, true);
  return (
    <ReadingSheet query={query} what="Load" close={close}>
      {query.data && <MakeInvoice load={query.data} close={close} />}
    </ReadingSheet>
  );
}

const WAYS = { email: "Email", portal: "Uploaded to the customer's site", mail: "Post" } as const;
type Way = keyof typeof WAYS;

function Send({ invoice, close }: { invoice: Invoice; close: () => void }) {
  const { client } = useInstall().session;
  const customer = useCustomer(invoice.customerId);
  const usual = customer?.invoiceDelivery.effectiveMethod;
  const [chosen, setChosen] = useState<Way>();
  const mayRead = useCan()("customers.get");
  // Nobody is emailed by default who shouldn't be: a customer who is sent nothing, or a factor's.
  const method: Way | "" =
    chosen ??
    (invoice.factorId
      ? ""
      : usual && usual in WAYS
        ? (usual as Way)
        : mayRead || !invoice.billTo.emails.length
          ? ""
          : "email");
  const emails = invoice.billTo.emails.join(", ");
  const [to, setTo] = useState(emails);
  const [form, setForm] = useState({ reference: "", sentOn: "", note: "" });
  const save = useBillingSave((body: Body<"invoices.send">, idempotencyKey) =>
    client.invoices.send(invoice.id, body, { idempotencyKey }),
  );
  const note = form.note.trim() ? { note: form.note.trim() } : {};
  return (
    <Sheet
      title={`${method === "portal" || method === "mail" ? "Record how you sent" : "Send"} ${invoice.invoiceNumber}`}
      submit={method === "portal" || method === "mail" ? "Record it" : "Send it"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        method &&
        save.mutate(
          method === "email"
            ? { method, ...(to.trim() === emails ? {} : { to: addresses(to) }), ...note }
            : {
                method,
                ...(form.reference.trim() ? { reference: form.reference.trim() } : {}),
                ...(form.sentOn ? { sentOn: form.sentOn } : {}),
                ...note,
              },
          {
            onSuccess: () => {
              say(
                method === "email"
                  ? `${invoice.invoiceNumber} is on its way.`
                  : `${invoice.invoiceNumber} is recorded as sent.`,
              );
              close();
            },
          },
        )
      }
    >
      {invoice.factorId ? (
        <p className="old">This one is to be paid to a factor, which is sent it with its schedule.</p>
      ) : (
        usual === "none" && <p className="old">This customer is set to be sent no invoices.</p>
      )}
      <label className="field">
        How
        <select required value={method} onChange={(e) => setChosen(e.target.value as Way)}>
          {!method && <option value="">Choose one</option>}
          {Object.entries(WAYS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {method === "email" ? (
        <label className="field">
          To, separated by commas
          <input required maxLength={2000} value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
      ) : (
        <>
          {method === "portal" && customer?.invoiceDelivery.portalNotes && (
            <p className="notes">{customer.invoiceDelivery.portalNotes}</p>
          )}
          <div className="pair">
            <label className="field">
              Confirmation or tracking number
              <input
                maxLength={200}
                value={form.reference}
                onChange={(e) => setForm({ ...form, reference: e.target.value })}
              />
            </label>
            <label className="field">
              Sent on, empty for today
              <input
                type="date"
                value={form.sentOn}
                onChange={(e) => setForm({ ...form, sentOn: e.target.value })}
              />
            </label>
          </div>
        </>
      )}
      <label className="field">
        {method === "email" ? "A line to add to the message" : "Note"}
        <textarea
          rows={2}
          maxLength={1000}
          value={form.note}
          onChange={(e) => setForm({ ...form, note: e.target.value })}
        />
      </label>
    </Sheet>
  );
}

function LogCall({ id, number, close }: { id: string; number: string; close: () => void }) {
  const { client } = useInstall().session;
  const [form, setForm] = useState({ note: "", contact: "", promisedOn: "", followUpOn: "" });
  const save = useBillingSave((body: Body<"invoices.addCollectionNote">, idempotencyKey) =>
    client.invoices.addCollectionNote(id, body, { idempotencyKey }),
  );
  const box = (name: keyof typeof form) => ({
    value: form[name],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }),
  });
  const today = dayOf(Date.now());
  return (
    <Sheet
      title={`Log a call or email about ${number}`}
      submit="Save it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            note: form.note.trim(),
            contact: form.contact.trim() || null,
            promisedOn: form.promisedOn || null,
            followUpOn: form.followUpOn || null,
          },
          { onSuccess: close },
        )
      }
    >
      <label className="field">
        What was said
        <textarea rows={3} required maxLength={2000} {...box("note")} />
      </label>
      <label className="field">
        Who you spoke to
        <input maxLength={200} {...box("contact")} />
      </label>
      <div className="pair">
        <label className="field">
          They promised to pay on
          <input type="date" min={today} {...box("promisedOn")} />
        </label>
        <label className="field">
          Ask again on
          <input type="date" min={today} {...box("followUpOn")} />
        </label>
      </div>
      <p className="muted">It leaves your list until then. With neither day, it stays.</p>
    </Sheet>
  );
}

function Lower({ invoice, close }: { invoice: Invoice; close: () => void }) {
  const { client } = useInstall().session;
  const [form, setForm] = useState({
    kind: (invoice.status === "partial" ? "short_pay" : "write_off") as Lowering,
    reason: "" as Reason | "",
    note: "",
    amount: invoice.balance?.toFixed(2) ?? "",
  });
  const save = useBillingSave((body: Body<"invoices.adjust">, idempotencyKey) =>
    client.invoices.adjust(invoice.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Lower what ${invoice.invoiceNumber} owes`}
      submit="Take it off"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            kind: form.kind,
            reason: form.reason as Reason,
            amount: Number(form.amount),
            ...(form.note.trim() ? { note: form.note.trim() } : {}),
          },
          { onSuccess: close },
        )
      }
    >
      <div className="pair">
        <label className="field">
          As
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Lowering })}>
            {Object.entries(LOWERINGS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Amount, $
          <input
            type="number"
            step="0.01"
            min="0.01"
            max={invoice.balance}
            required
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
          />
        </label>
      </div>
      <label className="field">
        Why
        <select
          required
          value={form.reason}
          onChange={(e) => setForm({ ...form, reason: e.target.value as Reason })}
        >
          <option value="">Choose one</option>
          {Object.entries(REASONS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Note
        <input
          maxLength={500}
          required={form.reason === "other"}
          value={form.note}
          onChange={(e) => setForm({ ...form, note: e.target.value })}
        />
      </label>
    </Sheet>
  );
}

function Correct({ invoice, close }: { invoice: Invoice; close: () => void }) {
  const { client } = useInstall().session;
  const [was] = useState({
    invoiceNumber: invoice.invoiceNumber,
    invoicedOn: invoice.invoicedOn,
    dueOn: invoice.dueOn,
    notes: invoice.notes ?? "",
  });
  const [form, setForm] = useState(was);
  const save = useBillingSave((body: Body<"invoices.update">, idempotencyKey) =>
    client.invoices.update(invoice.id, body, { idempotencyKey }),
  );
  const box = (name: keyof typeof form) => ({
    value: form[name],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }),
  });
  const changed = Object.fromEntries(
    Object.entries(form)
      .filter(([name, value]) => value.trim() !== was[name as keyof typeof was].trim())
      .map(([name, value]) => [name, name === "notes" ? value.trim() || null : value.trim()]),
  );
  return (
    <Sheet
      title={`Correct ${invoice.invoiceNumber}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => (Object.keys(changed).length ? save.mutate(changed, { onSuccess: close }) : close())}
    >
      <p className="muted">To change the charges or who it is billed to, void it and make another.</p>
      <label className="field">
        Number
        <input required maxLength={64} {...box("invoiceNumber")} />
      </label>
      <div className="pair">
        <label className="field">
          Invoice date
          <input type="date" required {...box("invoicedOn")} />
        </label>
        <label className="field">
          Due
          <input type="date" required min={form.invoicedOn} {...box("dueOn")} />
        </label>
      </div>
      <label className="field">
        Notes printed on it
        <textarea rows={3} maxLength={2000} {...box("notes")} />
      </label>
    </Sheet>
  );
}

/** Asks why, for what is kept on record but no longer counts. */
export function Void(props: {
  /** What is voided, or the title of something like it. */
  what?: string;
  more: string;
  title?: string;
  submit?: string;
  change: (reason: string, idempotencyKey: string) => Promise<unknown>;
  close: () => void;
}) {
  const [reason, setReason] = useState("");
  const save = useBillingSave(props.change);
  return (
    <Sheet
      title={props.title ?? `Void ${props.what}`}
      submit={props.submit ?? "Void it"}
      dismiss="Keep it"
      busy={save.isPending}
      problem={save.error?.message}
      close={props.close}
      onSubmit={() => save.mutate(reason.trim(), { onSuccess: props.close })}
    >
      <p className="muted">{props.more}</p>
      <label className="field">
        Why?
        <input required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
    </Sheet>
  );
}

const payLink = (invoice: { id: string }, customer: { id: string; name: string }) =>
  `/billing/payments/new?${new URLSearchParams({ customer: customer.id, name: customer.name, invoice: invoice.id })}`;

/** Everything this person can do to an invoice. */
export function InvoiceActions({ invoice }: { invoice: Invoice }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  const [problem, setProblem] = useState("");
  const owed = isOwed(invoice);
  const download = async () => {
    setProblem("");
    try {
      await save(client.invoices.pdf(invoice.id), `${invoice.invoiceNumber}.pdf`);
    } catch (e) {
      setProblem(plain(e, "It can't be downloaded."));
    }
  };
  const button = (words: string, sheet: Parameters<typeof show>[0], quiet = true) => (
    <button
      type="button"
      className={`button${quiet ? " quiet" : ""}`}
      disabled={!online}
      onClick={() => show(sheet)}
    >
      <Glyph>{words}</Glyph>
    </button>
  );
  return (
    <>
      <div className="actions">
        {owed &&
          may("invoices.send") &&
          button(
            invoice.lastSentAt ? "Send again" : "Send",
            (close) => <Send invoice={invoice} close={close} />,
            !!invoice.lastSentAt,
          )}
        {owed && may("payments.create") && (
          <Link
            className={`button${invoice.lastSentAt ? "" : " quiet"}`}
            to={payLink(invoice, { id: invoice.customerId, name: invoice.billTo.name })}
          >
            <Glyph>Record payment</Glyph>
          </Link>
        )}
        {invoice.pdf && (
          <button type="button" className="button quiet" disabled={!online} onClick={download}>
            <Glyph>Download PDF</Glyph>
          </button>
        )}
        {owed &&
          may("invoices.addCollectionNote") &&
          button("Log a call", (close) => (
            <LogCall id={invoice.id} number={invoice.invoiceNumber} close={close} />
          ))}
        {owed &&
          invoice.balance !== undefined &&
          may("invoices.adjust") &&
          button("Lower the balance", (close) => <Lower invoice={invoice} close={close} />)}
        {invoice.status !== "void" &&
          may("invoices.update") &&
          button("Correct", (close) => <Correct invoice={invoice} close={close} />)}
        {invoice.status === "issued" &&
          may("invoices.void") &&
          button("Void", (close) => (
            <Void
              what={invoice.invoiceNumber}
              more="It stays on record under its number, and its loads can be corrected and invoiced again."
              change={(reason, idempotencyKey) =>
                client.invoices.void(invoice.id, { reason }, { idempotencyKey })
              }
              close={close}
            />
          ))}
      </div>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

/** Sheets opened from a list, which holds less than the whole invoice. */
function ReadInvoice(props: { id: string; close: () => void; of: typeof Send | typeof Lower }) {
  const query = useInvoice(props.id);
  return (
    <ReadingSheet query={query} what="Invoice" close={props.close}>
      {query.data && <props.of invoice={query.data} close={props.close} />}
    </ReadingSheet>
  );
}

/** What an item asks for, right on the list. */
export function ItemActions({ item }: { item: Item }) {
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  const { id, label } = item.subject;
  if (item.kind === "load_ready_to_invoice")
    return (
      <div className="actions">
        <BillLoad id={id} quiet />
      </div>
    );
  const customer = item.related.find(({ type }) => type === "customer");
  const short = item.kind === "invoice_short_paid";
  return (
    <div className="actions">
      {may("payments.create") && customer && (
        <Link className="button quiet" to={payLink({ id }, { id: customer.id, name: customer.label })}>
          <Glyph>Record payment</Glyph>
        </Link>
      )}
      {may("invoices.addCollectionNote") && (
        <button
          type="button"
          className="button quiet"
          disabled={!online}
          onClick={() => show((close) => <LogCall id={id} number={label} close={close} />)}
        >
          <Glyph>Log a call</Glyph>
        </button>
      )}
      {(short ? may("invoices.adjust") : may("invoices.send")) && (
        <button
          type="button"
          className="button quiet"
          disabled={!online}
          onClick={() => show((close) => <ReadInvoice id={id} close={close} of={short ? Lower : Send} />)}
        >
          <Glyph>{short ? "Write off the rest" : "Send it"}</Glyph>
        </button>
      )}
    </div>
  );
}
