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
                ? "Setup saved. Reposting all records."
                : "Setup saved."
              : "Accounting is on. Posting existing records, which can take a few minutes.",
          );
          close();
        },
      },
    );
  };
  return (
    <Sheet
      title={given ? "Edit accounting setup" : "Set up accounting"}
      submit={given ? "Save changes" : "Set up accounting"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={send}
    >
      {given?.closedThrough ? (
        <p className="muted">Start date {dayFull(given.startsOn, today)}. Locked while a month is closed.</p>
      ) : (
        <>
          {boxes.day("startsOn", "Start date", { required: true, max: today })}
          <p className="muted">
            Use the start of a fiscal year or month. Earlier activity goes into opening balances.
          </p>
        </>
      )}
      {boxes.choice("month", "Fiscal year starts", MONTHS)}
      {boxes.choice("basis", "Report basis", BASES)}
      <fieldset className="ticks">
        <legend>Accrue at month close</legend>
        {tick("revenue", "Delivered, uninvoiced loads")}
        {tick("pay", "Earned, unsettled driver pay")}
      </fieldset>
    </Sheet>
  );
}

/** Changes the set-up as it is now, not as the page last read it. */
export function ChangeBooks({ close }: { close: () => void }) {
  const query = useBooks(true);
  const data = query.isFetchedAfterMount ? (query.data ?? undefined) : undefined;
  return (
    <ReadingSheet query={{ ...query, data }} what="Accounting setup" close={close}>
      <BooksForm books={data} close={close} />
    </ReadingSheet>
  );
}

export function NotOpen() {
  const writes = useWritesBooks();
  return (
    <section className="card">
      <h2>Accounting isn't set up</h2>
      <p>
        Posts invoices, payments, expenses and driver pay to a trucking chart of accounts, and adds vendor
        bills, bank reconciliation and profit by truck, driver and customer.
      </p>
      <p>Entries can be exported to other accounting software.</p>
      {writes ? (
        <Opens main sheet={(close) => <BooksForm close={close} />}>
          Set up accounting
        </Opens>
      ) : (
        <p className="muted">An accounting user must set it up.</p>
      )}
    </section>
  );
}
