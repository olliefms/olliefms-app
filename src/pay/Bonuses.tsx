import type { Body } from "@olliefms/sdk";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { NotFound, useInstall, useTitle } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { useFleets } from "../fleet/groups.js";
import { money } from "../loads/model.js";
import { addDays, dayFull, days, later } from "../time.js";
import { useCan, useEvery } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { useBoxes } from "../ui/boxes.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import {
  type Award,
  amountOf,
  CATEGORIES,
  cameTo,
  excusable,
  forSays,
  goalSays,
  type Item,
  idOf,
  itemSays,
  type Measure,
  measureOf,
  missed,
  missingSays,
  mustSays,
  noteSays,
  PERIODS,
  type Program,
  paySays,
  type Review,
  resultSays,
  ruleLines,
  rulesOf,
  STATUS,
  type Standing,
  spanSays,
  spansOf,
  toReview,
  understood,
  type Worked,
} from "./bonuses.js";
import {
  PAY,
  useBonusPrograms,
  useBonusReview,
  useDriverBonuses,
  usePayees,
  usePayPlans,
  usePaySave,
} from "./queries.js";

/** The server decides so many at once, and all of them or none. */
const MOST = 200;
type Decided = Body<"bonusAwards.decide">["items"][number];

function useDecide() {
  const { client } = useInstall().session;
  return usePaySave((body: Body<"bonusAwards.decide">, idempotencyKey) =>
    client.bonusAwards.decide(body, { idempotencyKey }),
  );
}
const itemOf = (one: Review): Decided => ({
  programId: one.programId,
  driverId: one.driverId,
  key: one.key,
  seen: amountOf(one),
});

// ---- how one was worked out ----

/** Leaves a late stop or late paperwork out of the count, or counts it again. */
function Excuse({ item, measure }: { item: Item; measure: Measure }) {
  const { client } = useInstall().session;
  const may = useCan();
  const what = excusable(measure);
  const { tripId, stopId } = item;
  if (!what || !tripId || !stopId || !may("trips.excuseForBonus")) return null;
  const about = ` ${[item.tripNumber, item.place].filter(Boolean).join(", ")}`;
  if (item.excused)
    return (
      <Opens
        about={about}
        sheet={(close) => (
          <Sure
            title={`Count${about} again?`}
            submit="Count again"
            dismiss="Cancel"
            words="It counts against the driver again."
            done="Counted again."
            change={(idempotencyKey) => client.trips.countForBonus(tripId, stopId, what, { idempotencyKey })}
            reads={PAY}
            close={close}
          />
        )}
      >
        Count again
      </Opens>
    );
  return (
    <Opens
      about={about}
      sheet={(close) => (
        <Reason
          title={`Excuse${about}`}
          submit="Excuse"
          done="Excused."
          change={(reason, idempotencyKey) =>
            client.trips.excuseForBonus(tripId, stopId, what, { reason }, { idempotencyKey })
          }
          close={close}
        />
      )}
    >
      Excuse
    </Opens>
  );
}

/** Asks for the reason of something, which the driver reads. */
function Reason(props: {
  title: string;
  submit: string;
  done: string;
  change: (reason: string, idempotencyKey: string) => Promise<unknown>;
  close: () => void;
}) {
  const boxes = useBoxes({ reason: "" });
  const save = usePaySave(props.change);
  return (
    <Sheet
      title={props.title}
      submit={props.submit}
      busy={save.isPending}
      problem={save.error?.message}
      close={props.close}
      onSubmit={() =>
        save.mutate(boxes.typed("reason"), {
          onSuccess: () => {
            say(props.done);
            props.close();
          },
        })
      }
    >
      {boxes.line("reason", "Reason, shown to the driver", { required: true, most: 500 })}
    </Sheet>
  );
}

