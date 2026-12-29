import { useState } from "react";
import { Link } from "react-router";
import { useInstall, useOnline } from "../app.js";
import { FileButtons } from "../files/FileButtons.js";
import type { Driver } from "../fleet/model.js";
import { usePlaceNames, useTerminals } from "../fleet/queries.js";
import { openedOn } from "../save.js";
import { addDays, dayFull, dayOf, days } from "../time.js";
import { useCan, useNow } from "../trips/queries.js";
import { findPlaces } from "../ui/AddPlace.js";
import { useBoxes } from "../ui/boxes.js";
import { Glyph } from "../ui/Glyph.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { rateSays } from "./model.js";
import {
  type AwayDay,
  awayTimes,
  COUNTS,
  type Counts,
  countSays,
  effects,
  FUNDINGS,
  type Funding,
  fundingBody,
  fundingSays,
  hasFunding,
  inherited,
  PAYS,
  type Pays,
  runs,
  SHARES,
  type Terms,
  termsBody,
  termsDraft,
  termsSay,
  uncounted,
} from "./perDiem.js";
import {
  COMPANY,
  type Level,
  readTerms,
  useDaysAway,
  useDriverPay,
  usePaidBy,
  usePaySave,
  usePerDiem,
} from "./queries.js";

type Person = { id: string; name: string };
type Base = NonNullable<ReturnType<typeof useTerminals>["data"]>[number];

/** Whether it is up to a driver to join: not where nobody is paid any. */
const choosesFor = ({ own, effective }: Terms, above: Terms["effective"] | undefined) =>
  !!effective.driversChoose && (own.method ?? above?.method) !== "none";

/** Terms as they count, each with where it comes from when it isn't set here. */
function TermFacts(props: {
  level: Level;
  terms: Terms;
  place?: string | undefined;
  /** What counts where nothing is set here. */
  above?: Terms["effective"] | undefined;
  /** Somebody who isn't paid any has their days counted from home all the same, for their own taxes. */
  homeOnly?: boolean;
}) {
  const { level, terms, place, above, homeOnly = false } = props;
  const today = dayOf(useNow());
  const { own, effective: now } = terms;
  const from = level.kind === "driver" ? " (default)" : " (company's)";
  const theirs = (name: keyof Terms["effective"]) =>
    level.kind !== "company" && own[name] === null ? from : "";
  const amount = now.method === "per_day" ? "dailyAmount" : "amountPerMile";
  const out = level.kind === "driver" && choosesFor(terms, above) && own.joined !== true;
  // None at all takes one line, beside the heading.
  if (now.method === "none" && !homeOnly && !own.homeFacilityId && level.kind !== "terminal")
    return (
      <p className="muted">
        {out ? "Not joined" : termsSay(now)}
        {!out && theirs("method")}
      </p>
    );
  return (
    <dl className="facts">
      {!homeOnly && (
        <div>
          <dt>{level.kind === "terminal" || out || now.method === "none" ? "Per diem" : "Amount"}</dt>
          <dd>
            {out ? "Not joined" : termsSay(now)}
            {!out && (now.method === "none" ? theirs("method") : theirs(amount))}
          </dd>
        </div>
      )}
      {/* A terminal's own is shown where it has one, and set for the company alone. */}
      {!homeOnly && now.method !== "none" && now.funding && (level.kind !== "terminal" || own.funding) && (
        <div>
          <dt>Trip pay</dt>
          <dd>{fundingSays(now)}</dd>
        </div>
      )}
      {now.method !== "none" &&
        level.kind !== "driver" &&
        own.driversChoose !== null &&
        now.driversChoose && (
          <div>
            <dt>Paid to</dt>
            <dd>Drivers who join</dd>
          </div>
        )}
      {!homeOnly &&
        now.method === "per_day" &&
        (["leavingShare", "returningShare"] as const).map((share) => (
          <div key={share}>
            <dt>{share === "leavingShare" ? COUNTS.leaving : COUNTS.returning}</dt>
            <dd>
              {now[share]}%{theirs(share)}
            </dd>
          </div>
        ))}
      {(now.method !== "none" || homeOnly) && (
        <>
          {now.startsOn && !homeOnly && (
            <div>
              <dt>First day paid</dt>
              <dd>
                {dayFull(now.startsOn, today)}
                {theirs("startsOn")}
              </dd>
            </div>
          )}
          <div>
            <dt>Home radius</dt>
            <dd>
              {now.homeMiles} mi{theirs("homeMiles")}
            </dd>
          </div>
        </>
      )}
      {own.homeFacilityId && (
        <div>
          <dt>Keeps truck at</dt>
          <dd>{place ?? "Set"}</dd>
        </div>
      )}
    </dl>
  );
}

