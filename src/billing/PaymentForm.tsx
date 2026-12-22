import type { Body, Result } from "@olliefms/sdk";
import { type FormEvent, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { money } from "../loads/model.js";
import { plain } from "../problem.js";
import { refused } from "../save.js";
import { dayOf } from "../time.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import {
  cents,
  type Invoice,
  invoiceSays,
  METHODS,
  type Method,
  NO_SHARE,
  type Payment,
  putAgainst,
  REASONS,
  type Reason,
  type Share,
  spread,
} from "./model.js";
import { useBillingSave, useOwed } from "./queries.js";
import { byRemittance, remittanceLines } from "./remittance.js";

interface Sent {
  body: Partial<Body<"payments.create">>;
  invoices: Invoice[];
  shares: Record<string, Share>;
}

/** Money that came in and what it pays, or what more a payment with some left on account is to pay. */
export function PaymentForm({ payment }: { payment?: Payment }) {
  const { client } = useInstall().session;
  const go = useNavigate();
  const online = useOnline();
  const [params] = useSearchParams();
  const named = params.get("customer");
  const today = dayOf(Date.now());
  const [customer, setCustomer] = useState<Choice | undefined>(
    payment
      ? { id: payment.customerId, label: payment.customerName }
      : named
        ? { id: named, label: params.get("name") ?? "" }
        : undefined,
  );
  const [form, setForm] = useState({
    amount: "",
    method: "" as Method | "",
    receivedOn: today,
    reference: "",
    notes: "",
  });
  // Until somebody says otherwise, the money is for the invoice this was opened for, then the oldest.
  const [said, setSaid] = useState<Record<string, Share>>();
  // What was sent, until its answer is known: the lists here move on as it takes effect, and
  // anything but the very same request again could record the money twice.
  const [sent, setSent] = useState<Sent>();
  // Lines of a remittance that need somebody to look at them.
  const [told, setTold] = useState<string[]>([]);
  const owed = useOwed(customer?.id ?? "");
  const first = params.get("invoice");
  // The one it was opened for comes first, then the oldest.
  const invoices =
    sent?.invoices ??
    [...(owed.data?.invoices ?? [])].sort((a, b) => Number(b.id === first) - Number(a.id === first));
  const method =
    form.method || (invoices.find(({ id }) => id === first)?.factorId ? "paid_to_factor" : "check");
  const [credit] = useState(payment?.unapplied);
  const amount = credit ?? Number(form.amount);
  const shares = sent?.shares ?? said ?? spread(amount, invoices);
  const { applications, adjustments, left } = putAgainst(amount, shares, invoices);
  const title = payment ? "Use money on account" : "Record a payment";
  useTitle(title);
  const save = useBillingSave(
    (body: Sent["body"], idempotencyKey): Promise<Payment> =>
      payment
        ? client.payments.apply(payment.id, body as Body<"payments.apply">, { idempotencyKey })
        : client.payments.create(body as Body<"payments.create">, { idempotencyKey }),
  );
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!sent && (left < 0 || !customer)) return;
    const against = {
      ...(applications.length ? { applications } : {}),
      ...(adjustments.length ? { adjustments } : {}),
    };
    const body: Sent["body"] = sent?.body ?? {
      ...(payment || !customer
        ? {}
        : {
            customerId: customer.id,
            method,
            receivedOn: form.receivedOn,
            amount: cents(form.amount) / 100,
            ...(form.reference.trim() ? { reference: form.reference.trim() } : {}),
            ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
          }),
      ...against,
    };
    setSent({ body, invoices, shares });
    save.mutate(body, {
      onSuccess: (saved) => {
        say(
          `${money(amount - left)} is put against ${applications.length} invoice${applications.length === 1 ? "" : "s"}${left > 0 ? `, and ${money(left)} is on account` : ""}.`,
        );
        go(`/billing/payments/${saved.id}`);
      },
      onError: (e) => {
        if (refused(e)) setSent(undefined);
      },
    });
  };
  const set = (name: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [name]: e.target.value });
  const share = (id: string, change: Partial<Share>) =>
    setSaid({ ...shares, [id]: { ...NO_SHARE, ...shares[id], ...change } });
  return (
    <>
      <h1>{title}</h1>
      <form className="form" onSubmit={send}>
        <fieldset className="card" disabled={!!sent}>
          <legend>{payment ? "The money" : "What came in"}</legend>
          {payment ? (
            <p>
              {money(amount)} from {payment.customerName}, {METHODS[payment.method].toLowerCase()}
              {payment.reference && ` ${payment.reference}`}.
            </p>
          ) : (
            <>
              <Pick
                label="From"
                of="customers"
                value={customer}
                onChange={(choice) => {
                  setCustomer(choice);
                  setSaid(undefined);
                  setTold([]);
                }}
                find={async (q, signal) =>
                  (await client.customers.list({ limit: 20, ...(q ? { q } : {}) }, { signal })).items.map(
                    (c) => ({ id: c.id, label: c.name }),
                  )
                }
              />
              <div className="pair">
                <label className="field">
                  Amount, $
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={form.amount}
                    onChange={set("amount")}
                  />
                </label>
                <label className="field">
                  Received on
                  <input type="date" required value={form.receivedOn} onChange={set("receivedOn")} />
                </label>
                <label className="field">
                  How
                  <select value={method} onChange={set("method")}>
                    {Object.entries(METHODS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Check number or reference
                  <input maxLength={100} value={form.reference} onChange={set("reference")} />
                </label>
              </div>
              <label className="field">
                Notes
                <textarea rows={2} maxLength={2000} value={form.notes} onChange={set("notes")} />
              </label>
              <div className="actions">
                <Opens
                  sheet={(close) => (
                    <Remittance
                      customer={customer}
                      close={close}
                      found={(result) => {
                        if (result.customer) setCustomer(result.customer);
                        if (!form.amount) setForm({ ...form, amount: result.total.toFixed(2) });
                        setSaid(result.shares);
                        setTold(result.left);
                      }}
                    />
                  )}
                >
                  Paste a remittance
                </Opens>
              </div>
            </>
          )}
        </fieldset>
        {customer && (
          <fieldset className="card" disabled={!!sent}>
            <legend>What it pays</legend>
            <Reading query={owed} what="Invoices">
              {told.length > 0 && (
                <div className="old" role="status">
                  <p>Look at these lines of the remittance yourself:</p>
                  <ul>
                    {told.map((line, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: the lines never move
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </div>
              )}
              {!invoices.length && (
                <p className="muted">{customer.label} owes nothing now. The money goes on account.</p>
              )}
              {said && amount > 0 && (
                <button type="button" className="button quiet" onClick={() => setSaid(undefined)}>
                  Pay the oldest first
                </button>
              )}
              {invoices.map((invoice) => (
                <Line
                  key={invoice.id}
                  invoice={invoice}
                  today={today}
                  share={shares[invoice.id] ?? NO_SHARE}
                  set={(change) => share(invoice.id, change)}
                />
              ))}
              {owed.data?.more && <p className="old">There are more invoices than are shown here.</p>}
            </Reading>
            <p className={left < 0 ? "late" : "muted"} role="status">
              {left < 0
                ? `That is ${money(-left)} more than came in.`
                : amount > 0 && left > 0
                  ? `${money(left)} is left, and stays on account.`
                  : amount > 0
                    ? "All of it is used."
                    : ""}
            </p>
          </fieldset>
        )}
        {save.error && (
          <p className="problem" role="alert">
            {sent
              ? "No answer came, so it may be saved already. Save it again to be sure: it is counted only once."
              : save.error.message}
          </p>
        )}
        <div className="actions">
          <button
            type="submit"
            className="button"
            disabled={
              save.isPending ||
              !online ||
              (!sent && (left < 0 || !!(customer && !owed.data) || (!!payment && !applications.length)))
            }
          >
            {save.isPending ? "Saving…" : payment ? "Use it" : "Save the payment"}
          </button>
          <button
            type="button"
            className="button quiet"
            onClick={() =>
              go(
                payment
                  ? `/billing/payments/${payment.id}`
                  : first
                    ? `/billing/invoices/${first}`
                    : "/billing",
              )
            }
          >
            Cancel
          </button>
        </div>
      </form>
    </>
  );
}

/** Finds the invoices that a customer's list of what it paid is about. */
function Remittance(props: {
  customer: Choice | undefined;
  found: (result: {
    customer: Choice | undefined;
    shares: Record<string, Share>;
    total: number;
    left: string[];
  }) => void;
  close: () => void;
}) {
  const { customer, found, close } = props;
  const { client } = useInstall().session;
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const find = async () => {
    setProblem("");
    const { lines, total, left } = remittanceLines(text);
    if (!lines.length) return setProblem("No line names an invoice.");
    if (lines.length > MOST_LINES) return setProblem(`At most ${MOST_LINES} lines can be read at once.`);
    setBusy(true);
    try {
      const references = [...new Set(lines.flatMap((line) => line.references))];
      const items: Result<"payments.match">["items"] = [];
      for (let from = 0; from < references.length; from += MOST_LINES)
        items.push(
          ...(
            await client.payments.match({
              lines: references.slice(from, from + MOST_LINES).map((reference) => ({ reference })),
              ...(customer ? { customerId: customer.id } : {}),
            })
          ).items,
        );
      const result = byRemittance(lines, items, total);
      if (!Object.keys(result.shares).length)
        return setProblem(
          customer
            ? `None of these lines names an invoice that ${customer.label} still owes.`
            : "None of these lines names an invoice that is still owed.",
        );
      const [only] = result.customers;
      if (!customer && result.customers.size > 1)
        return setProblem(
          `These lines name invoices of ${[...result.customers.values()].join(" and ")}. Choose who paid first.`,
        );
      found({
        customer: customer ?? (only && { id: only[0], label: only[1] }),
        shares: result.shares,
        total: result.total,
        left: [...result.left, ...left],
      });
      close();
    } catch (e) {
      setProblem(plain(e, "The invoices can't be found."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      title="Paste a remittance"
      submit="Find the invoices"
      busy={busy}
      problem={problem}
      close={close}
      onSubmit={find}
    >
      <p className="muted">
        Copy the list from the customer's email or spreadsheet, one invoice to a line. Its invoice number,
        load number or your customer's own reference comes first, and what was paid last. Nothing is saved
        yet.
      </p>
      <label className="field">
        What they sent
        <textarea
          rows={8}
          required
          maxLength={400_000}
          placeholder={"INV-2026-14  1,250.00\nINV-2026-17  980.50"}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
    </Sheet>
  );
}
const MOST_LINES = 2000;

function Line(props: {
  invoice: Invoice;
  today: string;
  share: Share;
  set: (change: Partial<Share>) => void;
}) {
  const { invoice, today, share, set } = props;
  const rest = cents(invoice.balance) - cents(share.amount);
  const part = cents(share.amount) > 0 && rest > 0;
  return (
    <fieldset className="pays">
      <legend>
        {invoice.invoiceNumber}, {invoice.loads.map((load) => load.loadNumber).join(", ")}
      </legend>
      <p className="muted">
        {invoice.balance !== undefined && `Owes ${money(invoice.balance)}. `}
        {invoiceSays(invoice, today).title}.
      </p>
      <div className="pair">
        <label className="field">
          Pays, $
          <input
            type="number"
            step="0.01"
            min={0}
            max={invoice.balance}
            value={share.amount}
            onChange={(e) => set({ amount: e.target.value })}
          />
        </label>
        {part && (
          <label className="field">
            The other {money(rest / 100)}
            <select value={share.reason} onChange={(e) => set({ reason: e.target.value as Reason | "" })}>
              <option value="">Is still owed</option>
              {Object.entries(REASONS).map(([value, label]) => (
                <option key={value} value={value}>
                  Won't be paid: {label.toLowerCase()}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {part && share.reason && (
        <label className="field">
          Note
          <input
            maxLength={500}
            required={share.reason === "other"}
            value={share.note}
            onChange={(e) => set({ note: e.target.value })}
          />
        </label>
      )}
    </fieldset>
  );
}
