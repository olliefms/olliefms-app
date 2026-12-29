import type { Body } from "@olliefms/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { NotFound, useInstall, useOnline, useTitle } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { useFleets } from "../fleet/groups.js";
import { CLASSED, works } from "../fleet/model.js";
import { money } from "../loads/model.js";
import { openedOn } from "../save.js";
import { addDays, later } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { useEveryDriver } from "../ui/units.js";
import {
  ALL_CLASSED,
  asked,
  BASES,
  type Basis,
  byCalendar,
  CATEGORIES,
  type Calendar,
  draftOf,
  EVENTS,
  type EventRule,
  lacks,
  MEASURES,
  type Measure,
  measuredIn,
  missingSays,
  NEW_RULES,
  nextKey,
  PERIODS,
  type Period,
  type Program,
  periodOf,
  RECORDED,
  type RulesDraft,
  rulesFrom,
  rulesOf,
  SHORTEST,
  type StepRow,
  spanSays,
  understood,
} from "./bonuses.js";
import { useBonusPrograms, usePayPlans, usePaySave } from "./queries.js";

/** What a new program starts from: the commonest one. */
const FIRST = () => ({
  ...draftOf(NEW_RULES),
  musts: [{ key: nextKey(), measure: "preventable_accidents" as const, goal: "0", days: "" }],
});