const WRITES = {
  company: "settings.perDiem.put",
  plan: "payPlans.perDiem.put",
  terminal: "terminals.perDiem.put",
  driver: "drivers.perDiem.put",
} as const;
/** Changes the terms of the company, a pay plan, a terminal or a driver. */
function TermsForm(props: {
  level: Level;
  name: string;
  terms: Terms;
  /** What counts where nothing is set here. */
  above?: Terms["effective"] | undefined;
  place?: string | undefined;
  homeOnly?: boolean;
  close: () => void;
}) {
  const { level, name, homeOnly = false, close } = props;
  const { client } = useInstall().session;
  const may = useCan();
  const [given] = useState(props.terms);
  const [above] = useState(() => inherited(props.terms, props.above));
  const company = level.kind === "company";
  // Terminals can have funding of their own too, but it is set for plans, which take their place.
  const mayFund = company || level.kind === "plan";
  const off = given.effective.method === "none";
  const first = (terms: Terms) => {
    const { own } = terms;
    const draft = termsDraft(terms);
    // The company has nothing above it, so what counts there is what its boxes say.
    return company
      ? {
          ...draft,
          method: own.method ?? "none",
          leavingShare: draft.leavingShare || "75",
          returningShare: draft.returningShare || "75",
          funding: draft.funding || "on_top",
          driversChoose: draft.driversChoose || "false",
        }
      : draft;
  };
  const boxes = useBoxes(first(given));
  const { was, now, set, typed } = boxes;
  const [home, setHome] = useState<Choice | undefined>(
    given.own.homeFacilityId
      ? { id: given.own.homeFacilityId, label: props.place ?? "Current location" }
      : undefined,
  );
  const [guard] = useState(() => openedOn("per diem"));
  const [accepts, setAccepts] = useState(false);
  type Sent = { terms: Record<string, string>; method: Pays; acceptTaxRisk: boolean };
  const save = usePaySave(async (sent: Sent, idempotencyKey) => {
    await guard(
      idempotencyKey,
      async () => JSON.stringify(first(await readTerms(client, level))) !== JSON.stringify(was),
    );
    const body = termsBody(was, sent.terms, sent.method);
    if (mayFund) {
      const all = {
        ...body,
        ...(hasFunding(given) ? fundingBody(was, sent.terms, sent.method) : {}),
        ...(sent.acceptTaxRisk ? { acceptTaxRisk: true } : {}),
      };
      return company
        ? client.settings.perDiem.put(all, { idempotencyKey })
        : client.payPlans.perDiem.put(level.id, all, { idempotencyKey });
    }
    if (level.kind === "terminal") return client.terminals.perDiem.put(level.id, body, { idempotencyKey });
    // How much of the first and last day is paid goes by the plan or terminal, not by the driver.
    const { leavingShare: _, returningShare: __, ...theirs } = body;
    return client.drivers.perDiem.put(
      level.id,
      {
        ...theirs,
        homeFacilityId: sent.terms.homeFacilityId || null,
        ...(sent.terms.joined !== was.joined ? { joined: sent.terms.joined === "true" } : {}),
      },
      { idempotencyKey },
    );
  });
  // Where drivers choose, one who hasn't joined is paid none, whatever their terms say.
  const chooses = level.kind === "driver" && !homeOnly && choosesFor(given, props.above);
  const out = chooses && now.joined !== "true";
  const method = (out ? "none" : now.method || above.method || "none") as Pays;
  const funds = mayFund && method !== "none" && hasFunding(given);
  // The server asks for it when it wasn't so before.
  const { loses, notes } = effects(was, now, homeOnly ? "none" : method, {
    on: !off && !homeOnly,
    above,
    funding: mayFund ? ((now.funding || above.funding) as Funding) : given.effective.funding,
  });
  const risks = funds && now.funding === "from_total" && was.funding !== "from_total";
  const percent = Number(now.wagePercent);
  const today = dayOf(Date.now());
  const amount = method === "per_day" ? "dailyAmount" : "amountPerMile";
  const higher = company ? null : above[amount];
  const share = (box: "leavingShare" | "returningShare", label: string) => (
    <label className="field">
      {label}
      <select value={now[box] ?? ""} onChange={(e) => set(box, e.target.value)}>
        {!company && <option value="">Company: {SHARES[above[box] ?? 75]}</option>}
        {Object.entries(SHARES).map(([value, words]) => (
          <option key={value} value={value}>
            {words}
          </option>
        ))}
      </select>
    </label>
  );
  const radius = (
    <label className="field">
      Home radius, miles
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={200}
        step={1}
        placeholder={`Default: ${(company ? null : above.homeMiles) ?? 25}`}
        value={now.homeMiles}
        onChange={(e) => set("homeMiles", e.target.value)}
      />
    </label>
  );
  return (
    <Sheet
      title={company ? "Company per diem" : `${homeOnly ? "Home location" : "Per diem"}: ${name}`}
      submit="Save changes"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            terms: {
              // Of a driver who hasn't joined only what is shown can have been meant.
              ...(out ? { ...was, joined: now.joined, homeMiles: now.homeMiles } : now),
              homeFacilityId: home?.id ?? "",
            } as Record<string, string>,
            method,
            acceptTaxRisk: risks && accepts,
          },
          {
            onSuccess: () => {
              say(company ? "Per diem saved." : `Per diem saved for ${name}.`);
              close();
            },
          },
        )
      }
    >
      <p className="muted">Applies to every day not yet on an approved statement.</p>
      {chooses && (
        <label>
          <input
            type="checkbox"
            checked={now.joined === "true"}
            onChange={(e) =>
              set("joined", e.target.checked ? "true" : was.joined === "true" ? "false" : (was.joined ?? ""))
            }
          />
          Joined per diem
        </label>
      )}
      {!homeOnly && !out && (
        <label className="field">
          Paid
          <select value={now.method} onChange={(e) => set("method", e.target.value)}>
            {!company && (
              <option value="">Default{above.method && `: ${termsSay(above).toLowerCase()}`}</option>
            )}
            {Object.entries(PAYS).map(([value, words]) => (
              <option key={value} value={value}>
                {words}
              </option>
            ))}
          </select>
        </label>
      )}
      {method !== "none" && !homeOnly && (
        <div className="pair">
          <label className="field">
            {method === "per_day" ? "Full day, $" : "Per mile, loaded or empty, $"}
            <input
              type="number"
              inputMode="decimal"
              required={typeof higher !== "number"}
              min={method === "per_day" ? 0.01 : 0.0001}
              max={method === "per_day" ? 1000 : 10}
              step={method === "per_day" ? 0.01 : 0.0001}
              placeholder={typeof higher === "number" ? `Default: ${rateSays("flatPerTrip", higher)}` : ""}
              value={now[amount] ?? ""}
              onChange={(e) => set(amount, e.target.value)}
            />
          </label>
          <label className="field">
            First day paid
            {off
              ? " (blank: today)"
              : !was.startsOn && above.startsOn && ` (default: ${dayFull(above.startsOn, today)})`}
            {/* The oldest day the server takes is five weeks back; one kept from before may be older. */}
            <input
              type="date"
              required={!!was.startsOn}
              min={typed("startsOn") === was.startsOn ? undefined : addDays(today, -35)}
              value={now.startsOn}
              onChange={(e) => set("startsOn", e.target.value)}
            />
          </label>
          {method === "per_day" && level.kind !== "driver" && (
            <>
              {share("leavingShare", COUNTS.leaving)}
              {share("returningShare", COUNTS.returning)}
            </>
          )}
          {radius}
        </div>
      )}
      {funds && (
        <>
          <div className="pair">
            <label className="field">
              Trip pay
              <select
                value={now.funding}
                onChange={(e) => {
                  set("funding", e.target.value);
                  setAccepts(false);
                }}
              >
                {!company && (
                  <option value="">
                    Company{above.funding && `: ${FUNDINGS[above.funding].toLowerCase()}`}
                  </option>
                )}
                {Object.entries(FUNDINGS).map(([value, words]) => (
                  <option key={value} value={value}>
                    {words}
                  </option>
                ))}
              </select>
            </label>
            {now.funding === "lower_rate" && (
              <label className="field">
                Trips pay, % of rates
                <input
                  type="number"
                  inputMode="decimal"
                  required
                  min={1}
                  max={99.9999}
                  step={0.0001}
                  value={now.wagePercent}
                  onChange={(e) => set("wagePercent", e.target.value)}
                />
              </label>
            )}
            <label className="field">
              Paid to
              <select value={now.driversChoose} onChange={(e) => set("driversChoose", e.target.value)}>
                {!company && (
                  <option value="">Company: {above.driversChoose ? "only drivers who join" : "all"}</option>
                )}
                <option value="false">All company drivers</option>
                <option value="true">Only drivers who join</option>
              </select>
            </label>
          </div>
          {now.funding === "lower_rate" && (
            <p className="muted">
              {percent >= 1 &&
                percent < 100 &&
                `$0.60 a mile becomes ${rateSays("flatPerTrip", (0.6 * percent) / 100)}. `}
              Trips with no night away pay less too.
            </p>
          )}
          {now.funding === "from_total" && (
            <p className="old" id="tax-risk">
              The IRS can treat all of this per diem as wages, with payroll taxes due (Rev. Rul. 2012-25). Ask
              your accountant first.
            </p>
          )}
          {risks && (
            <label>
              <input
                type="checkbox"
                required
                aria-describedby="tax-risk"
                checked={accepts}
                onChange={(e) => setAccepts(e.target.checked)}
              />
              The company accepts this tax risk
            </label>
          )}
        </>
      )}
      <div role="status">
        {loses && <p className="old">{loses}</p>}
        {notes.length > 0 && <p className="muted">{notes.join(" ")}</p>}
      </div>
      {level.kind === "driver" && (method === "none" || homeOnly) && radius}
      {level.kind === "driver" && may("facilities.list") && (
        <Pick
          label="Keeps truck at, if not at the terminal"
          of="homes"
          find={findPlaces(client)}
          value={home}
          onChange={setHome}
          optional
        />
      )}
    </Sheet>
  );
}

