import { useState } from "react";
import { Link } from "react-router";
import { useInstall } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import type { Driver } from "../fleet/model.js";
import { openedOn } from "../save.js";
import { addDays, dayFull, dayOf } from "../time.js";
import { useCan, useNow, useTrip } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import {
  countsSay,
  LATER,
  MISSED,
  type Minimum,
  type MinimumTerms,
  minimumBody,
  minimumDraft,
  minimumSays,
  missingMileSays,
  PER,
  valueSays,
} from "./minimumPay.js";
import type { Statement } from "./model.js";
import {
  type MinimumLevel,
  readMinimum,
  useDriverPay,
  useMinimum,
  usePayPlans,
  usePaySave,
} from "./queries.js";

function Facts({ terms: { own, effective: now }, company }: { terms: MinimumTerms; company: boolean }) {
  const today = dayOf(useNow());
  return (
    <dl className="facts">
      <div>
        <dt>Minimum</dt>
        <dd>
          {minimumSays(now)}
          {!company && !own && " (default)"}
        </dd>
      </div>
      {now && now.basis !== "none" && (
        <>
          {now.basis === "miles" && (
            <div>
              <dt>Per missing mile</dt>
              <dd>{missingMileSays(now)}</dd>
            </div>
          )}
          <div>
            <dt>Counts toward it</dt>
            <dd>{countsSay(now)}</dd>
          </div>
          <div>
            <dt>Days per week</dt>
            <dd>{now.daysPerWeek}</dd>
          </div>
          <div>
            <dt>Days missed</dt>
            <dd>{MISSED[now.whenMissed]}</dd>
          </div>
          <div>
            <dt>Trip paid later</dt>
            <dd>{LATER[`${now.creditsLaterTrips}`]}</dd>
          </div>
          <div>
            <dt>Periods from</dt>
            <dd>{dayFull(now.startsOn, today)}</dd>
          </div>
        </>
      )}
    </dl>
  );
}

function TermsForm(props: {
  level: MinimumLevel;
  /** Whose it is, where not the company's. */
  name?: string;
  terms: MinimumTerms;
  /** What a driver or a plan without terms of its own has. */
  otherwise?: string | undefined;
  /** The company's terms, which one left out so far starts from. */
  above?: Minimum | null | undefined;
  close: () => void;
}) {
  const { level, name, otherwise, above, close } = props;
  const { client } = useInstall().session;
  const company = level.kind === "company";
  const [given] = useState(props.terms);
  const [draft] = useState(() => (terms: MinimumTerms) => minimumDraft(terms, company, above));
  const boxes = useBoxes(draft(given));
  const { was, now, set, typed, choice } = boxes;
  const [guard] = useState(() => openedOn("minimum pay"));
  const save = usePaySave(async (body: ReturnType<typeof minimumBody>, idempotencyKey) => {
    await guard(
      idempotencyKey,
      async () => JSON.stringify(draft(await readMinimum(client, level))) !== JSON.stringify(was),
    );
    const key = { idempotencyKey };
    if (company)
      return body ? client.settings.minimumPay.put(body, key) : client.settings.minimumPay.delete(key);
    const { minimumPay } = level.kind === "plan" ? client.payPlans : client.drivers;
    return body ? minimumPay.put(level.id, body, key) : minimumPay.delete(level.id, key);
  });
  const { effective } = given;
  const on = !!effective && effective.basis !== "none";
  const basis = typed("basis");
  const some = basis === "pay" || basis === "miles";
  const { today } = useFleetClock();
  // Five weeks back at most, and never later than one that already counts: drafts would lose what they have.
  const oldest = addDays(today, -35);
  const latest = on && effective.startsOn <= today ? effective.startsOn : undefined;
  const number = (name: string, label: string, more: { max: number; step: number; blank?: string }) => (
    <label className="field">
      {label}
      <input
        type="number"
        inputMode="decimal"
        required={!more.blank}
        min={more.step}
        max={more.max}
        step={more.step}
        placeholder={more.blank ?? ""}
        value={now[name] ?? ""}
        onChange={(e) => set(name, e.target.value)}
      />
    </label>
  );
  const tick = (name: string, label: string) => (
    <label>
      <input
        type="checkbox"
        checked={now[name] === "true"}
        onChange={(e) => set(name, String(e.target.checked))}
      />
      {label}
    </label>
  );
  return (
    <Sheet
      title={name ? `Minimum pay: ${name}` : "Company minimum pay"}
      submit="Save changes"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(minimumBody(was, now, company), {
          onSuccess: () => {
            say(name ? `Minimum pay saved for ${name}.` : "Minimum pay saved.");
            close();
          },
        })
      }
    >
      <p className="muted">
        {on ? "Applies to every statement not yet approved." : "Applies to new pay periods."}
        {level.kind !== "driver" && " Company drivers only."}
      </p>
      {choice("basis", "Minimum", {
        ...(!company ? { "": otherwise ? `Default: ${otherwise}` : "Default" } : {}),
        none: "None",
        pay: "Dollars",
        miles: "Miles",
      })}
      {some && (
        <>
          <div className="pair">
            {basis === "pay"
              ? number("amount", "At least, $", { max: 100_000, step: 0.01 })
              : number("miles", "At least, miles", { max: 50_000, step: 1 })}
            {choice("per", "Per", PER)}
            {basis === "miles" &&
              number("ratePerMile", "Per missing mile, $", {
                max: 100,
                step: 0.0001,
                blank: "Default: driver's loaded rate",
              })}
            {!(latest && latest <= oldest) && (
              <label className="field">
                Pay periods starting from{!on && " (blank: today)"}
                <input
                  type="date"
                  required={on}
                  min={typed("startsOn") === was.startsOn ? undefined : oldest}
                  max={latest}
                  value={now.startsOn}
                  onChange={(e) => set("startsOn", e.target.value)}
                />
              </label>
            )}
          </div>
          <details>
            <summary>More</summary>
            <div className="pair">
              {choice(
                "daysPerWeek",
                "Days per week",
                Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [n, String(n)])),
              )}
              {choice("whenMissed", "Days missed", MISSED)}
            </div>
            {choice("creditsLaterTrips", "Trip paid later", LATER)}
            {basis === "miles" ? (
              tick("countsEmptyMiles", "Empty miles count")
            ) : (
              <>
                {tick("countsStopPay", "Extra stop and detention pay count")}
                {tick("countsOtherPay", "Other pay counts (layover, breakdown)")}
                {tick("countsBonuses", "Bonuses count")}
              </>
            )}
          </details>
        </>
      )}
    </Sheet>
  );
}