function Count(props: {
  label: string;
  value: string;
  set: (value: string) => void;
  min?: number;
  max?: number;
  step?: number;
  optional?: boolean;
  blank?: string;
  /** Tells boxes of the same name apart for somebody who hears them. */
  about?: string;
}) {
  const { label, value, set, min = 0, max = 1_000_000, step = 1, optional, blank, about } = props;
  return (
    <label className="field">
      <span>
        {label}
        {about && <span className="hidden">, {about}</span>}
      </span>
      <input
        type="number"
        inputMode="decimal"
        required={!optional}
        min={min}
        max={max}
        step={step}
        placeholder={blank}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
function Choose<T extends string>(props: {
  label: string;
  value: T;
  options: [T, string][];
  set: (value: T) => void;
}) {
  return (
    <label className="field">
      {props.label}
      <select value={props.value} onChange={(e) => props.set(e.target.value as T)}>
        {props.options.map(([value, words]) => (
          <option key={value} value={value}>
            {words}
          </option>
        ))}
      </select>
    </label>
  );
}
/** One line of a list that can be taken out; the button that adds one is where to go on from. */
function Line({ about, out, children }: { about: string; out: () => void; children: ReactNode }) {
  return (
    <div className="rule">
      {children}
      <button
        type="button"
        className="button quiet"
        onClick={(e) => {
          const card = e.currentTarget.closest("fieldset.card");
          out();
          setTimeout(() => card?.querySelector<HTMLElement>(":scope > .button")?.focus());
        }}
      >
        <Glyph>Remove</Glyph>
        <span className="hidden"> {about}</span>
      </button>
    </div>
  );
}
function More({ children, act }: { children: string; act: () => void }) {
  return (
    <button type="button" className="button quiet" onClick={act}>
      {children}
    </button>
  );
}

const measures = Object.entries(MEASURES).map(([value, { label }]): [Measure, string] => [
  value as Measure,
  label,
]);
const bases = Object.entries(BASES) as [Basis, string][];
/** "Goal, % or more": which way it counts is part of the label. */
const goalLabel = (measure: Measure) => {
  const { unit, most } = MEASURES[measure];
  return `Goal${unit && `, ${unit}`} (${most ? "at most" : "at least"})`;
};
const goalMost = (measure: Measure) =>
  MEASURES[measure].unit === "%" || measure === "safety_score" ? 100 : 1_000_000;
const rateBox = (basis: Basis) => ({
  min: basis === "per_mile" ? 0.0001 : 0.01,
  max: basis === "per_mile" ? 1 : basis === "percent" ? 100 : 100_000,
  step: basis === "amount" ? 0.01 : 0.0001,
});

type SetRules = (change: (was: RulesDraft) => Partial<RulesDraft>) => void;

function Who({ draft, set }: { draft: RulesDraft; set: SetRules }) {
  const allFleets = useFleets().data ?? [];
  const fleets = allFleets.filter(({ id, archived }) => !archived || draft.fleets.includes(id));
  const unseen = draft.fleets.filter((id) => !allFleets.some((one) => one.id === id)).length;
  const chosenPlans = draft.payPlanIds ?? [];
  const plans = (usePayPlans().data ?? []).filter(
    ({ id, archived }) => !archived || chosenPlans.includes(id),
  );
  const drivers = useEveryDriver();
  const { today } = useFleetClock();
  const [q, setQ] = useState("");
  const turn = <T,>(all: T[], one: T, on: boolean) => [...all.filter((o) => o !== one), ...(on ? [one] : [])];
  const chosen = draft.drivers;
  const shown = (drivers.data ?? [])
    .filter((driver) => works(driver, today) || chosen?.includes(driver.id))
    .filter(({ name }) => name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <fieldset className="card">
      <legend>Drivers</legend>
      <div className="ticks many">
        {ALL_CLASSED.map((one) => (
          <label key={one}>
            <input
              type="checkbox"
              checked={draft.classifications.includes(one)}
              onChange={(e) =>
                set((was) => ({ classifications: turn(was.classifications, one, e.target.checked) }))
              }
            />
            {CLASSED[one]}
          </label>
        ))}
      </div>
      {fleets.length > 0 && (
        <fieldset className="ticks many">
          <legend>Limit to fleets</legend>
          {fleets.map(({ id, name, archived }) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={draft.fleets.includes(id)}
                onChange={(e) => set((was) => ({ fleets: turn(was.fleets, id, e.target.checked) }))}
              />
              {name}
              {archived && " (archived)"}
            </label>
          ))}
        </fieldset>
      )}
      {plans.length > 0 && (
        <fieldset className="ticks many">
          <legend>Limit to pay plans</legend>
          {plans.map(({ id, name, archived }) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={chosenPlans.includes(id)}
                onChange={(e) =>
                  set((was) => ({ payPlanIds: turn(was.payPlanIds ?? [], id, e.target.checked) }))
                }
              />
              {name}
              {archived && " (archived)"}
            </label>
          ))}
        </fieldset>
      )}
      {unseen > 0 && (
        <p className="muted">
          Limited to {unseen} {fleets.length > 0 && "other "}
          {unseen === 1 ? "fleet" : "fleets"} you can't see.
        </p>
      )}
      <div className="pair">
        {(drivers.isEnabled || chosen) && (
          <Choose
            label="Chosen by name"
            value={chosen ? "some" : "all"}
            options={[
              ["all", "No, everyone above"],
              ["some", "Yes, only some"],
            ]}
            set={(value) => set(() => ({ drivers: value === "some" ? (chosen ?? []) : null }))}
          />
        )}
        <Count
          label="Days employed, at least"
          min={1}
          max={3660}
          optional
          blank="Any"
          value={draft.minDaysEmployed}
          set={(minDaysEmployed) => set(() => ({ minDaysEmployed }))}
        />
      </div>
      {chosen && (
        <>
          <label className="field">
            Search drivers
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            />
          </label>
          <fieldset className="ticks many">
            <legend>{chosen.length} chosen</legend>
            {shown.map(({ id, name, archived }) => (
              <label key={id}>
                <input
                  type="checkbox"
                  checked={chosen.includes(id)}
                  onChange={(e) => set((was) => ({ drivers: turn(was.drivers ?? [], id, e.target.checked) }))}
                />
                {name}
                {archived && " (archived)"}
              </label>
            ))}
          </fieldset>
        </>
      )}
    </fieldset>
  );
}

