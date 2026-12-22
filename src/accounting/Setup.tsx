import type { Body } from "@olliefms/sdk";
import { useState } from "react";
import { useInstall } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { openedOn } from "../save.js";
import { dayFull } from "../time.js";
import { useBoxes } from "../ui/boxes.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { BASES, type Books, yearStart } from "./model.js";
import { useBooks, useBooksSave, useWritesBooks } from "./queries.js";

const MONTHS = Object.fromEntries(
  Array.from({ length: 12 }, (_, i) => [
    String(i + 1),
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long" }).format(Date.UTC(2026, i, 15)),
  ]),
);

/** The books' settings: asked for once to open them, and changed here later. */
export function BooksForm({ books, close }: { books?: Books; close: () => void }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const [given] = useState(books);
  const boxes = useBoxes({
    startsOn: given?.startsOn ?? yearStart(today, 1),
    month: String(given?.fiscalYearStartMonth ?? 1),
    basis: given?.basis ?? "accrual",
    revenue: String(given?.accrueRevenue ?? true),
    pay: String(given?.accrueDriverPay ?? true),
  });
  const { typed, set, now, changed } = boxes;
  const [guard] = useState(() => openedOn("set-up"));
  const save = useBooksSave(async (body: Body<"accounting.updateBooks">, idempotencyKey) => {
    if (!given) return client.accounting.openBooks(body as Body<"accounting.openBooks">, { idempotencyKey });
    await guard(
      idempotencyKey,
      async () => (await client.accounting.getBooks()).updatedAt !== given.updatedAt,
    );
    return client.accounting.updateBooks(body, { idempotencyKey });
  });
  const tick = (name: string, words: string) => (
    <label>
      <input
        type="checkbox"
        checked={now[name] === "true"}
        onChange={(e) => set(name, String(e.target.checked))}
      />
      {words}
    </label>
  );
  const send = () => {
    const moved = !given || changed("startsOn");
    save.mutate(
      {
        ...(moved ? { startsOn: typed("startsOn") } : {}),
        fiscalYearStartMonth: Number(typed("month")),
        basis: typed("basis") as Books["basis"],
        accrueRevenue: now.revenue === "true",
        accrueDriverPay: now.pay === "true",
      },
      {
        onSuccess: () => {
          say(
            given
              ? moved
                ? "The set-up is changed. Everything is being posted again from the new first day."
                : "The set-up is changed."
              : "The books are open. Your invoices, payments, expenses and driver pay are being posted now, which can take a few minutes.",
          );
          close();
        },
      },
    );
  };
  return (
    <Sheet
      title={given ? "Change the books' set-up" : "Open the books"}
      submit={given ? "Save changes" : "Open the books"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={send}
    >
      {given?.closedThrough ? (
        <p className="muted">
          The books start on {dayFull(given.startsOn, today)}. That can't move while a month is closed.
        </p>
      ) : (
        <>
          {boxes.day("startsOn", "The first day the books cover", { required: true, max: today })}
          <p className="muted">
            Best the first day of a fiscal year or a month. What happened before it only makes the opening
            balances.
          </p>
        </>
      )}
      {boxes.choice("month", "The fiscal year starts in", MONTHS)}
      {boxes.choice("basis", "Reports count money", BASES)}
      <fieldset className="ticks">
        <legend>When a month is closed, count in it</legend>
        {tick("revenue", "Loads delivered and not invoiced yet")}
        {tick("pay", "Driver pay earned and not on a statement yet")}
      </fieldset>
    </Sheet>
  );
}

/** Changes the set-up as it is now, not as the page last read it. */
export function ChangeBooks({ close }: { close: () => void }) {
  const query = useBooks(true);
  const data = query.isFetchedAfterMount ? (query.data ?? undefined) : undefined;
  return (
    <ReadingSheet query={{ ...query, data }} what="The books' set-up" close={close}>
      <BooksForm books={data} close={close} />
    </ReadingSheet>
  );
}

export function NotOpen() {
  const writes = useWritesBooks();
  return (
    <section className="card">
      <h2>The books aren't open yet</h2>
      <p>
        Once they are, every invoice, payment, expense and driver statement is posted to a set of accounts
        made for trucking, those there are already and each one from then on. You can then enter vendor bills,
        prove your bank statements and see what you made by truck, driver and customer.
      </p>
      <p>
        If your accountant keeps the books in another program, you can still open these and send them the
        entries each month.
      </p>
      {writes ? (
        <Opens main sheet={(close) => <BooksForm close={close} />}>
          Open the books
        </Opens>
      ) : (
        <p className="muted">Ask whoever keeps your accounts to open them.</p>
      )}
    </section>
  );
}