const COMPANY_MINIMUM: MinimumLevel = { kind: "company", id: "" };
/** The least the company's drivers are paid. */
export function CompanyMinimum() {
  const may = useCan();
  const query = useMinimum(COMPANY_MINIMUM);
  // Left out where the server has none, or this person may not see rates.
  if (!query.isEnabled || query.data === null) return null;
  return (
    <Reading query={query} what="Minimum pay">
      {query.data && (
        <section className="card">
          <h2>Company minimum pay</h2>
          <Facts terms={query.data} company />
          {may("settings.minimumPay.put") && (
            <div className="actions">
              <Opens
                about=" of company minimum pay"
                sheet={(close) =>
                  query.data && <TermsForm level={COMPANY_MINIMUM} terms={query.data} close={close} />
                }
              >
                Edit
              </Opens>
            </div>
          )}
        </section>
      )}
    </Reading>
  );
}

/** The minimum of a plan or a driver, over the one that counts without theirs. */
function MinimumCard(props: {
  level: MinimumLevel;
  name: string;
  /** Null: nothing counts without one of their own. */
  above: MinimumLevel | null | undefined;
  /** Where terms of their own start from, though nothing counts without them. */
  start?: MinimumLevel;
}) {
  const { level, name, above, start } = props;
  const may = useCan();
  const query = useMinimum(level);
  const under = useMinimum(above ?? start ?? COMPANY_MINIMUM, !!(above ?? start));
  // The one above may not have been readable, and then nobody can say what it is.
  const counts = query.data?.own ? (above === null ? null : under.data?.effective) : query.data?.effective;
  const defaultSays = counts === undefined ? undefined : minimumSays(counts).toLowerCase();
  const writes = may(level.kind === "plan" ? "payPlans.minimumPay.put" : "drivers.minimumPay.put");
  if (!query.isEnabled || query.data === null) return null;
  return (
    <Reading query={query} what="Minimum pay">
      {query.data && (
        <section className="card">
          <h2>Minimum pay</h2>
          <Facts terms={query.data} company={false} />
          {writes && !under.isLoading && (
            <div className="actions">
              <Opens
                sheet={(close) =>
                  query.data && (
                    <TermsForm
                      level={level}
                      name={name}
                      terms={query.data}
                      otherwise={defaultSays}
                      above={under.data?.effective}
                      close={close}
                    />
                  )
                }
              >
                Edit minimum pay
              </Opens>
            </div>
          )}
        </section>
      )}
    </Reading>
  );
}

export const PlanMinimum = ({ plan }: { plan: { id: string; name: string } }) => (
  <MinimumCard level={{ kind: "plan", id: plan.id }} name={plan.name} above={COMPANY_MINIMUM} />
);

export function DriverMinimum({ driver }: { driver: Driver }) {
  const plans = usePayPlans();
  const planned = !!plans.data?.length;
  const pay = useDriverPay(driver.id, planned);
  // Whoever settles through another is paid on that driver's statement, where no minimum of theirs counts.
  if (driver.settlesThroughDriverId || plans.isLoading || pay.isLoading) return null;
  const plan = pay.data?.payPlan;
  const level: MinimumLevel | undefined = plan
    ? { kind: "plan", id: plan.id }
    : planned
      ? undefined
      : COMPANY_MINIMUM;
  const hired = driver.classification === "company";
  return (
    <MinimumCard
      level={{ kind: "driver", id: driver.id }}
      name={driver.name}
      above={hired ? level : null}
      {...(level ? { start: level } : {})}
    />
  );
}