const swap = <T extends { key: number }>(all: T[], key: number, change: Partial<T>): T[] =>
  all.map((one) => (one.key === key ? { ...one, ...change } : one));
const without = <T extends { key: number }>(all: T[], key: number): T[] =>
  all.filter((one) => one.key !== key);

function Goals({ period, draft, set }: { period: Period; draft: RulesDraft; set: SetRules }) {
  const { musts, extras, basis } = draft;
  // The server takes each measure once among the requirements, and once among the extras.
  const free = (used: { measure: Measure }[], own?: Measure) =>
    measures.filter(
      ([one]) => one === own || (measuredIn(one, period) && !used.some(({ measure }) => measure === one)),
    );
  const first = (used: { measure: Measure }[]) => free(used)[0]?.[0] ?? "miles";
  // What the safety record counts can be required again over other days: none in 90, one in 365.
  const required = (own?: Measure) =>
    measures.filter(([one]) => RECORDED.has(one) || free(musts, own).some(([other]) => other === one));
  return (
    <>
      <fieldset className="card">
        <legend>Required</legend>
        <p className="muted">Miss one and nothing is paid.</p>
        {musts.map((must) => (
          <Line
            key={must.key}
            about={MEASURES[must.measure].label}
            out={() => set((was) => ({ musts: without(was.musts, must.key) }))}
          >
            <Choose
              label="Measure"
              value={must.measure}
              options={required(must.measure)}
              set={(measure) => set((was) => ({ musts: swap(was.musts, must.key, { measure }) }))}
            />
            <Count
              label={goalLabel(must.measure)}
              step={0.01}
              max={goalMost(must.measure)}
              value={must.goal}
              set={(goal) => set((was) => ({ musts: swap(was.musts, must.key, { goal }) }))}
            />
            {RECORDED.has(must.measure) && (
              <Count
                label="Look back, days"
                min={period === "event" ? 1 : SHORTEST[period]}
                max={1096}
                optional
                blank="This period"
                value={must.days}
                set={(days) => set((was) => ({ musts: swap(was.musts, must.key, { days }) }))}
              />
            )}
          </Line>
        ))}
        {musts.length < 20 && (
          <More
            act={() =>
              set((was) => ({
                musts: [...was.musts, { key: nextKey(), measure: first(was.musts), goal: "", days: "" }],
              }))
            }
          >
            Add requirement
          </More>
        )}
      </fieldset>
      <fieldset className="card">
        <legend>Pays</legend>
        <div className="pair">
          <Choose
            label="Base"
            value={basis}
            options={[["", "None, extras only"], ...bases]}
            set={(basis) => set(() => ({ basis }))}
          />
          {basis && (
            <Count
              label={`Rate, ${BASES[basis]}`}
              {...rateBox(basis)}
              value={draft.rate}
              set={(rate) => set(() => ({ rate }))}
            />
          )}
        </div>
        {extras.map((extra) => {
          const { key, measure, steps } = extra;
          const change = (more: Partial<typeof extra>) =>
            set((was) => ({ extras: swap(was.extras, key, more) }));
          return (
            <fieldset key={key}>
              <legend>Extra: {MEASURES[measure].label}</legend>
              <Line
                about={`extra for ${MEASURES[measure].label}`}
                out={() => set((was) => ({ extras: without(was.extras, key) }))}
              >
                <Choose
                  label="Measure"
                  value={measure}
                  options={free(extras, measure)}
                  set={(measure) => change({ measure })}
                />
                <Choose
                  label="Paid as"
                  value={extra.basis}
                  options={bases}
                  set={(basis) => change({ basis })}
                />
              </Line>
              {steps.map((step, i) => (
                <Line
                  key={step.key}
                  about={`step ${i + 1}`}
                  out={() =>
                    steps.length > 1
                      ? change({ steps: without(steps, step.key) })
                      : set((was) => ({ extras: without(was.extras, key) }))
                  }
                >
                  <Count
                    label={goalLabel(measure)}
                    about={`step ${i + 1}`}
                    step={0.01}
                    max={goalMost(measure)}
                    value={step.goal}
                    set={(goal) => change({ steps: swap(steps, step.key, { goal }) })}
                  />
                  <Count
                    label={`Rate, ${BASES[extra.basis]}`}
                    about={`step ${i + 1}`}
                    {...rateBox(extra.basis)}
                    value={step.rate}
                    set={(rate) => change({ steps: swap(steps, step.key, { rate }) })}
                  />
                </Line>
              ))}
              {steps.length < 10 && (
                <More act={() => change({ steps: [...steps, { key: nextKey(), goal: "", rate: "" }] })}>
                  Add step
                </More>
              )}
            </fieldset>
          );
        })}
        {free(extras).length > 0 && (
          <More
            act={() =>
              set((was) => ({
                extras: [
                  ...was.extras,
                  {
                    key: nextKey(),
                    measure: first(was.extras),
                    basis: was.basis || "amount",
                    steps: [{ key: nextKey(), goal: "", rate: "" }],
                  },
                ],
              }))
            }
          >
            Add extra
          </More>
        )}
        {/* A browser can't point at a wrong box in there while it is folded. */}
        <details
          onInvalidCapture={(e) => {
            e.currentTarget.open = true;
          }}
        >
          <summary>Limits</summary>
          <div className="pair">
            <Count
              label="Most per period, $"
              min={0.01}
              max={100_000}
              step={0.01}
              optional
              blank="No limit"
              value={draft.maxAmount}
              set={(maxAmount) => set(() => ({ maxAmount }))}
            />
            <Count
              label="Grace period, minutes"
              max={1440}
              optional
              blank={String(NEW_RULES.graceMinutes)}
              value={draft.graceMinutes}
              set={(graceMinutes) => set(() => ({ graceMinutes }))}
            />
            <Count
              label="Paperwork due, hours"
              min={1}
              max={720}
              optional
              blank={String(NEW_RULES.paperworkHours)}
              value={draft.paperworkHours}
              set={(paperworkHours) => set(() => ({ paperworkHours }))}
            />
          </div>
        </details>
      </fieldset>
    </>
  );
}

