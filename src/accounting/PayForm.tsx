import type { Body } from "@olliefms/sdk";
import { type FormEvent, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { refused } from "../save.js";
import { useBoxes } from "../ui/boxes.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { findVendors } from "./BillForm.js";
import { type AccountType, add, type Bill, billSays, PAID_BY, shares } from "./model.js";
import { AccountBox } from "./parts.js";
import { useBill, useBooksSave, useOpenBills } from "./queries.js";

/** Records what was paid to a vendor. It is opened for a vendor, or for one of its bills. */
export function PayBills() {
  const [params] = useSearchParams();
  const id = params.get("bill") ?? "";
  const query = useBill(id, false, !!id);
  if (!id)
    return (
      <PayForm
        vendor={
          params.get("vendor")
            ? { id: params.get("vendor") ?? "", label: params.get("name") ?? "" }
            : undefined
        }
        first=""
      />
    );
  return (
    <Reading query={query} what="Bill">
      {query.data && (
        <PayForm key={id} vendor={{ id: query.data.vendorId, label: query.data.vendorName }} first={id} />
      )}
    </Reading>
  );
}

/** What money can be paid from: the bank and cash, or a card. */
const PAYS: AccountType[] = ["asset", "liability"];

interface Sent {
  body: Body<"accounting.createBillPayment">;
  bills: Bill[];
}
function PayForm(props: { vendor: Choice | undefined; first: string }) {
  const { first } = props;
  const { client } = useInstall().session;
  const go = useNavigate();
  const online = useOnline();
  const { today } = useFleetClock();
  const [vendor, setVendor] = useState(props.vendor);
  const boxes = useBoxes({ paidOn: today, method: "check", account: "", reference: "", notes: "" });
  const { typed, now, set } = boxes;
  const [said, setSaid] = useState<Record<string, string>>({});
  // What was sent, until its answer is known: the bills here move on as it takes effect, and
  // anything but the very same request again could record the money twice.
  const [sent, setSent] = useState<Sent>();
  const open = useOpenBills(vendor?.id ?? "", true, !!vendor);
  const bills =
    sent?.bills ??
    [...(open.data?.items ?? [])].sort((a, b) => Number(b.id === first) - Number(a.id === first));
  const amounts = Object.fromEntries(
    bills.map(({ id, balance }) => [id, said[id] ?? (id === first ? balance.toFixed(2) : "")]),
  );
  const applications = shares(bills, amounts);
  const total = sent
    ? add(sent.body.applications.map(({ amount = 0 }) => amount))
    : add(applications.map(({ amount }) => amount));
  const credit = typed("method") === "vendor_credit";
  useTitle("Record a payment to a vendor");
  const save = useBooksSave((body: Sent["body"], idempotencyKey) =>
    client.accounting.createBillPayment(body, { idempotencyKey }),
  );
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!vendor) return;
    const body: Sent["body"] = sent?.body ?? {
      vendorId: vendor.id,
      paidOn: typed("paidOn"),
      method: typed("method") as Sent["body"]["method"],
      ...(typed("account") ? { accountId: typed("account") } : {}),
      ...(typed("reference") ? { reference: typed("reference") } : {}),
      ...(typed("notes") ? { notes: typed("notes") } : {}),
      applications,
    };
    setSent({ body, bills });
    save.mutate(body, {
      onSuccess: (payment) => {
        say(`${money(payment.amount)} to ${payment.vendorName} is recorded.`);
        go(`/accounting/bills/payments/${payment.id}`);
      },
      onError: (e) => {
        if (refused(e)) setSent(undefined);
      },
    });
  };
  // Money that was never there on the day a bill came can't have paid it.
  const latest = applications
    .map(({ billId }) => bills.find(({ id }) => id === billId)?.billedOn ?? "")
    .sort()
    .at(-1);
  return (
    <>
      <h1>Record a payment to a vendor</h1>
      <p className="muted">This keeps your books right. It doesn't send any money.</p>
      <form className="form" onSubmit={send}>
        <fieldset className="card" disabled={!!sent}>
          <legend>What was paid</legend>
          <Pick
            label="Vendor"
            of="vendors"
            value={vendor}
            onChange={(choice) => {
              setVendor(choice);
              setSaid({});
            }}
            find={findVendors(client)}
          />
          <div className="pair">
            {boxes.day("paidOn", credit ? "Credit date" : "Paid on", {
              required: true,
              ...(latest ? { min: latest } : {}),
            })}
            {boxes.choice("method", "How", PAID_BY)}
          </div>
          <AccountBox
            label={credit ? "What the credit takes money off" : "Paid from"}
            {...(credit ? {} : { none: "The usual bank account", types: PAYS })}
            value={now.account ?? ""}
            onChange={(id) => set("account", id)}
          />
          {boxes.line("reference", "Check number or reference", { most: 100 })}
          {boxes.line("notes", "Notes", { most: 2000 })}
        </fieldset>
        {vendor && (
          <fieldset className="card" disabled={!!sent}>
            <legend>Which bills it pays</legend>
            <Reading query={sent ? { ...open, data: sent } : open} what="Bills">
              {!bills.length && <p className="muted">Nothing is owed to {vendor.label}.</p>}
              {bills.length > 1 && (
                <button
                  type="button"
                  className="button quiet"
                  onClick={() =>
                    setSaid(Object.fromEntries(bills.map(({ id, balance }) => [id, balance.toFixed(2)])))
                  }
                >
                  Pay all of them
                </button>
              )}
              {bills.map((bill) => (
                <label key={bill.id} className="field">
                  Bill {bill.billNumber}, $
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min={0}
                    max={bill.balance}
                    aria-describedby={`about-${bill.id}`}
                    value={amounts[bill.id]}
                    onChange={(e) => setSaid({ ...said, [bill.id]: e.target.value })}
                  />
                  <span id={`about-${bill.id}`} className="muted">
                    {money(bill.balance)} owed. {billSays(bill, today).title}.
                  </span>
                </label>
              ))}
              {open.data?.more && <p className="old">There are more bills than are shown here.</p>}
            </Reading>
            <p role="status">
              <strong>{total > 0 ? `${money(total)} in all` : ""}</strong>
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
            disabled={save.isPending || !online || (!sent && !applications.length)}
          >
            {save.isPending ? "Saving…" : "Record the payment"}
          </button>
          <button
            type="button"
            className="button quiet"
            onClick={() => go(first ? `/accounting/bills/${first}` : "/accounting/bills")}
          >
            Cancel
          </button>
        </div>
      </form>
    </>
  );
}