function EditTerms(props: Omit<Parameters<typeof TermsForm>[0], "close"> & { words: string }) {
  const { words, ...form } = props;
  const may = useCan();
  if (!may(WRITES[props.level.kind])) return null;
  return (
    <Opens
      about={props.level.kind === "terminal" ? ` of ${props.name}` : ""}
      sheet={(close) => <TermsForm {...form} close={close} />}
    >
      {words}
    </Opens>
  );
}

/** What the company pays for days away, unless a pay plan, a terminal or a driver has terms of their own. */
export function CompanyPerDiem() {
  const query = usePerDiem(COMPANY);
  // Left out where the server has no per diem, or this person may not see rates.
  if (!query.isEnabled || query.data === null) return null;
  return (
    <Reading query={query} what="Per diem">
      {query.data && (
        <section className="card">
          <h2>Company per diem</h2>
          <TermFacts level={COMPANY} terms={query.data} />
          <div className="actions">
            <EditTerms level={COMPANY} name="" terms={query.data} words="Edit" />
          </div>
        </section>
      )}
    </Reading>
  );
}

/** A terminal's per diem, inside its card. */
export function TerminalPerDiem({ terminal }: { terminal: Base }) {
  const level: Level = { kind: "terminal", id: terminal.id };
  const query = usePerDiem(level);
  const { data } = query;
  const may = useCan();
  if (query.error && !data)
    return (
      <Reading query={query} what="Per diem">
        {null}
      </Reading>
    );
  if (!data) return null;
  return (
    <>
      <TermFacts level={level} terms={data} />
      {data.effective.method !== "none" && !terminal.facilityId && (
        <p className="old">
          No location set, so days away can't be counted.{" "}
          {may("terminals.update") && <Link to="/settings/terminals">Set it</Link>}
        </p>
      )}
    </>
  );
}
export function EditTerminalPerDiem({ terminal }: { terminal: Base }) {
  const level: Level = { kind: "terminal", id: terminal.id };
  const company = usePerDiem(COMPANY);
  const { data } = usePerDiem(level);
  // What counts above comes first: the form shows it, and goes by it.
  if (!data || company.isLoading) return null;
  return (
    <EditTerms
      level={level}
      name={terminal.name}
      terms={data}
      above={company.data?.effective}
      words="Edit per diem"
    />
  );
}