function Items(props: { measure: Measure; items: Item[]; today: string; settled: boolean }) {
  const { measure, items, today, settled } = props;
  const may = useCan();
  return (
    <ul className="parts">
      {items.map((item) => {
        const { day, tripId, tripNumber, stopId, recordId, excused } = item;
        const words = itemSays(measure, item);
        return (
          <li key={`${day} ${stopId ?? recordId ?? tripId}`} className="split">
            <span>
              {dayFull(day, today)}
              {tripId && tripNumber && (
                <>, {may("trips.get") ? <Link to={`/trips/${tripId}`}>{tripNumber}</Link> : tripNumber}</>
              )}
              {words && `, ${words}`}
              {excused && <span className="muted"> Excused: {excused}</span>}
            </span>
            {!settled && <Excuse item={item} measure={measure} />}
          </li>
        );
      })}
    </ul>
  );
}

/** What was asked, what came of it, and what counted against the driver. Settled, it is only to be read. */
export function Workings(props: {
  result: Worked;
  today: string;
  settled?: boolean;
  /** The period still runs, and a goal can yet be reached. */
  running?: boolean;
}) {
  const { result, today, settled = false, running = false } = props;
  const may = useCan();
  const { musts, base, extras, measured, waiting } = result;
  const done = !running && !waiting.length;
  const note = noteSays(result);
  // Whatever only sorts out how much is paid stands with what is paid.
  const shown = measured.filter(({ against, excused }) => against.length || excused.length);
  return (
    <>
      {note && <p>{note}</p>}
      {waiting.length > 0 && (
        <ul className="parts">
          {waiting.map((one) => (
            <li key={JSON.stringify(one)}>
              {one.tripId && may("trips.get") ? (
                <Link to={`/trips/${one.tripId}`}>{missingSays(one)}</Link>
              ) : (
                missingSays(one)
              )}
            </li>
          ))}
        </ul>
      )}
      <dl className="facts">
        {result.event && (
          <div>
            <dt>{forSays(result.event)}</dt>
            <dd>{result.amount === null ? "Pending" : money(result.amount)}</dd>
          </div>
        )}
        {musts.map((must) => {
          const { measure, goal, days } = must;
          const now = cameTo(result, measure, days ?? null);
          return (
            <div key={`${measure} ${days}`}>
              <dt>{goalSays(measure, goal, days)}</dt>
              <dd className={missed(must, done) ? "say tone-bad" : undefined}>
                {mustSays(must, now, done, today)}
              </dd>
            </div>
          );
        })}
        {base && (
          <div>
            <dt>{paySays(base.basis, base.rate)}</dt>
            <dd>{money(base.amount)}</dd>
          </div>
        )}
        {extras.map(({ measure, goal, part, next }) => {
          const now = cameTo(result, measure);
          return (
            <div key={measure}>
              <dt>
                {measureOf(measure).label}
                {now && now.value !== null && `: ${resultSays(now)}`}
              </dt>
              <dd>
                {part && goal !== null
                  ? `${money(part.amount)} (${paySays(part.basis, part.rate)})`
                  : money(0)}
                {next && (
                  <span className="muted">
                    {" "}
                    Next: {paySays(next.basis, next.rate)} at {goalSays(measure, next.goal).toLowerCase()}
                  </span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {shown.map(({ measure, days: back, against, excused }) => (
        <div key={`${measure} ${back}`}>
          <p>
            <strong>
              {measureOf(measure).label}
              {back && `, ${days(back)}`}
            </strong>
          </p>
          <Items measure={measure} items={[...against, ...excused]} today={today} settled={settled} />
        </div>
      ))}
    </>
  );
}

// ---- review ----

/** Another amount than was worked out, or none, with the reason the driver reads. */
function DecideOne(props: { one: Review; span: string; decline: boolean; close: () => void }) {
  const { one, span, decline, close } = props;
  const [item] = useState(() => itemOf(one));
  const boxes = useBoxes({ amount: item.seen === null ? "" : String(item.seen), reason: "" });
  const save = useDecide();
  const amount = Number(boxes.typed("amount"));
  const other = decline || amount !== item.seen;
  return (
    <Sheet
      title={`${decline ? "Decline" : "Approve"}: ${one.driverName}, ${one.programName}, ${span}`}
      submit={decline ? "Decline" : "Approve"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            decision: decline ? "declined" : "approved",
            items: [
              {
                ...item,
                ...(other && !decline ? { amount } : {}),
                ...(other ? { reason: boxes.typed("reason") } : {}),
              },
            ],
          },
          {
            onSuccess: () => {
              say(`${one.driverName}: ${decline ? "declined" : `${money(amount)} approved`}.`);
              close();
            },
          },
        )
      }
    >
      {!decline && boxes.dollars("amount", "Amount, $", { required: true, most: 100_000 })}
      {other && boxes.line("reason", "Reason, shown to the driver", { required: true, most: 500 })}
    </Sheet>
  );
}

function DecideMany(props: { chosen: Review[]; today: string; decline: boolean; close: () => void }) {
  const { chosen, today, decline, close } = props;
  // As they were shown when this was opened: the server refuses what has come to something else.
  const [items] = useState(() => chosen.map(itemOf));
  const [names] = useState(() =>
    chosen.map((one) => ({
      id: idOf(one),
      name: `${one.driverName}, ${spanSays(one, today)}`,
      seen: amountOf(one),
    })),
  );
  const total = items.reduce((sum, { seen }) => sum + (seen ?? 0), 0);
  const boxes = useBoxes({ reason: "" });
  const save = useDecide();
  const how = `${items.length} bonus${items.length === 1 ? "" : "es"}`;
  return (
    <Sheet
      title={decline ? `Decline ${how}?` : `Approve ${how}, ${money(total)}?`}
      submit={decline ? "Decline" : "Approve"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            decision: decline ? "declined" : "approved",
            items: items.map((item) => (decline ? { ...item, reason: boxes.typed("reason") } : item)),
          },
          {
            onSuccess: () => {
              say(`${how} ${decline ? "declined" : "approved"}.`);
              close();
            },
          },
        )
      }
    >
      {decline ? (
        boxes.line("reason", "Reason, shown to the drivers", { required: true, most: 500 })
      ) : (
        <>
          <p>Paid on each driver's next statement.</p>
          <details>
            <summary>Drivers</summary>
            <ul className="parts">
              {names.map(({ id, name, seen }) => (
                <li key={id} className="split">
                  <span>{name}</span>
                  <span>{money(seen ?? 0)}</span>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </Sheet>
  );
}

function Undo({ award, about, close }: { award: Award; about: string; close: () => void }) {
  const { client } = useInstall().session;
  return (
    <Reason
      title={`Undo ${award.decision === "approved" ? "approval" : "decline"}: ${about}`}
      submit="Undo"
      done={`${about}: decision undone.`}
      change={(reason, idempotencyKey) => client.bonusAwards.undo(award.id, { reason }, { idempotencyKey })}
      close={close}
    />
  );
}

const ORDER: Record<Review["status"], number> = { changed: 0, to_review: 1, waiting: 2 };

function ReviewList({ today }: { today: string }) {
  const { client } = useInstall().session;
  const may = useCan();
  const query = useBonusReview();
  const [off, setOff] = useState<string[]>([]);
  const all = [...(query.data ?? [])].sort(
    (a, b) =>
      ORDER[a.status] - ORDER[b.status] ||
      a.to.localeCompare(b.to) ||
      a.programName.localeCompare(b.programName) ||
      a.driverName.localeCompare(b.driverName),
  );
  const open = toReview(all).slice(0, MOST);
  const chosen = open.filter((one) => !off.includes(idOf(one)));
  const decides = may("bonusAwards.decide");
  if (!query.isEnabled) return null;
  return (
    <Reading query={query} what="Bonuses to review">
      <section className="card list" aria-labelledby="to-review">
        <h2 id="to-review">
          {all.length
            ? `${all.length} bonus${all.length === 1 ? "" : "es"} to review`
            : "No bonuses to review"}
        </h2>
        {decides && toReview(all).length > MOST && (
          <p className="muted">The first {MOST} can be approved together, then the rest.</p>
        )}
        <ul>
          {all.map((one) => {
            const { driverId, driverName, programName, status, result, award } = one;
            const id = idOf(one);
            const span = spanSays(one, today);
            const about = ` ${driverName}, ${programName}, ${span}`;
            const amount = amountOf(one);
            const pick = decides && status === "to_review" && open.includes(one);
            return (
              <li key={id}>
                <div className="split">
                  <span className="picks">
                    {pick && (
                      <input
                        type="checkbox"
                        aria-label={`Include${about}`}
                        checked={!off.includes(id)}
                        onChange={(e) =>
                          setOff((was) => (e.target.checked ? was.filter((o) => o !== id) : [...was, id]))
                        }
                      />
                    )}
                    <strong>
                      <Link to={`/driver-pay/drivers/${driverId}`}>{driverName}</Link>
                    </strong>
                  </span>
                  <span className="amount">
                    {status === "changed" && award
                      ? `${money(award.amount)} → ${amount === null ? "unknown" : money(amount)}`
                      : amount === null
                        ? "Pending"
                        : money(amount)}
                  </span>
                </div>
                <p className="muted">
                  {programName}, {span}
                  {status === "waiting" && result?.waiting[0] && (
                    <span className="say tone-warn">
                      {" "}
                      {missingSays(result.waiting[0])}
                      {result.waiting.length > 1 && ` and ${result.waiting.length - 1} more`}
                    </span>
                  )}
                  {status === "changed" && (
                    <span className="say tone-warn">
                      {" "}
                      {award?.decision === "declined" ? "Declined" : "Approved"}, then a record changed
                    </span>
                  )}
                </p>
                <div className="folds">
                  {result && (
                    <details>
                      <summary>
                        Details<span className="hidden">{about}</span>
                      </summary>
                      <Workings result={result} today={today} />
                    </details>
                  )}
                  {decides && (
                    <div className="actions">
                      {status === "changed" && award ? (
                        <>
                          <Opens
                            about={about}
                            sheet={(close) => (
                              <Sure
                                title={`Keep the decision for ${driverName}, ${span}?`}
                                submit="Keep"
                                dismiss="Cancel"
                                words={`${money(award.amount)} stands.`}
                                done="Decision kept."
                                change={(idempotencyKey) =>
                                  client.bonusAwards.keep(award.id, { seen: amount }, { idempotencyKey })
                                }
                                reads={PAY}
                                close={close}
                              />
                            )}
                          >
                            Keep
                          </Opens>
                          <Opens
                            about={about}
                            sheet={(close) => <Undo award={award} about={about.trim()} close={close} />}
                          >
                            Undo
                          </Opens>
                        </>
                      ) : (
                        <>
                          <Opens
                            about={about}
                            sheet={(close) => (
                              <DecideOne one={one} span={span} decline={false} close={close} />
                            )}
                          >
                            {status === "waiting" ? "Enter amount" : "Edit amount"}
                          </Opens>
                          <Opens
                            about={about}
                            sheet={(close) => <DecideOne one={one} span={span} decline close={close} />}
                          >
                            Decline
                          </Opens>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {decides && open.length > 0 && (
          <div className="actions">
            {chosen.length ? (
              <>
                <Opens
                  main
                  sheet={(close) => (
                    <DecideMany chosen={chosen} today={today} decline={false} close={close} />
                  )}
                >
                  {`Approve chosen (${chosen.length})`}
                </Opens>
                <Opens sheet={(close) => <DecideMany chosen={chosen} today={today} decline close={close} />}>
                  {`Decline chosen (${chosen.length})`}
                </Opens>
              </>
            ) : (
              <span className="muted">None chosen.</span>
            )}
          </div>
        )}
      </section>
    </Reading>
  );
}

// ---- programs ----

function useNamesOf() {
  const fleets = useFleets().data;
  const { payees } = usePayees();
  const plans = usePayPlans().data;
  return {
    plan: (id: string) => plans?.find((one) => one.id === id)?.name ?? "Pay plan",
    fleet: (id: string) => fleets?.find((one) => one.id === id)?.name ?? "Fleet",
    driver: (id: string) => payees.find((one) => one.id === id)?.name ?? "Driver",
  };
}

const lasts = ({ startsOn, endsOn, status }: Program, today: string) =>
  [
    status === "upcoming" && `From ${dayFull(startsOn, today)}`,
    endsOn && `${status === "ended" ? "Ended" : "Until"} ${dayFull(endsOn, today)}`,
  ].filter(Boolean);

/** The programs, and what they came to that somebody has to decide. */
export function BonusesView() {
  const query = useBonusPrograms();
  const { today } = useFleetClock();
  const programs = [...(query.data ?? [])].sort(
    (a, b) => Number(a.status === "ended") - Number(b.status === "ended") || a.name.localeCompare(b.name),
  );
  if (query.data === null) return <NotFound />;
  return (
    <div className="today half">
      <div>
        <ReviewList today={today} />
      </div>
      <Reading query={query} what="Bonus programs">
        <section className="card list">
          <h2>Programs</h2>
          <ul>
            {programs.map((program) => (
              <li key={program.id}>
                <div className="split">
                  <strong>
                    <Link to={`/driver-pay/bonuses/${program.id}`}>{program.name}</Link>
                  </strong>
                  <span>{STATUS[program.status]}</span>
                </div>
                <p className="muted">
                  {[CATEGORIES[program.category], PERIODS[program.period], ...lasts(program, today)].join(
                    ", ",
                  )}
                </p>
              </li>
            ))}
          </ul>
          {!programs.length && (
            <p className="muted" role="status">
              None. Safety, on-time, fuel, sign-on and other bonuses.
            </p>
          )}
        </section>
      </Reading>
    </div>
  );
}

function RuleFacts({ lines }: { lines: [string, string][] }) {
  return (
    <dl className="facts">
      {lines.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function OneProgram({ program }: { program: Program }) {
  const { client } = useInstall().session;
  const may = useCan();
  const go = useNavigate();
  const names = useNamesOf();
  const { today } = useFleetClock();
  const { id, name, period, status, next, description } = program;
  useTitle(name);
  return (
    <>
      <header className="top">
        <div>
          <h1 className="record">{name}</h1>
          <p className="muted">
            {[STATUS[status], CATEGORIES[program.category], PERIODS[period], ...lasts(program, today)].join(
              ", ",
            )}
          </p>
        </div>
        <div className="actions">
          {may("bonusPrograms.update") && status !== "ended" && understood(rulesOf(next ?? program)) && (
            <Link className="button quiet" to={`/driver-pay/bonuses/${id}/edit`}>
              <Glyph>Edit</Glyph>
            </Link>
          )}
          {may("bonusPrograms.delete") && (
            <Opens
              sheet={(close) => (
                <Sure
                  title={`Delete ${name}?`}
                  submit="Delete"
                  dismiss="Cancel"
                  words="It can't be undone. Once a bonus was decided, set an end instead."
                  done={`${name} deleted.`}
                  change={(idempotencyKey) => client.bonusPrograms.delete(id, { idempotencyKey })}
                  after={() => go("/driver-pay/bonuses")}
                  reads={PAY}
                  close={close}
                />
              )}
            >
              Delete
            </Opens>
          )}
        </div>
      </header>
      <div className="trip">
        <div>{may("bonusPrograms.results") && <Results program={program} today={today} />}</div>
        <div>
          <section className="card">
            <h2>Rules</h2>
            {description && <p className="notes">{description}</p>}
            <RuleFacts lines={ruleLines(rulesOf(program), names)} />
            {period === "pay_period" && status === "running" && (
              <p className="muted">Each pay period keeps the rules it began with.</p>
            )}
          </section>
          {next && (
            <section className="card">
              <h2>
                {period === "pay_period" ? "Pay periods from" : "From"} {dayFull(next.from, today)}
              </h2>
              <RuleFacts lines={ruleLines(rulesOf(next), names)} />
            </section>
          )}
        </div>
      </div>
    </>
  );
}

const DECIDED = { approved: "Approved", declined: "Declined" };

function Results({ program, today }: { program: Program; today: string }) {
  const { client } = useInstall().session;
  const { params, set } = useAsked();
  const { id, period, startsOn, endsOn } = program;
  const spans = period === "pay_period" ? [] : spansOf({ ...program, period }, today);
  // The server's own choice is today's period, which an ended program has nothing in.
  const newest = endsOn && endsOn < today ? endsOn : later(startsOn, today);
  const on = params.get("on") || (spans[0]?.from ?? newest);
  const query = useQuery({
    queryKey: ["pay", "bonuses", "results", id, on],
    placeholderData: keepPreviousData,
    refetchInterval: useEvery(),
    queryFn: () => client.bonusPrograms.results(id, on ? { on } : {}),
  });
  const { data } = query;
  return (
    <Reading query={query} what="Results">
      {data && (
        <section className="card list">
          <div className="split">
            <h2>{data.over ? "Results" : "So far"}</h2>
            {spans.length > 1 ? (
              <label>
                <span className="hidden">Period</span>
                <select value={on} onChange={(e) => set("on", e.target.value)}>
                  {spans.map((span) => (
                    <option key={span.from} value={span.from}>
                      {spanSays(span, today)}
                    </option>
                  ))}
                </select>
              </label>
            ) : period === "pay_period" ? (
              // Each begins where the last one ended, as only the server knows.
              <span className="actions">
                <span className="muted">{spanSays(data, today)}</span>
                <span className="actions">
                  <button
                    type="button"
                    className="button quiet"
                    disabled={query.isPlaceholderData || data.from <= startsOn}
                    onClick={() => set("on", addDays(data.from, -1))}
                  >
                    <Glyph>Previous</Glyph>
                    <span className="hidden"> pay period</span>
                  </button>
                  <button
                    type="button"
                    className="button quiet"
                    disabled={query.isPlaceholderData || data.to >= newest}
                    onClick={() => set("on", addDays(data.to, 1))}
                  >
                    <Glyph>Next</Glyph>
                    <span className="hidden"> pay period</span>
                  </button>
                </span>
              </span>
            ) : (
              <span className="muted">{spanSays(data, today)}</span>
            )}
          </div>
          <ul>
            {data.items.map(({ driverId, driverName, key, result, award, ...span }) => (
              <li key={`${driverId} ${key}`}>
                <div className="split">
                  <strong>
                    <Link to={`/driver-pay/drivers/${driverId}`}>{driverName}</Link>
                  </strong>
                  <span className="amount">
                    {money(award ? award.amount : (result.amount ?? result.soFar))}
                  </span>
                </div>
                <p className="muted">
                  {[
                    (period === "event" || span.from !== data.from || span.to !== data.to) &&
                      spanSays(span, today),
                    award ? DECIDED[award.decision] : result.waiting[0] && missingSays(result.waiting[0]),
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  {result.musts
                    .filter((must) => missed(must, span.to < today && !result.waiting.length))
                    .map((must) => (
                      <span key={`${must.measure} ${must.days}`} className="say tone-bad">
                        {" "}
                        {goalSays(must.measure, must.goal, must.days)}:{" "}
                        {mustSays(must, cameTo(result, must.measure, must.days), true, today)}
                      </span>
                    ))}
                </p>
                <details>
                  <summary>
                    Details<span className="hidden"> {driverName}</span>
                  </summary>
                  <Workings result={result} today={today} running={span.to >= today} />
                </details>
              </li>
            ))}
          </ul>
          {!data.items.length && <p className="muted">No drivers.</p>}
        </section>
      )}
    </Reading>
  );
}

export function ProgramPage() {
  const { id = "" } = useParams();
  const query = useBonusPrograms();
  const program = query.data?.find((one) => one.id === id);
  // One just added is on the list only once that is read again.
  if (query.data && !program && query.isFetching)
    return (
      <p className="muted" role="status">
        Reading bonus program…
      </p>
    );
  if (query.data !== undefined && !program) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/driver-pay/bonuses">Bonuses</Link>
      </p>
      <Reading query={query} what="Bonus program">
        {program && <OneProgram key={id} program={program} />}
      </Reading>
    </>
  );
}

// ---- one driver ----

function Row(props: { title: string; about: ReactNode; amount: string; children?: ReactNode }) {
  return (
    <li>
      <div className="split">
        <strong>{props.title}</strong>
        <span className="amount">{props.amount}</span>
      </div>
      <p className="muted">{props.about}</p>
      {props.children}
    </li>
  );
}
type Current = Standing["current"][number];
const currentSays = ({ result, ...span }: Current, today: string) =>
  result.event && span.from > today
    ? `Due ${dayFull(result.event.day, today)}`
    : `${spanSays(span, today)}, so far`;

/** Where a driver stands, what the office still decides, and what it decided. A driver sees their own. */
export function DriverBonuses({ driver }: { driver: { id: string; name: string } }) {
  const may = useCan();
  const query = useDriverBonuses(driver.id);
  const { today } = useFleetClock();
  const { data } = query;
  if (!query.isEnabled || data === null) return null;
  // Nobody in a company without programs needs a card that says so.
  if (data && !data.current.length && !data.waiting.length && !data.decided.length) return null;
  return (
    <Reading query={query} what="Bonuses">
      {data && (
        <section className="card list">
          <h2>Bonuses</h2>
          <ul>
            {data.current.map((one) => (
              <Row
                key={`${one.program.id} ${one.key}`}
                title={one.program.name}
                about={currentSays(one, today)}
                amount={money(one.result.amount ?? one.result.soFar)}
              >
                {one.program.description && <p className="notes">{one.program.description}</p>}
                <Workings result={one.result} today={today} running />
              </Row>
            ))}
            {data.waiting.map((one) => (
              <Row
                key={`${one.program.id} ${one.key}`}
                title={one.program.name}
                about={`${spanSays(one, today)}, in review`}
                amount={one.result.amount === null ? "Pending" : money(one.result.amount)}
              >
                <details>
                  <summary>
                    Details
                    <span className="hidden">
                      {" "}
                      {one.program.name}, {spanSays(one, today)}
                    </span>
                  </summary>
                  <Workings result={one.result} today={today} />
                </details>
              </Row>
            ))}
          </ul>
          {data.decided.length > 0 && (
            <details>
              <summary>Decided ({data.decided.length})</summary>
              <ul>
                {data.decided.map((one) => (
                  <Row
                    key={one.id}
                    title={one.programName}
                    about={
                      <>
                        {spanSays(one, today)}, {one.decision === "approved" ? "approved" : "declined"}
                        {one.settledOn && (
                          <>
                            , paid on{" "}
                            <Link to={`/driver-pay/statements/${one.settledOn.id}`}>
                              {one.settledOn.number ?? "a statement"}
                            </Link>
                          </>
                        )}
                        {one.reason && `. ${one.reason}`}
                      </>
                    }
                    amount={money(one.amount)}
                  >
                    {may("bonusAwards.undo") && !one.settledOn && (
                      <div className="actions">
                        <Opens
                          about={` ${one.programName}, ${spanSays(one, today)}`}
                          sheet={(close) => (
                            <Undo
                              award={one}
                              about={`${driver.name}, ${one.programName}, ${spanSays(one, today)}`}
                              close={close}
                            />
                          )}
                        >
                          Undo
                        </Opens>
                      </div>
                    )}
                  </Row>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
    </Reading>
  );
}