function EventPay({ draft, set }: { draft: RulesDraft; set: SetRules }) {
  const { on, parts } = draft;
  const levels = on === "clean_inspection";
  const part = (step: StepRow) => (
    <Line
      key={step.key}
      about={levels ? `level ${step.goal}` : `installment after ${step.goal} days`}
      out={() => set((was) => ({ parts: without(was.parts, step.key) }))}
    >
      <Count
        label={levels ? "Inspection level" : "Days after hire date"}
        min={levels ? 1 : 0}
        max={levels ? 8 : 3660}
        value={step.goal}
        set={(goal) => set((was) => ({ parts: swap(was.parts, step.key, { goal }) }))}
      />
      <Count
        label="Amount, $"
        min={0.01}
        max={100_000}
        step={0.01}
        value={step.rate}
        set={(rate) => set((was) => ({ parts: swap(was.parts, step.key, { rate }) }))}
      />
    </Line>
  );
  const adds = (
    <More act={() => set((was) => ({ parts: [...was.parts, { key: nextKey(), goal: "", rate: "" }] }))}>
      {levels ? "Add level" : "Add installment"}
    </More>
  );
  return (
    <fieldset className="card">
      <legend>Pays</legend>
      <div className="pair">
        <Choose
          label="For"
          value={on}
          options={Object.entries(EVENTS) as [EventRule["on"], string][]}
          set={(on) =>
            set(() => ({
              on,
              parts: on === "hired" || on === "referral" ? [{ key: nextKey(), goal: "90", rate: "" }] : [],
            }))
          }
        />
        {(levels || on === "anniversary") && (
          <Count
            label="Amount, $"
            min={0.01}
            max={100_000}
            step={0.01}
            value={draft.amount}
            set={(amount) => set(() => ({ amount }))}
          />
        )}
      </div>
      {on === "anniversary" && (
        <div className="ticks">
          <label>
            <input
              type="checkbox"
              checked={draft.perYear}
              onChange={(e) => set(() => ({ perYear: e.target.checked }))}
            />
            Times the years worked
          </label>
        </div>
      )}
      {on !== "anniversary" && (
        <>
          {parts.map(part)}
          {parts.length < (levels ? 8 : 24) && adds}
        </>
      )}
      {on !== "clean_inspection" && <p className="muted">Drivers without a hire date are left out.</p>}
    </fieldset>
  );
}