export function PlanPerDiem({ plan }: { plan: Person }) {
  const level: Level = { kind: "plan", id: plan.id };
  const query = usePerDiem(level);
  const company = usePerDiem(COMPANY);
  const above = company.data?.effective;
  if (!query.isEnabled || query.data === null) return null;
  return (
    <Reading query={query} what="Per diem">
      {query.data && (
        <section className="card">
          <h2>Per diem</h2>
          <TermFacts level={level} terms={query.data} above={above} />
          <div className="actions">
            {!company.isLoading && (
              <EditTerms
                level={level}
                name={plan.name}
                terms={query.data}
                above={above}
                words="Edit per diem"
              />
            )}
          </div>
        </section>
      )}
    </Reading>
  );
}

/** A driver's per diem, and whether they can have any. */
export function DriverPerDiem({ driver }: { driver: Driver }) {
  const level: Level = { kind: "driver", id: driver.id };
  const query = usePerDiem(level);
  const { data } = query;
  const terminals = useTerminals();
  const paid = usePaidBy();
  const pay = useDriverPay(driver.id, paid.by === "plans");
  const plan = pay.data?.payPlan;
  // Somebody without a terminal goes by the main one.
  const base = terminals.data?.find(({ id, isDefault }) =>
    driver.terminalId ? id === driver.terminalId : isDefault,
  );
  // A terminal this person can't be shown has terms nobody here knows, which aren't the company's.
  const unknown = paid.by === "terminals" ? !base && (!!driver.terminalId || !terminals.data) : !plan;
  const above = usePerDiem(
    unknown
      ? undefined
      : plan
        ? { kind: "plan", id: plan.id }
        : base
          ? { kind: "terminal", id: base.id }
          : COMPANY,
  );
  const place = usePlaceNames([data?.own.homeFacilityId ?? null]).get(data?.own.homeFacilityId ?? "");
  if (query.error && !data)
    return (
      <Reading query={query} what="Per diem">
        {null}
      </Reading>
    );
  if (!data) return null;
  const why =
    driver.classification !== "company"
      ? "Not paid: only company drivers get per diem."
      : driver.settlesThroughDriverId
        ? "Not paid: settles on another driver's statement."
        : "";
  return (
    <section className="card">
      <h2>Per diem</h2>
      {why && <p>{why}</p>}
      <TermFacts level={level} terms={data} place={place} above={above.data?.effective} homeOnly={!!why} />
      <div className="actions">
        {!terminals.isLoading && !paid.isLoading && !pay.isLoading && !above.isLoading && (
          <EditTerms
            level={level}
            name={driver.name}
            terms={data}
            above={above.data?.effective}
            place={place}
            homeOnly={!!why}
            words={why ? "Edit home location" : "Edit per diem"}
          />
        )}
      </div>
    </section>
  );
}

