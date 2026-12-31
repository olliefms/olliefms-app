import type { Body, Result } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { useInstall } from "../app.js";
import { CATEGORIES, type Expense, nameSays, payNow } from "../expenses/model.js";
import { useFleetClock } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { dayFull } from "../time.js";
import { useCan, useEvery, useOn } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Refusal, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { type Line, PAID_BY, type Statement } from "./model.js";
import { mismatch, webLink } from "./outside.js";
import { none, usePayees, usePaySave } from "./queries.js";

// Expenses a driver was paid back for some other way than on a statement.

type Payment = Result<"driverReimbursements.get">;
type Person = { id: string; name: string };
const FEW = 5;
/** As many as one payment can cover. */
const MOST = 200;

/** A driver's payments outside statements, newest first; null where the server doesn't keep them. */
function usePaidOutside(driverId: string) {
  const { client } = useInstall().session;
  const allowed = useCan()("driverReimbursements.list");
  return useQuery({
    queryKey: ["settlements", "outside", "driver", driverId],
    enabled: allowed,
    refetchInterval: useEvery(),
    queryFn: () => client.driverReimbursements.list({ driverId, limit: 50 }).catch(none),
  });
}

/** What a driver spent for the company and hasn't been paid back, oldest first. */
function useOwed(driverId: string, enabled: boolean, fresh = false) {
  const { client } = useInstall().session;
  const allowed = useCan()("expenses.list");
  return useQuery({
    // Under statements: approving or reopening one changes it, as an expense does.
    queryKey: ["settlements", "owed", driverId],
    enabled: allowed && enabled,
    refetchOnMount: fresh ? "always" : true,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const owed: Expense[] = [];
      for await (const one of client.expenses.listAll(
        { owedToDriver: "true", driverId, limit: 200 },
        { signal },
      ))
        owed.push(one);
      return owed.sort((a, b) => a.incurredOn.localeCompare(b.incurredOn));
    },
  });
}

const sum = (expenses: Expense[]): number =>
  expenses.reduce((cents, one) => cents + Math.round(payNow(one) * 100), 0) / 100;

/** What a driver is owed for expenses, and what was paid back outside statements. */
export function DriverOutside({ driver }: { driver: Person }) {
  const may = useCan();
  const { today } = useFleetClock();
  const paid = usePaidOutside(driver.id);
  const owed = useOwed(driver.id, !!paid.data);
  const pays = useOn()("driver_pay");
  const [all, setAll] = useState(false);
  if (!paid.isEnabled || paid.data === null) return null;
  if (!paid.data)
    return (
      <section className="card">
        <h2>Paid outside statements</h2>
        <Reading query={paid} what="Payments">
          {null}
        </Reading>
      </section>
    );
  const { items, nextCursor } = paid.data;
  const expenses = owed.data ?? [];
  return (
    <>
      {may("expenses.list") && (
        <section className="card list">
          <div className="split">
            <h2>
              Expenses owed to driver
              {expenses.length > 0 && ` (${expenses.length})`}
            </h2>
            {expenses.length > 0 && <span className="amount">{money(sum(expenses))}</span>}
          </div>
          <Reading query={owed} what="Expenses">
            {!expenses.length && <p className="muted">None.</p>}
            <ul>
              {(all ? expenses : expenses.slice(0, FEW)).map((one) => (
                <li key={one.id} className="split">
                  <span>
                    <Link to={`/expenses/${one.id}`}>{CATEGORIES[one.category]}</Link>{" "}
                    <span className="muted">
                      {[one.vendor, dayFull(one.incurredOn, today)].filter(Boolean).join(", ")}
                    </span>
                  </span>
                  <span className="amount">{money(payNow(one))}</span>
                </li>
              ))}
            </ul>
            {!all && expenses.length > FEW && (
              <button type="button" className="button quiet" onClick={() => setAll(true)}>
                <Glyph>Show all {expenses.length}</Glyph>
              </button>
            )}
            {pays && expenses.length > 0 && (
              <p className="muted">Paid on the next statement, unless already paid another way.</p>
            )}
          </Reading>
          {expenses.length > 0 && <RecordOutside driver={driver} />}
        </section>
      )}
      {items.length > 0 && (
        <section className="card list">
          <h2>Paid outside statements</h2>
          <ul>
            {items.map((payment) => (
              <OnePayment key={payment.id} payment={payment} today={today} />
            ))}
          </ul>
          {nextCursor && <p className="muted">Showing the newest {items.length}.</p>}
        </section>
      )}
    </>
  );
}

/** The button that records a payment, where the server and this person can. */
function RecordOutside({ driver, asks }: { driver: Person; asks?: string }) {
  const may = useCan();
  const { data } = usePaidOutside(driver.id);
  if (!data || !may("driverReimbursements.record") || !may("expenses.list")) return null;
  return (
    <div className="actions">
      {asks && <span className="muted">{asks}</span>}
      <Opens about={asks && `, ${driver.name}`} sheet={(close) => <Record driver={driver} close={close} />}>
        Paid outside statement
      </Opens>
    </div>
  );
}