/** What the rules would have paid lately. */
function Tried({ period, draft }: { period: Period; draft: RulesDraft }) {
  const { client } = useInstall().session;
  const online = useOnline();
  const { today } = useFleetClock();
  const [shown, setShown] = useState<string>();
  const calendar = byCalendar(period);
  const from = calendar
    ? periodOf(period, today, { month: -3, quarter: -2, year: -1 }[period]).from
    : addDays(today, period === "event" ? -365 : -62);
  const to = calendar ? periodOf(period, today, -1).to : period === "event" ? today : addDays(today, -1);
  const lack = lacks(draft, period);
  const now = JSON.stringify([period, rulesFrom(draft, period)]);
  const trial = useMutation({
    mutationFn: (body: Body<"bonusPrograms.preview">) => client.bonusPrograms.preview(body),
  });
  const { data } = trial;
  // The pay period that still runs says little yet.
  const over = (data?.periods ?? []).filter((one) => period !== "pay_period" || one.to < today);
  const total = over.reduce((sum, one) => sum + Math.round(one.total * 100), 0) / 100;
  const waiting = over.flatMap(({ items }) => items).filter(({ result }) => result.amount === null).length;
  const stale = shown !== now;
  return (
    <section className="card">
      <div className="split">
        <h2>Try it on {period === "pay_period" ? "past pay periods" : spanSays({ from, to }, today)}</h2>
        <button
          type="button"
          className="button quiet"
          disabled={!online || trial.isPending || !!lack}
          onClick={(e) => {
            // The rules' own boxes have to be right first, and say themselves what isn't.
            const boxes = [...(e.currentTarget.form?.querySelectorAll("input") ?? [])];
            const wrong = boxes.find((box) => !box.closest(".program") && !box.checkValidity());
            if (wrong) return void wrong.reportValidity();
            setShown(now);
            trial.mutate({ period, rules: asked(rulesFrom(draft, period)), from, to });
          }}
        >
          {trial.isPending ? "Working…" : data ? "Try again" : "Try"}
        </button>
      </div>
      {trial.error && !stale && (
        <p className="problem" role="alert">
          {trial.error.message}
        </p>
      )}
      {!data || trial.error ? (
        <p className="muted">Who would have earned what. Nothing is saved.</p>
      ) : (
        <div role="status">
          {stale && <p className="old">The rules have changed since.</p>}
          <p>
            <strong>{money(total)}</strong>
            {waiting > 0 && `, ${waiting} left out for missing records`}
          </p>
          {!over.length && <p className="muted">No finished period.</p>}
          {over.map((one) => (
            <details key={`${one.from} ${one.to}`}>
              <summary>
                {spanSays(one, today)}: {money(one.total)}
              </summary>
              <ul className="parts">
                {one.items.map(({ driverId, driverName, key, result }) => (
                  <li key={`${driverId} ${key}`} className="split">
                    <span>{driverName}</span>
                    <span>
                      {result.amount === null
                        ? (result.waiting[0] && missingSays(result.waiting[0])) || "Pending"
                        : money(result.amount)}
                    </span>
                  </li>
                ))}
                {!one.items.length && <li className="muted">Nobody.</li>}
              </ul>
            </details>
          ))}
        </div>
      )}
    </section>
  );
}