// ---- days away ----

type Correction = { from: string; to: string; counts: Counts; reason?: string };
function useCorrect(driverId: string) {
  const { client } = useInstall().session;
  return usePaySave(async (all: Correction[], idempotencyKey) => {
    for (const [i, one] of all.entries())
      await client.drivers.daysAway.correct(driverId, one, { idempotencyKey: `${idempotencyKey}-${i}` });
  });
}

/** Says that days were found right. For all of them, it stays to say so when only some could be. */
function Confirm(props: { driver: Person; days: string[]; words: string; about?: string; all?: boolean }) {
  const { driver, days: theirs, words, about, all } = props;
  const online = useOnline();
  const save = useCorrect(driver.id);
  if (all && theirs.length < 2 && !save.error) return null;
  return (
    <>
      <button
        type="button"
        className="button quiet"
        disabled={save.isPending || !online || !theirs.length}
        onClick={() =>
          save.mutate(
            runs(theirs).map((run) => ({ ...run, counts: "as_found" })),
            { onSuccess: () => say(`${days(theirs.length)} away confirmed.`) },
          )
        }
      >
        <Glyph>{words}</Glyph>
        {about && <span className="hidden">{about}</span>}
      </button>
      {save.error && (
        <p className="problem" role="alert">
          {save.error.message}
        </p>
      )}
    </>
  );
}

