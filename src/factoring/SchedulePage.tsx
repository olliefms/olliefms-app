import { type Body, OllieApiError } from "@olliefms/sdk";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useOnline, useTitle } from "../app.js";
import { Void } from "../billing/Actions.js";
import { useOwed } from "../billing/queries.js";
import { money } from "../loads/model.js";
import { plain } from "../problem.js";
import { dayFull, dayOf, when } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { download } from "../ui/download.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { PutOn } from "./FactoringPage.js";
import {
  expected,
  type Factor,
  type Figures,
  figuresOf,
  figuresSent,
  onIt,
  type Schedule,
  scheduleSays,
  toOffer,
} from "./model.js";
import { useFactor, useFactoringSave, useSchedule, useSchedules } from "./queries.js";

const READS = ["factoring", "invoices"];
const VIA = { email: "By email", portal: "Uploaded to its site", module: "Straight to its system" } as const;

export function SchedulePage() {
  const { id = "" } = useParams();
  const query = useSchedule(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/billing/factoring">Factoring</Link>
      </p>
      <Reading query={query} what="Schedule">
        {query.data && <Detail key={id} schedule={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ schedule }: { schedule: Schedule }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const today = dayOf(Date.now());
  const [problem, setProblem] = useState("");
  const factor = useFactor(schedule.factorId).data;
  const owed = useOwed();
  const others = useSchedules();
  const { title, tone } = scheduleSays(schedule);
  const live = onIt(schedule);
  const turnedDown = schedule.invoices.filter((entry) => entry.rejected);
  const draft = schedule.status === "draft";
  const more =
    draft && others.data
      ? (toOffer(owed.data?.invoices ?? [], others.data)
          .get(schedule.factorId)
          ?.filter((invoice) => !live.some((entry) => entry.invoiceId === invoice.id)) ?? [])
      : [];
  const name = `Schedule ${schedule.number}`;
  useTitle(`${name}, ${schedule.factorName}`);
  const pdf = async () => {
    setProblem("");
    try {
      await download(client.factoringSchedules.pdf(schedule.id), `${schedule.factorName} ${name}.pdf`);
    } catch (e) {
      setProblem(plain(e, "It can't be downloaded."));
    }
  };
  return (
    <>
      <header className="top">
        <div>
          <p className="muted">
            <Link to={`/billing/factoring/factors/${schedule.factorId}`}>{schedule.factorName}</Link>
          </p>
          <h1>
            {name}, {money(schedule.total)}
          </h1>
          <p className={`say tone-${tone}`}>{title}</p>
        </div>
        <div className="actions">
          {draft && live.length > 0 && may("factoringSchedules.submit") && (
            <Opens main sheet={(close) => <Submit schedule={schedule} close={close} />}>
              Send to the factor
            </Opens>
          )}
          {schedule.status === "submitted" && live.length > 0 && may("factoringSchedules.fund") && (
            <Opens main sheet={(close) => <Fund schedule={schedule} close={close} />}>
              Record what it paid
            </Opens>
          )}
          {more.length > 0 && factor && !factor.archivedAt && may("factoringSchedules.addInvoices") && (
            <Opens sheet={(close) => <PutOn schedule={schedule} invoices={more} close={close} />}>
              Put more on it
            </Opens>
          )}
          {schedule.pdf && (
            <button type="button" className="button quiet" disabled={!online} onClick={pdf}>
              <Glyph>Download PDF</Glyph>
            </button>
          )}
        </div>
      </header>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {schedule.submitError && (
        <p className="problem">
          The factor's system didn't take it. {schedule.submitError} Send it again, or another way.
        </p>
      )}
      <div className="trip">
        <div>
          <section className="card list loads">
            <h2>Invoices ({live.length})</h2>
            {!live.length && (
              <p className="muted">{draft ? "None are on it yet." : "The factor turned all of them down."}</p>
            )}
            <ul>
              {live.map((entry) => (
                <li key={entry.invoiceId} className="load">
                  <span>
                    <Link to={`/billing/invoices/${entry.invoiceId}`}>
                      <strong>{entry.invoiceNumber}</strong>
                    </Link>
                    <span className="muted">{entry.customerName}</span>
                  </span>
                  <span>
                    {draft && may("factoringSchedules.removeInvoice") && (
                      <Opens
                        about={entry.invoiceNumber}
                        sheet={(close) => (
                          <Sure
                            title={`Take ${entry.invoiceNumber} off this schedule`}
                            submit="Take it off"
                            dismiss="Keep it on"
                            words="It is still to be sold, and can go on another."
                            done={`${entry.invoiceNumber} is taken off.`}
                            reads={READS}
                            change={(idempotencyKey) =>
                              client.factoringSchedules.removeInvoice(schedule.id, entry.invoiceId, {
                                idempotencyKey,
                              })
                            }
                            close={close}
                          />
                        )}
                      >
                        Take off
                      </Opens>
                    )}
                    {schedule.status === "submitted" && may("factoringSchedules.reject") && (
                      <Opens
                        about={entry.invoiceNumber}
                        sheet={(close) => (
                          <Void
                            title={`${schedule.factorName} turned ${entry.invoiceNumber} down`}
                            submit="Record it"
                            more={`${entry.customerName} is to pay you and not the factor. Send the customer the invoice again: it has your address now.`}
                            change={(reason, idempotencyKey) =>
                              client.factoringSchedules.reject(
                                schedule.id,
                                entry.invoiceId,
                                { reason },
                                { idempotencyKey },
                              )
                            }
                            close={close}
                          />
                        )}
                      >
                        Turned down
                      </Opens>
                    )}
                  </span>
                  <span />
                  <span className="amount">{money(entry.amount)}</span>
                </li>
              ))}
            </ul>
          </section>
          {turnedDown.length > 0 && (
            <section className="card list">
              <h2>Turned down</h2>
              <ul>
                {turnedDown.map((entry) => (
                  <li key={entry.invoiceId}>
                    <div className="split">
                      <Link to={`/billing/invoices/${entry.invoiceId}`}>{entry.invoiceNumber}</Link>
                      <span>{money(entry.amount)}</span>
                    </div>
                    <p className="muted">
                      {entry.customerName}. {entry.rejected?.reason}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <div>
          <section className="card">
            <h2>About it</h2>
            <dl className="facts">
              <dt>Started</dt>
              <dd>{when(schedule.createdAt)}</dd>
              {schedule.submitted && (
                <>
                  <dt>Sent</dt>
                  <dd>
                    {when(schedule.submitted.at)}. {VIA[schedule.submitted.method]}
                    {schedule.submitted.reference && `, ${schedule.submitted.reference}`}
                  </dd>
                </>
              )}
              {schedule.funded ? (
                <>
                  <dt>Paid</dt>
                  <dd>
                    {money(schedule.funded.deposit)}, {dayFull(schedule.funded.on, today)}
                  </dd>
                </>
              ) : (
                factor &&
                live.length > 0 && (
                  <>
                    <dt>By its terms it pays</dt>
                    <dd>
                      {money(
                        expected(
                          factor,
                          live.map((entry) => entry.amount),
                        ),
                      )}
                    </dd>
                  </>
                )
              )}
            </dl>
            {schedule.notes && <p className="notes">{schedule.notes}</p>}
          </section>
        </div>
      </div>
    </>
  );
}

function Submit({ schedule, close }: { schedule: Schedule; close: () => void }) {
  const query = useFactor(schedule.factorId, true);
  return (
    <ReadingSheet query={query} what="Factor" close={close}>
      {query.data && <SubmitForm schedule={schedule} factor={query.data} close={close} />}
    </ReadingSheet>
  );
}

type Method = Body<"factoringSchedules.submit">["method"];

function SubmitForm(props: { schedule: Schedule; factor: Factor; close: () => void }) {
  const { schedule, factor, close } = props;
  const { client } = useInstall().session;
  const [usual] = useState(factor.email ?? "");
  const { typed, changed, line, choice } = useBoxes({
    method: factor.module ? "module" : factor.email ? "email" : "portal",
    to: usual,
    reference: "",
    note: "",
  });
  const method = typed("method") as Method;
  const save = useFactoringSave((body: Body<"factoringSchedules.submit">, idempotencyKey) =>
    client.factoringSchedules.submit(schedule.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={
        method === "portal"
          ? `Record how schedule ${schedule.number} was sent`
          : `Send schedule ${schedule.number}`
      }
      submit={method === "portal" ? "Record it" : "Send it"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            method,
            ...(method === "email" && changed("to")
              ? {
                  to: typed("to")
                    .split(/[\s,;]+/)
                    .filter(Boolean),
                }
              : {}),
            ...(method === "portal" && typed("reference") ? { reference: typed("reference") } : {}),
            ...(typed("note") ? { note: typed("note") } : {}),
          },
          {
            onSuccess: () => {
              say(
                method === "portal"
                  ? "It is recorded as sent. Its PDF can be downloaded now."
                  : `Schedule ${schedule.number} is on its way to ${factor.name}.`,
              );
              close();
            },
          },
        )
      }
    >
      {choice("method", "How", {
        ...(factor.module ? { module: VIA.module } : {}),
        email: VIA.email,
        portal: VIA.portal,
      })}
      {method === "email" && (
        <>
          <p className="muted">
            The schedule goes first, then each invoice in an email of its own, with the papers its customer
            asks for.
          </p>
          {line("to", "To, separated by commas", { required: true, most: 2000 })}
        </>
      )}
      {method === "portal" && (
        <>
          {factor.portalUrl && /^https?:/i.test(factor.portalUrl) && (
            <p>
              <a href={factor.portalUrl} target="_blank" rel="noreferrer">
                Open the factor's site
              </a>
            </p>
          )}
          {line("reference", "Batch or confirmation number", { most: 100 })}
        </>
      )}
      {line("note", "Note", { most: 1000 })}
    </Sheet>
  );
}

function Fund({ schedule, close }: { schedule: Schedule; close: () => void }) {
  const query = useSchedule(schedule.id);
  const factor = useFactor(schedule.factorId, true);
  return (
    <ReadingSheet query={query.data ? factor : query} what="Schedule" close={close}>
      {query.data && factor.data && <FundForm schedule={query.data} factor={factor.data} close={close} />}
    </ReadingSheet>
  );
}

const PARTS = { advance: "Advance", fee: "Fee", reserve: "Reserve" } as const;

/** What the factor paid, checked to the cent against what it should have. */
function FundForm(props: { schedule: Schedule; factor: Factor; close: () => void }) {
  const { schedule, factor, close } = props;
  const { client } = useInstall().session;
  const live = onIt(schedule);
  const today = dayOf(Date.now());
  const { typed, line, day, dollars } = useBoxes({
    fundedOn: today,
    deposit: "",
    otherFees: "",
    note: "",
  });
  const [figures, setFigures] = useState<Figures[]>();
  const save = useFactoringSave((body: Body<"factoringSchedules.fund">, idempotencyKey) =>
    client.factoringSchedules.fund(schedule.id, body, { idempotencyKey }),
  );
  const mismatch =
    save.error instanceof OllieApiError && save.error.code === "funding-mismatch"
      ? (save.error.body as { expected?: number; lines?: unknown })
      : undefined;
  const should = expected(
    factor,
    live.map((entry) => entry.amount),
  );
  // One turned down meanwhile isn't paid for.
  const shown = figures?.filter((of) => live.some(({ invoiceId }) => invoiceId === of.invoiceId));
  const own = () =>
    setFigures(live.map(({ invoiceId }) => ({ invoiceId, advance: "", fee: "", reserve: "" })));
  return (
    <Sheet
      title={`What ${factor.name} paid for schedule ${schedule.number}`}
      submit="Record it"
      busy={save.isPending}
      problem={
        mismatch
          ? `That doesn't add up: these figures come to ${money(mismatch.expected ?? 0)}, and you entered ${money(Number(typed("deposit")))}. Correct the deposit, add any wire or other fee it took, or enter each invoice as its report shows it.`
          : save.error?.message
      }
      close={close}
      onSubmit={() => {
        const lines = figuresSent(shown ?? []);
        save.mutate(
          {
            fundedOn: typed("fundedOn"),
            deposit: Number(typed("deposit")),
            ...(typed("otherFees") ? { otherFees: Number(typed("otherFees")) } : {}),
            ...(typed("note") ? { note: typed("note") } : {}),
            ...(lines.length ? { lines } : {}),
          },
          {
            onSuccess: () => {
              say(`Schedule ${schedule.number} is paid, and matches to the cent.`);
              close();
            },
            onError: (e) => {
              // What the server worked out is there to correct, unless somebody typed their own.
              if (e instanceof OllieApiError && e.code === "funding-mismatch" && !figures) {
                const worked = figuresOf((e.body as { lines?: unknown } | null)?.lines);
                if (worked.length) setFigures(worked);
              }
            },
          },
        );
      }}
    >
      <p className="muted">
        {live.length} invoice{live.length === 1 ? "" : "s"} for {money(schedule.total)}. By its terms it pays{" "}
        {money(should)}.
      </p>
      <div className="pair">
        {dollars("deposit", "What reached your bank, $", { required: true, zero: true })}
        {day("fundedOn", "Paid on", { required: true, max: today })}
        {dollars("otherFees", "Wire or other fees it took, $", { zero: true })}
      </div>
      {figures && shown ? (
        shown.map((of) => {
          const entry = live.find(({ invoiceId }) => invoiceId === of.invoiceId);
          return (
            <fieldset key={of.invoiceId} className="pays">
              <legend>
                {entry?.invoiceNumber}, {money(entry?.amount ?? 0)}
              </legend>
              <div className="pair">
                {(Object.keys(PARTS) as (keyof typeof PARTS)[]).map((part) => (
                  <label key={part} className="field">
                    {PARTS[part]}, $
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      max={entry?.amount}
                      value={of[part]}
                      onChange={(e) =>
                        setFigures(
                          figures.map((one) => (one === of ? { ...one, [part]: e.target.value } : one)),
                        )
                      }
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })
      ) : (
        <button type="button" className="button quiet" onClick={own}>
          <Glyph>Enter each invoice from its report</Glyph>
        </button>
      )}
      {line("note", "Note", { most: 500 })}
    </Sheet>
  );
}