// ---- on a draft ----

function DaysMissed({ statement: given, close }: { statement: Statement; close: () => void }) {
  const terms = useMinimum({ kind: "driver", id: given.driverId }).data?.effective;
  const { client } = useInstall().session;
  const [statement] = useState(given);
  const was = statement.minimumPayDaysMissed ?? null;
  const toWork = statement.minimumPay?.daysToWork ?? 31;
  const [days, setDays] = useState(String(was ?? ""));
  const [guard] = useState(() => openedOn("statement"));
  const save = usePaySave(async (minimumPayDaysMissed: number | null, idempotencyKey) => {
    await guard(idempotencyKey, async () => {
      const now = await client.settlements.get(statement.id);
      return (
        now.minimumPayDaysMissed !== was ||
        now.periodStart !== statement.periodStart ||
        now.periodEnd !== statement.periodEnd
      );
    });
    return client.settlements.update(statement.id, { minimumPayDaysMissed }, { idempotencyKey });
  });
  return (
    <Sheet
      title={`Days missed: ${statement.driverName}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => save.mutate(days.trim() ? Number(days) : null, { onSuccess: close })}
    >
      <label className="field">
        Of {toWork} work days, how many the driver missed (0: none)
        <input
          type="number"
          inputMode="decimal"
          required={was === null}
          min={0}
          max={Math.ceil(toWork * 2) / 2}
          step={0.5}
          value={days}
          onChange={(e) => setDays(e.target.value)}
        />
      </label>
      {terms?.whenMissed === "lose" && (
        <p className="old">Missing even half a day loses the whole minimum.</p>
      )}
    </Sheet>
  );
}

function TripName({ id }: { id: string }) {
  const { data } = useTrip(id);
  return <Link to={`/trips/${id}`}>{data?.tripNumber ?? "Trip"}</Link>;
}

/** How a draft's minimum was worked out, and what it waits for. */
export function MinimumWorkings({ statement }: { statement: Statement }) {
  const may = useCan();
  const today = dayOf(useNow());
  const lacks = !!statement.minimumPay?.rateMissing;
  const terms = useMinimum({ kind: "driver", id: statement.driverId }, lacks).data;
  // A plan's is found by way of the driver's page.
  const own = !!terms?.own || terms?.effective?.from === "plan";
  const worked = statement.status === "draft" ? statement.minimumPay : null;
  if (!worked) return null;
  const { basis, daysMissed, daysWithoutTrip: idle, tripsToCome: later } = worked;
  // With enough pay, days off say nothing.
  const matters = worked.short > 0 || daysMissed !== null;
  // Pay or miles that aren't known yet are left out, and the server then says that nothing is short.
  const unknown = worked.short === 0 && worked.counted < worked.minimum;
  const enters = may("settlements.update") && matters;
  return (
    <section className="card">
      <h2>Minimum pay</h2>
      {worked.needsReview && (
        <p className="old">
          Can't be approved: some days have no trip.{" "}
          {may("settlements.update")
            ? `Enter how many of the ${worked.daysToWork} work days the driver missed, or 0.`
            : "Someone who can edit statements must enter the days missed."}
        </p>
      )}
      {worked.rateMissing && (
        <p className="old">
          Can't be approved: no rate for missing miles.{" "}
          {may("drivers.minimumPay.put") ? (
            <Link to={own ? `/driver-pay/drivers/${statement.driverId}` : "/driver-pay/rates"}>
              Set a rate per missing mile
            </Link>
          ) : (
            "Someone who can edit rates must set one."
          )}
        </p>
      )}
      <dl className="facts">
        <div>
          <dt>Minimum</dt>
          <dd>{valueSays(basis, worked.minimum)}</dd>
        </div>
        <div>
          <dt>Counted</dt>
          <dd>{valueSays(basis, worked.counted)}</dd>
        </div>
        <div>
          <dt>Short</dt>
          <dd>{unknown ? "Pending" : worked.short > 0 ? valueSays(basis, worked.short) : "None"}</dd>
        </div>
        {matters && (
          <div>
            <dt>Days missed</dt>
            <dd>{daysMissed === null ? "Not entered" : `${daysMissed} of ${worked.daysToWork}`}</dd>
          </div>
        )}
        {matters && idle.length > 0 && (
          <div>
            <dt>Days without a trip</dt>
            <dd>{idle.map((day) => dayFull(day, today)).join("; ")}</dd>
          </div>
        )}
        {later.length > 0 && (
          <div>
            <dt>Trips paid later</dt>
            <dd>
              {may("trips.get")
                ? later.map((id, i) => (
                    <span key={id}>
                      {i > 0 && ", "}
                      <TripName id={id} />
                    </span>
                  ))
                : later.length}
            </dd>
          </div>
        )}
      </dl>
      {enters && (
        <div className="actions">
          <Opens sheet={(close) => <DaysMissed statement={statement} close={close} />}>
            {daysMissed === null ? "Set days missed" : "Edit days missed"}
          </Opens>
        </div>
      )}
    </section>
  );
}