/** Says what days were instead, one or a run of them, also ones that weren't counted. */
function CorrectDays({ driver, day, close }: { driver: Person; day?: AwayDay; close: () => void }) {
  // Days are the driver's. Where theirs ends before the reader's, today may be over; the server knows.
  const today = dayOf(Date.now());
  const { now, typed, ...boxes } = useBoxes({
    from: day?.day ?? "",
    to: day?.day ?? "",
    counts: "",
    reason: "",
  });
  const save = useCorrect(driver.id);
  const undo = now.counts === "undo";
  return (
    <Sheet
      title={day ? `Correct ${dayFull(day.day, today)}` : `Correct days away: ${driver.name}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          [
            {
              from: typed("from"),
              to: typed("to"),
              counts: undo ? null : (now.counts as Counts),
              ...(undo ? {} : { reason: typed("reason") }),
            },
          ],
          {
            onSuccess: () => {
              say("Days away corrected.");
              close();
            },
          },
        )
      }
    >
      {!day && (
        <div className="pair">
          {boxes.day("from", "First day", { required: true, max: today })}
          {boxes.day("to", "Last day", {
            required: true,
            min: now.from ?? "",
            max: now.from && addDays(now.from, 30) < today ? addDays(now.from, 30) : today,
          })}
        </div>
      )}
      {boxes.choice(
        "counts",
        "Counts as",
        { ...COUNTS, ...(!day || day.correction ? { undo: "As first counted" } : {}) },
        "Choose one",
      )}
      {!undo && boxes.line("reason", "Reason", { required: true, most: 500 })}
    </Sheet>
  );
}

function DayRow(props: {
  driver: Person;
  day: AwayDay;
  today: string;
  /** Under a heading that says it already. */
  marked?: boolean;
}) {
  const { driver, day, today, marked = true } = props;
  const may = useCan();
  const name = dayFull(day.day, today);
  // One on a statement that paid no per diem, such as an owner-operator's, can still wait to be looked at.
  const paid = day.settlementId && !day.needsReview;
  return (
    <li>
      <div className="split">
        <span>
          <strong>{name}</strong> {countSays(day)}
          <span className="muted"> {day.place ?? day.jurisdiction}</span>
        </span>
        <span className="actions">
          {marked && day.needsReview && <span className="say tone-bad">Needs review</span>}
          {paid ? (
            <Link to={`/driver-pay/statements/${day.settlementId}`}>
              Statement<span className="hidden"> for {name}</span>
            </Link>
          ) : (
            may("drivers.daysAway.correct") && (
              <>
                {day.needsReview && (
                  <Confirm driver={driver} days={[day.day]} words="Confirm" about={` ${name}`} />
                )}
                <Opens
                  about={` ${name}`}
                  sheet={(close) => <CorrectDays driver={driver} day={day} close={close} />}
                >
                  Correct
                </Opens>
              </>
            )
          )}
        </span>
      </div>
      {day.correction && day.correction.counts !== day.found && (
        <p className="muted">Corrected: {day.correction.reason}</p>
      )}
    </li>
  );
}

/** The days a statement waits for, to be looked at where it is. */
export function DaysToReview({ driver, waiting }: { driver: Person; waiting: string[] }) {
  const may = useCan();
  const today = dayOf(useNow());
  const query = useDaysAway(driver.id, waiting[0] ?? "", waiting.at(-1) ?? "", waiting.length > 0);
  if (!waiting.length || !query.isEnabled) return null;
  const theirs = (query.data?.items ?? []).filter(({ day }) => waiting.includes(day));
  return (
    <section className="card list">
      <div className="split">
        <h2>Days away to review ({waiting.length})</h2>
        {may("drivers.daysAway.correct") && (
          <span className="actions">
            <Confirm driver={driver} days={waiting} words="Confirm all" all />
          </span>
        )}
      </div>
      <Reading query={query} what="Days away">
        <ul>
          {theirs.map((day) => (
            <DayRow key={day.day} driver={driver} day={day} today={today} marked={false} />
          ))}
        </ul>
      </Reading>
    </section>
  );
}

/** A driver's days away on their pay page. Whoever is paid per diem has the card with none counted too. */
export function DriverDays({ driver, paid }: { driver: Person; paid: boolean }) {
  const { data } = usePerDiem({ kind: "driver", id: driver.id });
  const may = useCan();
  const on = !!data && data.effective.method !== "none";
  return <DaysAway driver={driver} shown={paid && on && may("drivers.daysAway.correct")} />;
}

/** A driver's days away, by the time away they belong to, and a year of them on paper. */
export function DaysAway({ driver, shown = false }: { driver: Person; shown?: boolean }) {
  const { client } = useInstall().session;
  const may = useCan();
  const now = useNow();
  const today = dayOf(now);
  const year = Number(today.slice(0, 4));
  const [period, setPeriod] = useState("recent");
  const [from, to] =
    period === "recent" ? [addDays(today, -35), today] : [`${period}-01-01`, `${period}-12-31`];
  const query = useDaysAway(driver.id, from, to);
  const any = useDaysAway(driver.id, addDays(today, -365), today);
  // Nobody at the company is paid per diem, or the server is from before it.
  if (any.error && !any.data)
    return (
      <Reading query={any} what="Days away">
        {null}
      </Reading>
    );
  if (!any.data || (!any.data.items.length && !shown)) return null;
  const all = query.data?.items ?? [];
  const gaps = query.data ? uncounted(query.data, from, to, now) : [];
  const review = all.filter(({ needsReview }) => needsReview);
  const paper = period === "recent" ? year : Number(period);
  return (
    <section className="card list">
      <div className="split">
        <h2>Days away</h2>
        <span className="actions">
          <span className="field">
            <select aria-label="Days away in" value={period} onChange={(e) => setPeriod(e.target.value)}>
              <option value="recent">Last 5 weeks</option>
              <option value={year}>{year}</option>
              <option value={year - 1}>{year - 1}</option>
            </select>
          </span>
          {may("drivers.daysAway.correct") && (
            <Confirm driver={driver} days={review.map(({ day }) => day)} words="Confirm all" all />
          )}
          {may("drivers.daysAway.correct") && (
            <Opens sheet={(close) => <CorrectDays driver={driver} close={close} />}>Correct days</Opens>
          )}
          <FileButtons
            title={`${driver.name}, days away in ${paper}`}
            kind={`${paper} PDF`}
            parts={[
              {
                name: `${driver.name} days away ${paper}`,
                get: () => client.drivers.daysAway.pdf(driver.id, { year: paper }),
              },
            ]}
          />
        </span>
      </div>
      <Reading query={query} what="Days away">
        {!all.length && <p className="muted">None.</p>}
        {gaps.length > 0 && (
          // Not "not counted": somebody may have added days there by hand.
          <p className="muted">
            Days may be missing:{" "}
            {gaps
              .map((gap) =>
                gap.from === gap.to
                  ? dayFull(gap.from, today)
                  : `${dayFull(gap.from, today)} to ${dayFull(gap.to, today)}`,
              )
              .join("; ")}
          </p>
        )}
        <ul>
          {awayTimes(all).map((theirs) => {
            const first = theirs[0] as AwayDay;
            const last = theirs.at(-1) as AwayDay;
            const unsure = theirs.filter((day) => review.includes(day)).length;
            return (
              <li key={first.day}>
                <details open={unsure > 0 || undefined}>
                  <summary>
                    <strong>
                      {dayFull(first.day, today)}
                      {last !== first && ` to ${dayFull(last.day, today)}`}
                    </strong>{" "}
                    <span className="muted">{days(theirs.filter(({ counts }) => counts).length)}</span>
                    {unsure > 0 && <span className="say tone-bad"> {unsure} to review</span>}
                  </summary>
                  <ul>
                    {theirs.map((day) => (
                      <DayRow key={day.day} driver={driver} day={day} today={today} />
                    ))}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      </Reading>
    </section>
  );
}