/** On a draft that pays expenses back: the way out for those that were paid already. */
export function AlreadyPaid({ statement, lines }: { statement: Statement; lines: Line[] }) {
  const paidBack = lines.filter(({ kind }) => kind === "reimbursement");
  return paidBack.length ? <AlreadyPaidBy statement={statement} lines={paidBack} /> : null;
}
function AlreadyPaidBy({ statement, lines }: { statement: Statement; lines: Line[] }) {
  // One statement can pay several drivers, and a payment outside it is to one of them.
  const { payees } = usePayees();
  return [...new Set(lines.map(({ driverId }) => driverId))].map((id) => {
    const self = id === statement.driverId;
    const name = self ? statement.driverName : payees.find((one) => one.id === id)?.name;
    // Whoever isn't shown the drivers tells them apart by the lines, which end with the name.
    const theirs = lines.flatMap((line) => (line.driverId === id ? [line.description] : []));
    return (
      <RecordOutside
        key={id}
        driver={{ id, name: name ?? theirs[0] ?? "driver" }}
        asks={
          self
            ? "Expenses already paid another way?"
            : name
              ? `${name}'s expenses already paid another way?`
              : `Already paid another way? ${theirs.join("; ")}`
        }
      />
    );
  });
}

function Record({ driver, close }: { driver: Person; close: () => void }) {
  const query = useOwed(driver.id, true, true);
  // One paid back meanwhile mustn't be offered, so an earlier reading isn't enough.
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <ReadingSheet query={fresh} what="Expenses" close={close}>
      {fresh.data && <RecordSheet driver={driver} owed={fresh.data} close={close} />}
    </ReadingSheet>
  );
}

function RecordSheet(props: { driver: Person; owed: Expense[]; close: () => void }) {
  const { driver, close } = props;
  const { client } = useInstall().session;
  const on = useOn();
  const { today } = useFleetClock();
  // Stays as it was opened, so that no box moves under the mouse.
  const [owed] = useState(props.owed);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [inBooks, setInBooks] = useState(false);
  const [problem, setProblem] = useState("");
  const boxes = useBoxes({ paidOn: "", method: "", amount: "", reference: "" });
  const paying = owed.filter(({ id }) => chosen.has(id));
  const total = sum(paying);
  const save = usePaySave(
    (body: Body<"driverReimbursements.record">, idempotencyKey) =>
      client.driverReimbursements.record(body, { idempotencyKey }),
    ["expenses"],
  );
  const tick = (ids: string[], ticked: boolean) =>
    setChosen((was) => {
      const next = new Set(was);
      for (const id of ids) ticked ? next.add(id) : next.delete(id);
      return next;
    });
  return (
    <Sheet
      title={`Paid to ${driver.name} outside statement`}
      submit="Record"
      busy={save.isPending}
      problem={problem || save.error?.message}
      close={close}
      onSubmit={() => {
        const amount = Number(boxes.typed("amount"));
        const wrong = !paying.length
          ? "Select the expenses it paid."
          : paying.length > MOST
            ? `One payment covers up to ${MOST} expenses.`
            : mismatch(amount, total);
        setProblem(wrong);
        if (wrong) return;
        save.mutate(
          {
            expenseIds: paying.map(({ id }) => id),
            paidOn: boxes.typed("paidOn"),
            method: boxes.typed("method") as Body<"driverReimbursements.record">["method"],
            amount,
            ...(boxes.typed("reference") ? { reference: boxes.typed("reference") } : {}),
            ...(inBooks ? { inBooks } : {}),
          },
          {
            onSuccess: (payment) => {
              say(`${money(payment.amount)} recorded as paid to ${driver.name}.`);
              close();
            },
          },
        );
      }}
    >
      <p className="muted">Sends no money. These expenses leave the driver's statements.</p>
      <div className="pair">
        {boxes.day("paidOn", "Paid on", { required: true, max: today })}
        {boxes.choice("method", "Method", PAID_BY, "Choose one")}
      </div>
      <div className="pair">
        {boxes.dollars("amount", "Amount paid, $", { required: true })}
        {boxes.line("reference", "Reference or link (driver sees it)", { most: 500 })}
      </div>
      <fieldset className="ticks many">
        <legend>Expenses it paid</legend>
        {owed.length > 1 && (
          <label>
            <input
              type="checkbox"
              checked={paying.length === owed.length}
              onChange={(e) =>
                tick(
                  owed.map(({ id }) => id),
                  e.target.checked,
                )
              }
            />
            <strong>All {owed.length}</strong>
          </label>
        )}
        {owed.map((one) => (
          <label key={one.id}>
            <input
              type="checkbox"
              checked={chosen.has(one.id)}
              onChange={(e) => tick([one.id], e.target.checked)}
            />
            <span>
              {[dayFull(one.incurredOn, today), nameSays(one), one.vendor].filter(Boolean).join(", ")}
              {payNow(one) !== one.amount && `, ${money(payNow(one))} approved`}
            </span>
          </label>
        ))}
        {!owed.length && <p className="muted">None owed.</p>}
      </fieldset>
      <p>
        Selected: <strong>{money(total)}</strong>
      </p>
      {on("accounting") && (
        <div className="ticks">
          <label>
            <input type="checkbox" checked={inBooks} onChange={(e) => setInBooks(e.target.checked)} />
            Post to Accounting (only if you keep your books here)
          </label>
        </div>
      )}
    </Sheet>
  );
}

