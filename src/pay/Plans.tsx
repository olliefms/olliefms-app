import { type Body, OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { NotFound, useInstall, useTitle } from "../app.js";
import { useFleets } from "../fleet/groups.js";
import { type Driver, works } from "../fleet/model.js";
import { openedOn } from "../save.js";
import { dayOf } from "../time.js";
import { useCan, useHolds, useOn } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { Paged, usePages } from "../ui/Pages.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Refusal, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { type Column, PlainTable } from "../ui/Table.js";
import { useAllDrivers } from "../ui/units.js";
import { RatesForm, ScheduleForm } from "./Forms.js";
import { PlanMinimum } from "./MinimumPay.js";
import { scheduleSays } from "./model.js";
import { OpenBonuses } from "./OpenBonuses.js";
import { PlanPerDiem } from "./PerDiem.js";
import { effectSays, losesDays, type PayPlan, type Preview, paidSays, planOf } from "./plans.js";
import { PAY, useDriverPay, usePayPlans, usePaySave } from "./queries.js";
import { RateFacts } from "./RateFacts.js";

/** The server tries a change for so many drivers at once. */
const MOST = 200;
const SHOWN = 10;
const drivers = (count: number) => `${count} driver${count === 1 ? "" : "s"}`;
const fleetsSay = (count: number) => `${count} fleet${count === 1 ? "" : "s"}`;

/** Whether this person may put drivers and fleets on plans. */
export function useSetsPlans(): boolean {
  const holds = useHolds();
  const on = useOn();
  return holds("pay:write") && holds("pay:read") && on("driver_pay");
}

/** Who would be paid differently by a change, asked of the server before anything is saved. */
function useEffectOf(change: Preview | undefined) {
  const { client } = useInstall().session;
  const may = useCan();
  const reads = useHolds()("pay:read");
  // The server tries the whole change out each time, so it is asked once somebody stops picking.
  const asked = JSON.stringify(change ?? null);
  const [settled, setSettled] = useState(asked);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(asked), 500);
    return () => clearTimeout(timer);
  }, [asked]);
  const query = useQuery({
    queryKey: ["pay", "preview", settled],
    enabled: !!change && settled !== "null" && reads && may("payPlans.preview"),
    gcTime: 0,
    queryFn: ({ signal }) => client.payPlans.preview(JSON.parse(settled) as Preview, { signal }),
  });
  return { query, checking: asked !== settled || query.isFetching };
}

