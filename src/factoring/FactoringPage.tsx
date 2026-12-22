import type { Body } from "@olliefms/sdk";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useInstall } from "../app.js";
import { cents, type Invoice } from "../billing/model.js";
import { useOwed } from "../billing/queries.js";
import { money } from "../loads/model.js";
import { dayFull, dayOf } from "../time.js";
import { useCan, useNow } from "../trips/queries.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { expected, type Factor, onIt, type Schedule, scheduleSays, toOffer } from "./model.js";
import { useFactoringSave, useFactors, useSchedules } from "./queries.js";

const total = (invoices: Invoice[]) =>
  invoices.reduce((sum, invoice) => sum + cents(invoice.balance), 0) / 100;
/** What the server gives of the schedules, the newest first. */
const SCHEDULES_MOST = 200;
/** Bought schedules shown before the rest are asked for. */
const FEW = 10;

/** What is to be sold, what the factor still has to pay for, and what it bought. */
export function FactoringPage() {
  const may = useCan();
  const factors = useFactors();
  const schedules = useSchedules();
  const owed = useOwed();
  const [all, setAll] = useState(false);
  const today = dayOf(useNow());
  const offer = toOffer(owed.data?.invoices ?? [], schedules.data ?? []);
  const open = (schedules.data ?? []).filter(
    (schedule) =>
      schedule.status !== "funded" && !(schedule.status === "submitted" && !onIt(schedule).length),
  );
  const over = (schedules.data ?? []).filter((schedule) => !open.includes(schedule));
  return (
    <Reading query={factors} what="Factors">
      {!factors.data?.length && !schedules.data?.length ? (
        <section className="card">
          <h2>Sell invoices to a factor</h2>
          <p>
            A factor pays you for an invoice now and collects it from the customer. Add yours, and invoices to
            the customers it buys carry its address, go to it on schedules, and are matched to the cent when
            it pays.
          </p>
          {may("factors.create") && (
            <Link className="button" to="/billing/factoring/factors/new">
              <Glyph>Add your factor</Glyph>
            </Link>
          )}
        </section>
      ) : (
        <div className="today even">
          <div>
            <Reading query={schedules} what="Schedules">
              {owed.isEnabled && owed.data === undefined && (
                <Reading query={owed} what="Invoices">
                  {null}
                </Reading>
              )}
              {[...offer].map(([id, invoices]) => (
                <Offer
                  key={id}
                  factor={factors.data?.find((factor) => factor.id === id)}
                  invoices={invoices}
                  today={today}
                  draft={open.find((s) => s.factorId === id && s.status === "draft")}
                />
              ))}
              {(owed.data?.more || (schedules.data?.length ?? 0) >= SCHEDULES_MOST) && (
                <p className="old">
                  There is more than this page can look through, so an invoice can be missing here, or be on
                  an old schedule already. Each invoice's own page is right.
                </p>
              )}
              {owed.data && !owed.data.more && !offer.size && (
                <section className="card">
                  <h2>Nothing to sell</h2>
                  <p className="muted">
                    Every invoice for a factor is on a schedule. Set which customers it buys on each
                    customer's page.
                  </p>
                </section>
              )}
            </Reading>
          </div>
          <div>
            <Reading query={schedules} what="Schedules">
              <Rows title="Under way" schedules={open} today={today} empty="No schedule is under way." />
              <Rows title="Done" schedules={all ? over : over.slice(0, FEW)} today={today} />
              {!all && over.length > FEW && (
                <button type="button" className="button quiet" onClick={() => setAll(true)}>
                  <Glyph>Show the {over.length - FEW} before these</Glyph>
                </button>
              )}
            </Reading>
            <section className="card list">
              <h2>Factors</h2>
              <ul>
                {factors.data?.map((factor) => (
                  <li key={factor.id}>
                    <Link to={`/billing/factoring/factors/${factor.id}`}>
                      <strong>{factor.name}</strong>
                    </Link>
                    <p className="muted">
                      Advances {factor.advanceRate}%, takes {factor.feePercent}%
                      {factor.isDefault && ". The usual one"}
                    </p>
                  </li>
                ))}
              </ul>
              <div className="actions">
                {may("factors.create") && (
                  <Link className="button quiet" to="/billing/factoring/factors/new">
                    <Glyph>Add a factor</Glyph>
                  </Link>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </Reading>
  );
}

function Offer(props: {
  factor: Factor | undefined;
  invoices: Invoice[];
  today: string;
  draft: Schedule | undefined;
}) {
  const { factor, invoices, today, draft } = props;
  const may = useCan();
  const priced = invoices.every((invoice) => invoice.balance !== undefined);
  return (
    <section className="card list">
      <div className="split">
        <h2>
          To sell to {factor?.name ?? "a factor"} ({invoices.length})
        </h2>
        {priced && <span className="muted">{money(total(invoices))}</span>}
      </div>
      {factor && priced && (
        <p className="muted">
          By its terms it would pay you{" "}
          {money(
            expected(
              factor,
              invoices.map((invoice) => invoice.balance ?? 0),
            ),
          )}
          .
        </p>
      )}
      <ul>
        {invoices.map((invoice) => (
          <li key={invoice.id}>
            <div className="split">
              <Link to={`/billing/invoices/${invoice.id}`}>
                <strong>{invoice.invoiceNumber}</strong>
              </Link>
              <strong>{invoice.balance !== undefined && money(invoice.balance)}</strong>
            </div>
            <p className="muted">
              {invoice.billTo.name}, {dayFull(invoice.invoicedOn, today)}
            </p>
          </li>
        ))}
      </ul>
      <div className="actions">
        {factor && may("factoringSchedules.create") && (
          <Opens
            main={!draft}
            sheet={(close) => <NewSchedule factor={factor} invoices={invoices} close={close} />}
          >
            Start a schedule
          </Opens>
        )}
        {factor && draft && may("factoringSchedules.addInvoices") && (
          <Opens main sheet={(close) => <PutOn schedule={draft} invoices={invoices} close={close} />}>
            Put them on schedule {draft.number}
          </Opens>
        )}
      </div>
    </section>
  );
}

function Rows(props: { title: string; schedules: Schedule[]; today: string; empty?: string }) {
  const { title, schedules, today, empty } = props;
  if (!schedules.length && !empty) return null;
  return (
    <section className="card list loads">
      <h2>{title}</h2>
      {!schedules.length && <p className="muted">{empty}</p>}
      <ul>
        {schedules.map((schedule) => {
          const { title: says, tone } = scheduleSays(schedule);
          const count = onIt(schedule).length;
          return (
            <li key={schedule.id} className="load">
              <span>
                <Link to={`/billing/factoring/${schedule.id}`}>
                  <strong>Schedule {schedule.number}</strong>
                </Link>
                <span className="muted">{schedule.factorName}</span>
              </span>
              <span className={`say tone-${tone}`}>
                {schedule.funded ? `Paid ${dayFull(schedule.funded.on, today)}` : says}
              </span>
              <span className="muted">
                {count} invoice{count === 1 ? "" : "s"}
              </span>
              <span className="amount">{money(schedule.total)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Ticks(props: { invoices: Invoice[]; left: Set<string>; set: (left: Set<string>) => void }) {
  const { invoices, left, set } = props;
  return (
    <fieldset>
      <legend>Invoices</legend>
      {invoices.map((invoice) => (
        <label key={invoice.id}>
          <input
            type="checkbox"
            checked={!left.has(invoice.id)}
            onChange={(e) => {
              const next = new Set(left);
              if (e.target.checked) next.delete(invoice.id);
              else next.add(invoice.id);
              set(next);
            }}
          />
          <span>
            {invoice.invoiceNumber}
            {invoice.balance !== undefined && `, ${money(invoice.balance)}`}{" "}
            <span className="muted">{invoice.billTo.name}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function NewSchedule(props: { factor: Factor; invoices: Invoice[]; close: () => void }) {
  const { factor, close } = props;
  const { client } = useInstall().session;
  const go = useNavigate();
  // As they were when it opened: one that comes in meanwhile wasn't looked at.
  const [invoices] = useState(props.invoices);
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState("");
  const [problem, setProblem] = useState("");
  const chosen = invoices.filter((invoice) => !left.has(invoice.id));
  const save = useFactoringSave((body: Body<"factoringSchedules.create">, idempotencyKey) =>
    client.factoringSchedules.create(body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`New schedule for ${factor.name}`}
      submit="Start it"
      busy={save.isPending}
      problem={problem || save.error?.message}
      close={close}
      onSubmit={() => {
        if (!chosen.length) return setProblem("Tick at least one invoice.");
        setProblem("");
        save.mutate(
          {
            factorId: factor.id,
            invoiceIds: chosen.map(({ id }) => id),
            ...(notes.trim() ? { notes: notes.trim() } : {}),
          },
          {
            onSuccess: (schedule) => {
              say(`Schedule ${schedule.number} is started. Look it over, then send it.`);
              close();
              go(`/billing/factoring/${schedule.id}`);
            },
          },
        );
      }}
    >
      <Ticks invoices={invoices} left={left} set={setLeft} />
      <label className="field">
        Notes for the office
        <textarea rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
    </Sheet>
  );
}

/** Puts more invoices on a schedule that isn't sent yet. */
export function PutOn(props: { schedule: Schedule; invoices: Invoice[]; close: () => void }) {
  const { schedule, close } = props;
  const { client } = useInstall().session;
  const go = useNavigate();
  const [invoices] = useState(props.invoices);
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [problem, setProblem] = useState("");
  const chosen = invoices.filter((invoice) => !left.has(invoice.id));
  const save = useFactoringSave((invoiceIds: string[], idempotencyKey) =>
    client.factoringSchedules.addInvoices(schedule.id, { invoiceIds }, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Put more on schedule ${schedule.number}`}
      submit="Put them on"
      busy={save.isPending}
      problem={problem || save.error?.message}
      close={close}
      onSubmit={() => {
        if (!chosen.length) return setProblem("Tick at least one invoice.");
        setProblem("");
        save.mutate(
          chosen.map(({ id }) => id),
          {
            onSuccess: () => {
              close();
              go(`/billing/factoring/${schedule.id}`);
            },
          },
        );
      }}
    >
      <Ticks invoices={invoices} left={left} set={setLeft} />
    </Sheet>
  );
}