function OnePayment({ payment, today }: { payment: Payment; today: string }) {
  const { expenses, undone, amount, paidOn } = payment;
  return (
    <li>
      <div className="split">
        <strong>{undone ? <s>{dayFull(paidOn, today)}</s> : dayFull(paidOn, today)}</strong>
        <span className="amount">{undone ? <s>{money(amount)}</s> : money(amount)}</span>
      </div>
      <p className="muted">
        <Paid payment={payment} />
        {payment.inBooks && !undone && ", in Accounting"}
      </p>
      {undone && <p className="old">Undone: {undone.reason}</p>}
      {!undone && <UndoOutside id={payment.id} about={`, ${dayFull(paidOn, today)}, ${money(amount)}`} />}
      <details>
        <summary>
          {expenses.length === 1 ? "1 expense" : `${expenses.length} expenses`}
          <span className="hidden">, {dayFull(paidOn, today)}</span>
        </summary>
        <ul className="parts">
          {expenses.map((one) => (
            <li key={one.id} className="split">
              <span>
                <Link to={`/expenses/${one.id}`}>{CATEGORIES[one.category]}</Link>,{" "}
                {[one.vendor, dayFull(one.incurredOn, today)].filter(Boolean).join(", ")}
              </span>
              <span>{money(one.amount)}</span>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

/** How it was paid, and the bank's own record of it where the reference is a link. */
export function Paid({ payment }: { payment: Pick<Payment, "method" | "reference"> }) {
  const { method, reference } = payment;
  const link = webLink(reference);
  return (
    <>
      {PAID_BY[method]}
      {reference && ", "}
      {link ? (
        <a href={link.href} target="_blank" rel="noopener noreferrer">
          {link.host}
        </a>
      ) : (
        reference
      )}
    </>
  );
}

/** Takes a payment back, for whoever may. */
export function UndoOutside({ id, about }: { id: string; about?: string }) {
  if (!useCan()("driverReimbursements.undo")) return null;
  return (
    <div className="actions">
      <Opens about={about} sheet={(close) => <Undo id={id} close={close} />}>
        Undo payment
      </Opens>
    </div>
  );
}

function Undo({ id, close }: { id: string; close: () => void }) {
  const { client } = useInstall().session;
  const query = useQuery({
    queryKey: ["settlements", "outside", "one", id],
    refetchOnMount: "always",
    queryFn: () => client.driverReimbursements.get(id),
  });
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <ReadingSheet query={fresh} what="Payment" close={close}>
      {fresh.data && <Undoing payment={fresh.data} close={close} />}
    </ReadingSheet>
  );
}

function Undoing({ payment: given, close }: { payment: Payment; close: () => void }) {
  // As it was when opened: after a lost answer it can be undone already, by this sheet.
  const [payment] = useState(given);
  return payment.undone ? (
    <Refusal title="Payment already undone" close={close}>
      <p>{payment.undone.reason}</p>
    </Refusal>
  ) : (
    <UndoSheet payment={payment} close={close} />
  );
}

function UndoSheet({ payment, close }: { payment: Payment; close: () => void }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const boxes = useBoxes({ reason: "" });
  const many = payment.expenses.length;
  const pays = useOn()("driver_pay");
  const save = usePaySave(
    (reason: string, idempotencyKey) =>
      client.driverReimbursements.undo(payment.id, { reason }, { idempotencyKey }),
    ["expenses"],
  );
  return (
    <Sheet
      title={`Undo payment of ${money(payment.amount)}, ${dayFull(payment.paidOn, today)}?`}
      submit="Undo payment"
      dismiss="Cancel"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(boxes.typed("reason"), {
          onSuccess: () => {
            say("Payment undone.");
            close();
          },
        })
      }
    >
      <p>
        {many === 1 ? "Its expense is" : `All ${many} of its expenses are`} owed again
        {pays && ` and ${many === 1 ? "goes" : "go"} on the driver's next statement`}.
      </p>
      {boxes.line("reason", "Reason", { required: true, most: 500 })}
    </Sheet>
  );
}