/** The periods a program can begin with, and the last days it can end on. */
const starts = (period: Calendar, today: string) => {
  const back = { month: 12, quarter: 4, year: 1 }[period];
  const ahead = { month: 6, quarter: 3, year: 1 }[period];
  return Array.from({ length: back + ahead + 1 }, (_, i) => periodOf(period, today, i - back)).filter(
    ({ from }) => from >= addDays(today, -400),
  );
};
const ends = (period: Calendar, from: string) =>
  Array.from({ length: { month: 24, quarter: 12, year: 5 }[period] }, (_, i) => periodOf(period, from, i));

function Form({ program: given }: { program?: Program }) {
  const [program] = useState(given);
  const { client } = useInstall().session;
  const queries = useQueryClient();
  const go = useNavigate();
  const online = useOnline();
  const may = useCan();
  const { today } = useFleetClock();
  const [wasRules] = useState(() => program && rulesOf(program.next ?? program));
  const [period, setPeriod] = useState<Period>(program?.period ?? "quarter");
  const [draft, setDraft] = useState<RulesDraft>(() => (wasRules ? draftOf(wasRules) : FIRST()));
  const [first] = useState(() => wasRules && JSON.stringify(rulesFrom(draftOf(wasRules), period)));
  const set: SetRules = (change) => setDraft((was) => ({ ...was, ...change(was) }));
  const boxes = useBoxes({
    name: program?.name ?? "",
    category: program?.category ?? "safety",
    description: program?.description ?? "",
    startsOn: program?.startsOn ?? periodOf("quarter", today, 1).from,
    endsOn: program?.endsOn ?? "",
  });
  const { typed, changed, now } = boxes;
  const title = program ? `Edit ${program.name}` : "New bonus program";
  useTitle(title);
  const [guard] = useState(() => openedOn("bonus program"));
  const save = usePaySave(async (body: Body<"bonusPrograms.update">, idempotencyKey) => {
    if (!program)
      return client.bonusPrograms.create(body as Body<"bonusPrograms.create">, { idempotencyKey });
    await guard(
      idempotencyKey,
      async () => (await client.bonusPrograms.get(program.id)).updatedAt !== program.updatedAt,
    );
    return client.bonusPrograms.update(program.id, body, { idempotencyKey });
  });
  const back = program ? `/driver-pay/bonuses/${program.id}` : "/driver-pay/bonuses";
  const lack = lacks(draft, period);
  const begun = !!program && program.startsOn <= today;
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (lack) return;
    const rules = rulesFrom(draft, period);
    const head = {
      name: typed("name"),
      category: typed("category") as Program["category"],
      description: typed("description") || null,
      endsOn: typed("endsOn") || null,
    };
    const body: Body<"bonusPrograms.update"> = program
      ? {
          ...Object.fromEntries(Object.entries(head).filter(([name]) => changed(name))),
          ...(JSON.stringify(rules) !== first ? { rules: asked(rules) } : {}),
        }
      : ({
          ...head,
          period,
          startsOn: typed("startsOn"),
          rules: asked(rules),
        } as Body<"bonusPrograms.update">);
    if (program && !Object.keys(body).length) return go(back);
    save.mutate(body, {
      onSuccess: (saved) => {
        const { id, name } = saved;
        queries.setQueryData<Program[] | null>(
          ["pay", "bonuses", "programs"],
          (was) => was && [...was.filter((one) => one.id !== id), saved],
        );
        say(`${name} ${program ? "saved" : "added"}.`);
        go(`/driver-pay/bonuses/${id}`);
      },
    });
  };
  const from = typed("startsOn");
  const last = typed("endsOn");
  const stops = byCalendar(period) ? ends(period, later(from, today)).filter(({ to }) => to !== last) : [];
  return (
    <>
      <h1>{title}</h1>
      {program && (
        <p className="muted">
          {begun
            ? `Changed rules count from ${period === "event" ? "tomorrow" : `the next ${period.replace("_", " ")}`}.`
            : "Changes count from the start."}
        </p>
      )}
      <form className="form" onSubmit={send}>
        <fieldset className="card program">
          <legend>Program</legend>
          <div className="pair">
            {boxes.line("name", "Name", { required: true, most: 80 })}
            {boxes.choice("category", "Type", CATEGORIES)}
            {!program && (
              <Choose
                label="Period"
                value={period}
                options={Object.entries(PERIODS) as [Period, string][]}
                set={(next) => {
                  setPeriod(next);
                  boxes.set("startsOn", byCalendar(next) ? periodOf(next, today, 1).from : today);
                  boxes.set("endsOn", "");
                }}
              />
            )}
            {!program &&
              (!byCalendar(period) ? (
                boxes.day("startsOn", "From", { required: true, min: addDays(today, -400) })
              ) : (
                <Choose
                  label="From"
                  value={from}
                  options={starts(period, today).map((one) => [one.from, spanSays(one, today)])}
                  set={(value) => {
                    boxes.set("startsOn", value);
                    if (last && last < value) boxes.set("endsOn", "");
                  }}
                />
              ))}
            {!byCalendar(period) ? (
              boxes.day("endsOn", "Last day (blank: none)", {
                ...(last === program?.endsOn ? {} : { min: later(from, today) }),
              })
            ) : (
              <Choose
                label="Until"
                value={now.endsOn ?? ""}
                options={[
                  ["", "No end"],
                  ...(last
                    ? [[last, `End of ${spanSays(periodOf(period, last), today)}`] as [string, string]]
                    : []),
                  ...stops.map((one): [string, string] => [one.to, `End of ${spanSays(one, today)}`]),
                ]}
                set={(value) => boxes.set("endsOn", value)}
              />
            )}
          </div>
          {period === "pay_period" && (
            <p className="muted">
              By each driver's pay schedule. A period cut short by these dates pays its share of set amounts.
            </p>
          )}
          <label className="field">
            Description for drivers
            <textarea
              rows={2}
              maxLength={2000}
              value={now.description ?? ""}
              onChange={(e) => boxes.set("description", e.target.value)}
            />
          </label>
        </fieldset>
        {period === "event" ? (
          <EventPay draft={draft} set={set} />
        ) : (
          <Goals period={period} draft={draft} set={set} />
        )}
        <Who draft={draft} set={set} />
        {may("bonusPrograms.preview") && <Tried key={period} period={period} draft={draft} />}
        {lack && <p className="old">{lack}</p>}
        {save.error && (
          <p className="problem" role="alert">
            {save.error.message}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={save.isPending || !online || !!lack}>
            {save.isPending ? "Saving…" : program ? "Save changes" : "Add program"}
          </button>
          <button type="button" className="button quiet" onClick={() => go(back)}>
            Cancel
          </button>
        </div>
      </form>
    </>
  );
}

export function BonusFormPage() {
  const { id } = useParams();
  const may = useCan();
  const query = useBonusPrograms();
  const { waits } = useFleetClock();
  const program = query.data?.find((one) => one.id === id);
  if (!may(id ? "bonusPrograms.update" : "bonusPrograms.create") || query.data === null) return <NotFound />;
  if (query.data && id && !program) return <NotFound />;
  if (program && !understood(rulesOf(program.next ?? program)))
    return <p className="problem">This program has rules this version of the app can't edit.</p>;
  return (
    <>
      <p>
        <Link to="/driver-pay/bonuses">Bonuses</Link>
      </p>
      <Reading query={query} what="Bonus programs">
        {/* A program starts and ends by the company's day. */}
        {!waits && <Form key={id ?? "new"} {...(program ? { program } : {})} />}
      </Reading>
    </>
  );
}