/** Who would be paid differently, by name. */
export function PayEffect({ change }: { change: Preview | undefined }) {
  const { query, checking } = useEffectOf(change);
  const { data, error } = query;
  if (!change) return null;
  // The server also names those who only get the same pay from another plan.
  const effects = (data?.drivers ?? []).filter(({ changed }) => changed.length);
  return (
    <div role="status">
      {error && !checking && !data ? (
        <p className="old">Can't tell whose pay changes. {error.message}</p>
      ) : checking || !data ? (
        <p className="muted">Checking whose pay changes…</p>
      ) : !effects.length ? (
        <p className="muted">No driver's pay changes.</p>
      ) : (
        <>
          <p>Pay changes for {drivers(effects.length)}:</p>
          <ul className="parts">
            {effects.slice(0, SHOWN).map((effect) => (
              <li key={effect.driverId}>
                <strong>{effect.name}</strong>
                {effectSays(effect).map((line) => (
                  <div key={line} className="muted">
                    {line}
                  </div>
                ))}
              </li>
            ))}
          </ul>
          {effects.length > SHOWN && <p className="muted">And {effects.length - SHOWN} more.</p>}
          {losesDays(effects) && (
            <p className="old">
              Per diem not on an approved statement won't be paid. Approve open statements first.
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Which plan pays: the choices, and what counts without one. */
export function PlanChoice(props: {
  plans: PayPlan[];
  value: string;
  set: (id: string) => void;
  /** What is paid without a choice. */
  otherwise: string;
}) {
  const { plans, value, set, otherwise } = props;
  return (
    <label className="field">
      Pay plan
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">Default: {otherwise}</option>
        {plans
          .filter(({ id, archived }) => !archived || id === value)
          .map(({ id, name, archived }) => (
            <option key={id} value={id}>
              {name}
              {archived && " (archived)"}
            </option>
          ))}
        {value && !plans.some(({ id }) => id === value) && <option value={value}>Current</option>}
      </select>
    </label>
  );
}

/** What moving drivers to a fleet, or out of one, does to their pay: only for those with no plan of their own. */
export function FleetPayEffect({ drivers: moved, fleetId }: { drivers: Driver[]; fleetId: string }) {
  const sets = useSetsPlans();
  const fleets = useFleets().data;
  const plans = usePayPlans().data;
  const to = planOf({ payPlanId: null, fleetId: fleetId || null }, fleets, plans);
  const driverIds = moved.filter(({ payPlanId }) => payPlanId === null).map(({ id }) => id);
  if (!sets || !plans?.length || !to || !driverIds.length || driverIds.length > MOST) return null;
  return <PayEffect change={{ driverIds, payPlanId: to.id }} />;
}

// ---- a driver's plan ----

const CHOSEN = { driver: "", fleet: " (fleet's)", company: " (company's)" };

function ChangePlan({ driver, plans, close }: { driver: Driver; plans: PayPlan[]; close: () => void }) {
  const { client } = useInstall().session;
  const fleets = useFleets().data;
  const [was] = useState(driver.payPlanId ?? "");
  const [id, setId] = useState(was);
  const [guard] = useState(() => openedOn("driver"));
  const save = usePaySave(
    async (payPlanId: string | null, idempotencyKey) => {
      await guard(
        idempotencyKey,
        async () => ((await client.drivers.get(driver.id)).payPlanId ?? "") !== was,
      );
      return client.drivers.update(driver.id, { payPlanId }, { idempotencyKey });
    },
    ["drivers"],
  );
  const above = planOf({ ...driver, payPlanId: null }, fleets, plans);
  const byFleet = !!above && !!fleets?.some((one) => one.id === driver.fleetId && one.payPlanId === above.id);
  return (
    <Sheet
      title={`Pay plan: ${driver.name}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        if (id === was) return close();
        save.mutate(id || null, {
          onSuccess: () => {
            say(`Pay plan saved for ${driver.name}.`);
            close();
          },
        });
      }}
    >
      <PlanChoice
        plans={plans}
        value={id}
        set={setId}
        otherwise={above ? `${above.name}${byFleet ? CHOSEN.fleet : CHOSEN.company}` : "fleet's or company's"}
      />
      <p className="muted">Trips already dispatched keep their rates.</p>
      <PayEffect change={id === was ? undefined : { driverIds: [driver.id], payPlanId: id || null }} />
      {id !== was && <OpenBonuses move />}
    </Sheet>
  );
}

/** The plan that pays a driver, and who chose it. Nothing in a company that has none. */
export function DriverPlan({ driver }: { driver: Driver }) {
  const may = useCan();
  const sets = useSetsPlans();
  const plans = usePayPlans().data;
  const query = useDriverPay(driver.id);
  if (!plans?.length || !query.isEnabled || query.data === null) return null;
  const plan = query.data?.payPlan;
  return (
    <Reading query={query} what="Pay plan">
      {plan && (
        <section className="card">
          <h2>Pay plan</h2>
          <p>
            <Link to={`/driver-pay/plans/${plan.id}`}>{plan.name}</Link>
            {CHOSEN[plan.chosenBy]}
          </p>
          {sets && may("drivers.update") && (
            <div className="actions">
              <Opens sheet={(close) => <ChangePlan driver={driver} plans={plans} close={close} />}>
                Edit pay plan
              </Opens>
            </div>
          )}
        </section>
      )}
    </Reading>
  );
}

// ---- the company's plans ----

const COLUMNS: Column<PayPlan>[] = [
  {
    name: "Plan",
    cell: ({ id, name, isDefault }) => (
      <>
        <Link to={`/driver-pay/plans/${id}`}>{name}</Link>
        {isDefault && <span className="under">Company default</span>}
      </>
    ),
  },
  { name: "Paid", cell: ({ payRates }) => paidSays(payRates) },
  { name: "Schedule", cell: ({ paySchedule }) => (paySchedule ? scheduleSays(paySchedule) : "Company's") },
  { name: "Per diem", cell: ({ hasPerDiem }) => (hasPerDiem ? "Own" : "Company's") },
  { name: "Minimum pay", cell: ({ hasMinimumPay }) => (hasMinimumPay ? "Own" : "Company's") },
  { name: "Drivers", amount: true, cell: (plan) => plan.drivers },
  { name: "Fleets", amount: true, cell: (plan) => plan.fleets },
];

function NewPlan({ plans, close }: { plans: PayPlan[]; close: () => void }) {
  const { client } = useInstall().session;
  const go = useNavigate();
  const open = plans.filter(({ archived }) => !archived);
  const boxes = useBoxes({
    name: "",
    notes: "",
    copyFrom: open.find(({ isDefault }) => isDefault)?.id ?? "",
  });
  const { typed } = boxes;
  const save = usePaySave((body: Body<"payPlans.create">, idempotencyKey) =>
    client.payPlans.create(body, { idempotencyKey }),
  );
  return (
    <Sheet
      title="Add pay plan"
      submit="Add"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            name: typed("name"),
            ...(typed("notes") ? { notes: typed("notes") } : {}),
            ...(typed("copyFrom") ? { copyFrom: typed("copyFrom") } : {}),
          },
          {
            onSuccess: ({ id, name }) => {
              say(`${name} added.`);
              close();
              go(`/driver-pay/plans/${id}`);
            },
          },
        )
      }
    >
      {boxes.line("name", "Name", { required: true })}
      {boxes.choice("copyFrom", "Start from", {
        ...Object.fromEntries(open.map(({ id, name }) => [id, name])),
        "": "Blank",
      })}
      {boxes.line("notes", "Notes", { most: 1000 })}
    </Sheet>
  );
}

const FROM_TERMINALS: Preview = { fromTerminals: true };
/** Takes the company from pay by terminal to pay plans, which can't be taken back. */
function Switch({ close }: { close: () => void }) {
  const { client } = useInstall().session;
  const [sure, setSure] = useState(false);
  const { query, checking } = useEffectOf(FROM_TERMINALS);
  const save = usePaySave(
    (_: null, idempotencyKey) => client.payPlans.moveFromTerminals({ idempotencyKey }),
    ["drivers", "terminals", "settings"],
  );
  return (
    <Sheet
      title="Switch to pay plans?"
      submit="Switch"
      dismiss="Cancel"
      waiting={checking || !query.data}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: ({ withoutTerminal: loose }) => {
            say(
              loose.length
                ? `Switched to pay plans. Choose one for ${drivers(loose.length)} without a terminal.`
                : "Switched to pay plans.",
            );
            close();
          },
        })
      }
    >
      <p>
        Each terminal's pay settings become a plan, and its drivers go on it. Later, moving a driver to
        another terminal won't change their pay.
      </p>
      <p className="old">
        If you're moving from OllieFMS v2, import its records first: it isn't possible afterwards.
      </p>
      <PayEffect change={FROM_TERMINALS} />
      <label>
        <input type="checkbox" required checked={sure} onChange={(e) => setSure(e.target.checked)} />I
        understand this can't be undone
      </label>
    </Sheet>
  );
}

/** For a company still paid by terminal, on a server that has plans. */
export function OfferPlans() {
  const may = useCan();
  const sets = useSetsPlans();
  if (!sets || !may("payPlans.moveFromTerminals")) return null;
  return (
    <section className="card">
      <h2>Pay plans</h2>
      <p>Pay groups of drivers differently at the same terminal.</p>
      <div className="actions">
        <Opens sheet={(close) => <Switch close={close} />}>Switch to pay plans</Opens>
      </div>
    </section>
  );
}

export function PlanTable({ plans }: { plans: PayPlan[] }) {
  const may = useCan();
  const open = plans
    .filter(({ archived }) => !archived)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
  const over = plans.filter(({ archived }) => archived);
  return (
    <section className="card scroll">
      <h2>Pay plans</h2>
      <PlainTable title="Pay plans" columns={COLUMNS} rows={open} />
      {over.length > 0 && (
        <details>
          <summary>Archived ({over.length})</summary>
          <ul>
            {over.map(({ id, name }) => (
              <li key={id}>
                <Link to={`/driver-pay/plans/${id}`}>{name}</Link>
              </li>
            ))}
          </ul>
        </details>
      )}
      {may("payPlans.create") && (
        <div className="actions">
          <Opens sheet={(close) => <NewPlan plans={plans} close={close} />}>Add pay plan</Opens>
        </div>
      )}
    </section>
  );
}

// ---- one plan ----

function EditPlan({ plan, close }: { plan: PayPlan; close: () => void }) {
  const { client } = useInstall().session;
  const [was] = useState(plan);
  const boxes = useBoxes({ name: was.name, notes: was.notes ?? "" });
  const { typed, changed } = boxes;
  const [guard] = useState(() => openedOn("pay plan"));
  const save = usePaySave(async (body: Body<"payPlans.update">, idempotencyKey) => {
    await guard(idempotencyKey, async () => {
      const { name, notes } = await client.payPlans.get(was.id);
      return name !== was.name || notes !== was.notes;
    });
    return client.payPlans.update(was.id, body, { idempotencyKey });
  });
  return (
    <Sheet
      title={`Edit ${was.name}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const body = {
          ...(changed("name") ? { name: typed("name") } : {}),
          ...(changed("notes") ? { notes: typed("notes") || null } : {}),
        };
        if (!Object.keys(body).length) return close();
        save.mutate(body, { onSuccess: close });
      }}
    >
      {boxes.line("name", "Name", { required: true })}
      {boxes.line("notes", "Notes", { most: 1000 })}
    </Sheet>
  );
}

function MakeDefault({ plan, close }: { plan: PayPlan; close: () => void }) {
  const { client } = useInstall().session;
  const save = usePaySave((_: null, idempotencyKey) =>
    client.payPlans.update(plan.id, { isDefault: true }, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Make ${plan.name} the company default?`}
      submit="Make default"
      dismiss="Cancel"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: () => {
            say(`${plan.name} is the company default.`);
            close();
          },
        })
      }
    >
      <p>It pays every driver without a plan of their own or their fleet's.</p>
      <PayEffect change={{ planId: plan.id, isDefault: true }} />
      <OpenBonuses move />
    </Sheet>
  );
}

function ArchivePlan({ plan, close }: { plan: PayPlan; close: () => void }) {
  const { client } = useInstall().session;
  const { id, name, archived } = plan;
  if (!archived && (plan.isDefault || plan.drivers || plan.fleets))
    return (
      <Refusal title={`Can't archive ${name}`} close={close}>
        <p>
          {plan.isDefault
            ? "It's the company default. Make another plan the default first."
            : `Move its ${[plan.drivers && drivers(plan.drivers), plan.fleets && fleetsSay(plan.fleets)].filter(Boolean).join(" and ")} to another plan first.`}
        </p>
      </Refusal>
    );
  return (
    <Sure
      title={archived ? `Restore ${name}?` : `Archive ${name}?`}
      submit={archived ? "Restore" : "Archive"}
      dismiss="Cancel"
      words={archived ? "Drivers can be put on it again." : "It can be restored later."}
      done={`${name} ${archived ? "restored" : "archived"}.`}
      change={(idempotencyKey) => client.payPlans.update(id, { archived: !archived }, { idempotencyKey })}
      reads={PAY}
      close={close}
    />
  );
}

/** Puts drivers on a plan, each off the one that paid them. */
function AddDrivers({ plan, plans, close }: { plan: PayPlan; plans: PayPlan[]; close: () => void }) {
  const { client } = useInstall().session;
  const all = useAllDrivers();
  const fleets = useFleets().data;
  const today = dayOf(Date.now());
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const off = (all.data ?? []).filter(
    (driver) => works(driver, today) && planOf(driver, fleets, plans)?.id !== plan.id,
  );
  const shown = off
    .filter(({ name }) => name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const chosen = picked.filter((id) => off.some((driver) => driver.id === id));
  const save = usePaySave(
    async (ids: string[], idempotencyKey) => {
      const failed: string[] = [];
      for (const id of ids) {
        try {
          await client.drivers.update(
            id,
            { payPlanId: plan.id },
            { idempotencyKey: `${idempotencyKey}-${id.slice(-12)}` },
          );
        } catch (e) {
          const name = all.data?.find((driver) => driver.id === id)?.name ?? "Driver";
          failed.push(`${name}: ${e instanceof Error ? e.message : "not saved."}`);
          // One refused says nothing of the others, but a server that doesn't answer won't for them either.
          if (!(e instanceof OllieApiError && e.status < 500 && e.status !== 429)) {
            const at = ids.indexOf(id) + 1 - failed.length;
            throw new Error(`${at} of ${ids.length} added. ${failed[0]}`);
          }
        }
      }
      if (failed.length)
        throw new Error(
          `${ids.length - failed.length} of ${ids.length} added. ${failed.slice(0, 3).join(" ")}`,
        );
    },
    ["drivers"],
  );
  const over = chosen.length > MOST;
  return (
    <Sheet
      title={`Add to ${plan.name}`}
      submit={chosen.length ? `Add ${chosen.length}` : "Add"}
      busy={save.isPending}
      problem={over ? `At most ${MOST} at once.` : save.error?.message}
      close={close}
      onSubmit={() => {
        if (!chosen.length || over) return;
        save.mutate(chosen, {
          onSuccess: () => {
            say(`${drivers(chosen.length)} added to ${plan.name}.`);
            close();
          },
        });
      }}
    >
      <label className="field">
        Search
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          // It searches as one types: Enter would send the form.
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        />
      </label>
      <Reading query={all} what="Drivers">
        <fieldset className="ticks many">
          <legend className="hidden">Drivers</legend>
          {shown.map((driver) => (
            <label key={driver.id}>
              <input
                type="checkbox"
                checked={picked.includes(driver.id)}
                onChange={(e) =>
                  setPicked((was) => [
                    ...was.filter((id) => id !== driver.id),
                    ...(e.target.checked ? [driver.id] : []),
                  ])
                }
              />
              <span>
                {driver.name} <span className="muted">{planOf(driver, fleets, plans)?.name}</span>
              </span>
            </label>
          ))}
          {!shown.length && <p className="muted">None.</p>}
        </fieldset>
      </Reading>
      <PayEffect change={chosen.length && !over ? { driverIds: chosen, payPlanId: plan.id } : undefined} />
      {chosen.length > 0 && <OpenBonuses move />}
    </Sheet>
  );
}

function PlanDrivers({ plan, plans }: { plan: PayPlan; plans: PayPlan[] }) {
  const { client } = useInstall().session;
  const may = useCan();
  const sets = useSetsPlans();
  const fleets = useFleets().data;
  const pages = usePages({
    enabled: may("drivers.list"),
    queryKey: ["pay", "plans", "drivers", plan.id],
    local: true,
    size: 25,
    read: (paging, options) => client.drivers.list({ payPlanId: plan.id, ...paging }, options),
  });
  const { rows } = pages;
  if (!may("drivers.list")) return null;
  return (
    <section className="card list">
      <h2>Drivers ({plan.drivers})</h2>
      <Paged list={pages} what="Drivers">
        {rows.length ? (
          <ul>
            {rows.map(({ id, name, payPlanId, fleetId }) => (
              <li key={id} className="split">
                <Link to={`/driver-pay/drivers/${id}`}>{name}</Link>
                {payPlanId !== plan.id && (
                  <span className="muted">
                    {fleets?.some((one) => one.id === fleetId && one.payPlanId === plan.id)
                      ? "Fleet's"
                      : "Company's"}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">None.</p>
        )}
      </Paged>
      {sets && may("drivers.update") && !plan.archived && (
        <div className="actions">
          <Opens sheet={(close) => <AddDrivers plan={plan} plans={plans} close={close} />}>Add drivers</Opens>
        </div>
      )}
    </section>
  );
}

/** The fleets whose drivers a plan pays. */
function PlanFleets({ plan }: { plan: PayPlan }) {
  const may = useCan();
  const named =
    useFleets().data?.filter(({ payPlanId, archived }) => payPlanId === plan.id && !archived) ?? [];
  if (!named.length) return null;
  return (
    <section className="card">
      <h2>Fleets ({named.length})</h2>
      <p>{named.map(({ name }) => name).join(", ")}</p>
      {may("fleets.update") && (
        <p>
          <Link to="/settings/fleets">Edit fleets</Link>
        </p>
      )}
    </section>
  );
}

export function PlanPage() {
  const { id = "" } = useParams();
  const { client } = useInstall().session;
  const may = useCan();
  const holds = useHolds();
  const query = useQuery({
    queryKey: ["pay", "plans", "one", id],
    enabled: may("payPlans.get"),
    queryFn: () => client.payPlans.get(id),
  });
  const plans = usePayPlans().data ?? [];
  const plan = query.data;
  useTitle(plan?.name ?? "Pay plan");
  if (!query.isEnabled) return <NotFound />;
  if (query.error instanceof OllieApiError && query.error.status === 404 && !plan) return <NotFound />;
  const writes = may("payPlans.update");
  return (
    <>
      <p>
        <Link to="/driver-pay/rates">Rates</Link>
      </p>
      <Reading query={query} what="Pay plan">
        {plan && (
          <>
            <header className="top">
              <h1>{plan.name}</h1>
              {writes && (
                <div className="actions">
                  <Opens sheet={(close) => <EditPlan plan={plan} close={close} />}>Edit</Opens>
                  {!plan.isDefault && !plan.archived && (
                    <Opens sheet={(close) => <MakeDefault plan={plan} close={close} />}>Make default</Opens>
                  )}
                  <Opens sheet={(close) => <ArchivePlan plan={plan} close={close} />}>
                    {plan.archived ? "Restore" : "Archive"}
                  </Opens>
                </div>
              )}
            </header>
            {plan.archived && <p className="old">Archived.</p>}
            {plan.isDefault && <p className="muted">Company default: pays drivers without a plan.</p>}
            {plan.notes && <p>{plan.notes}</p>}
            <div className="trip">
              <div>
                {plan.payRates && (
                  <section className="card">
                    <h2>Rates</h2>
                    <RateFacts own={plan.payRates} />
                    {writes && (
                      <div className="actions">
                        <Opens sheet={(close) => <RatesForm plan={plan} close={close} />}>Edit rates</Opens>
                      </div>
                    )}
                  </section>
                )}
                <section className="card">
                  <h2>Pay schedule</h2>
                  <p>{plan.paySchedule ? `${scheduleSays(plan.paySchedule)}.` : "Company schedule."}</p>
                  {writes && holds("driver-settlements:write") && (
                    <div className="actions">
                      <Opens
                        sheet={(close) => (
                          <ScheduleForm
                            schedule={plan.paySchedule}
                            of={{ kind: "plan", ...plan }}
                            close={close}
                          />
                        )}
                      >
                        Edit schedule
                      </Opens>
                    </div>
                  )}
                </section>
                <PlanPerDiem plan={plan} />
                <PlanMinimum plan={plan} />
              </div>
              <div>
                <PlanDrivers plan={plan} plans={plans} />
                <PlanFleets plan={plan} />
              </div>
            </div>
          </>
        )}
      </Reading>
    </>
  );
}
