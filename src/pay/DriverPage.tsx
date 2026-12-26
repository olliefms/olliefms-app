import { OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useOnline, useTitle } from "../app.js";
import type { Driver } from "../fleet/model.js";
import { useTerminals, useThing } from "../fleet/queries.js";
import { money } from "../loads/model.js";
import { dayFull, dayOf } from "../time.js";
import { useCan, useEvery, useHolds, useNow, useOn } from "../trips/queries.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { StartOne } from "./Actions.js";
import { DriverBonuses } from "./Bonuses.js";
import { AddAdjustment, DeductionForm, deductionSays, EscrowEntry, EscrowForm, RatesForm } from "./Forms.js";
import { DriverMinimum } from "./MinimumPay.js";
import { type Escrow, METHODS, RATES, type Rates, rateSays, TAKES, USED } from "./model.js";
import { DriverDays, DriverPerDiem } from "./PerDiem.js";
import { PAY, useAdjustments, useDeductions, useEscrows, usePayees, usePaySave } from "./queries.js";
import { AdjustmentRows, StatementRows } from "./Rows.js";

type Person = { id: string; name: string };

/** Everything about how one driver is paid. */
export function DriverPage() {
  const { id = "" } = useParams();
  const may = useCan();
  const { query, payees } = usePayees();
  const reads = may("drivers.get");
  return reads ? (
    <Known id={id} />
  ) : (
    <Reading query={query} what="Driver">
      <Pay driver={{ id, name: payees.find((one) => one.id === id)?.name ?? "Driver" }} />
    </Reading>
  );
}
function Known({ id }: { id: string }) {
  const query = useThing("driver", id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  const driver = query.data as Driver | undefined;
  return (
    <Reading query={query} what="Driver">
      {driver && <Pay driver={driver} profile={driver} />}
    </Reading>
  );
}

function Pay({ driver, profile }: { driver: Person; profile?: Driver }) {
  const { client } = useInstall().session;
  const may = useCan();
  const today = dayOf(useNow());
  const adjustments = useAdjustments(driver.id);
  const { payees } = usePayees();
  const every = useEvery();
  const statements = useQuery({
    queryKey: ["settlements", "driver", driver.id],
    refetchInterval: every,
    queryFn: () => client.settlements.list({ driverId: driver.id, limit: 50 }),
  });
  const title = `${driver.name}'s pay`;
  useTitle(title);
  const through = profile?.settlesThroughDriverId;
  const items = statements.data?.items ?? [];
  const has = items.some(({ status }) => status === "draft");
  return (
    <>
      <p>
        <Link to="/driver-pay/drivers">Drivers</Link>
      </p>
      <header className="top">
        <h1>{title}</h1>
        <div className="actions">
          {may("settlements.create") && !through && statements.data && !has && (
            <Opens main sheet={(close) => <StartOne driver={driver} close={close} />}>
              Start statement
            </Opens>
          )}
          {may("payAdjustments.create") && (
            <Opens sheet={(close) => <AddAdjustment driver={driver} close={close} />}>Add adjustment</Opens>
          )}
        </div>
      </header>
      {through && (
        <p className="old">
          Pays to{" "}
          <Link to={`/driver-pay/drivers/${through}`}>
            {payees.find(({ id }) => id === through)?.name ?? "another driver"}
          </Link>
          's statements.
        </p>
      )}
      <div className="trip">
        <div>
          <Reading query={statements} what="Statements">
            <StatementRows
              title="Statements"
              statements={items}
              today={today}
              named={false}
              whole={!statements.data?.nextCursor}
              empty="None yet."
            />
            {statements.data?.nextCursor && (
              <p className="muted">Showing the newest. See Statements for older ones.</p>
            )}
          </Reading>
          <Reading query={adjustments} what="Adjustments">
            <AdjustmentRows
              adjustments={adjustments.data?.adjustments ?? []}
              more={adjustments.data?.more}
              today={today}
              empty="None pending."
            />
          </Reading>
          <DriverBonuses driver={driver} />
          <DriverDays driver={driver} paid={!profile || (profile.classification === "company" && !through)} />
        </div>
        <div>
          {profile && <DriverRates driver={profile} />}
          {profile && <DriverPerDiem driver={profile} />}
          {profile && <DriverMinimum driver={profile} />}
          <Deductions driver={driver} />
          <Escrows driver={driver} />
        </div>
      </div>
    </>
  );
}

/** Rates as they count, each with where it comes from when it isn't one's own. */
export function RateFacts({ own, under }: { own: Rates; under?: Rates | undefined }) {
  const method = own.payMethod ?? under?.payMethod ?? "per_mile";
  return (
    <dl className="facts">
      <div>
        <dt>Paid</dt>
        <dd>
          {METHODS[method]}
          {own.payMethod === null && under?.payMethod && " (terminal's)"}
        </dd>
      </div>
      {USED[method].map((rate) => {
        const value = own[rate] ?? under?.[rate];
        return (
          <div key={rate}>
            <dt>{RATES[rate].label}</dt>
            <dd>
              {typeof value === "number" ? rateSays(rate, value) : "Not set"}
              {own[rate] === null && typeof value === "number" && " (terminal's)"}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function DriverRates({ driver }: { driver: Driver }) {
  const on = useOn();
  const may = useCan();
  const holds = useHolds();
  const terminals = useTerminals();
  if (!driver.payRates) return null;
  const terminal = terminals.data?.find(({ id }) => id === driver.terminalId);
  // What a driver has no rate of their own for is the terminal's, so without those nothing here is sure.
  if (driver.terminalId && !terminal)
    return (
      <section className="card">
        <h2>Rates</h2>
        {terminals.isLoading ? (
          <p className="muted">Loading…</p>
        ) : (
          <p className="old">{driver.name}'s rates are unavailable: terminal rates couldn't be loaded.</p>
        )}
      </section>
    );
  return (
    <section className="card">
      <h2>Rates</h2>
      <RateFacts own={driver.payRates} under={terminal?.payRates} />
      {may("drivers.update") && holds("pay:write") && on("driver_pay") && (
        <div className="actions">
          <Opens sheet={(close) => <RatesForm driver={driver} terminal={terminal} close={close} />}>
            Edit rates
          </Opens>
        </div>
      )}
    </section>
  );
}

export function Deductions({ driver }: { driver: Person }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const today = dayOf(useNow());
  const query = useDeductions(driver.id);
  const save = usePaySave(({ id, archived }: { id: string; archived: boolean }, idempotencyKey) =>
    client.payDeductions.update(id, { archived }, { idempotencyKey }),
  );
  const all = query.data ?? [];
  const over = (one: (typeof all)[number]) =>
    one.archived || one.remaining === 0 || (!!one.endsOn && one.endsOn < today);
  const shown = [...all.filter((one) => !over(one)), ...all.filter(over)];
  return (
    <section className="card list">
      <h2>Recurring deductions</h2>
      <Reading query={query} what="Deductions">
        {!all.length && <p className="muted">None.</p>}
        <ul>
          {shown.map((deduction) => {
            const about = `, ${TAKES[deduction.kind]} ${deduction.description ?? ""}`;
            return (
              <li key={deduction.id}>
                <div className="split">
                  <strong>{TAKES[deduction.kind]}</strong>
                  <span className="amount">{money(deduction.amount)}</span>
                </div>
                <p className="muted">
                  {deduction.description && `${deduction.description}. `}
                  {deductionSays(deduction)}.
                  {deduction.archived
                    ? " Stopped."
                    : deduction.remaining === 0
                      ? " Paid off."
                      : deduction.endsOn
                        ? ` ${deduction.endsOn < today ? "Ended" : "Ends"} ${dayFull(deduction.endsOn, today)}.`
                        : deduction.startsOn > today && ` Starts ${dayFull(deduction.startsOn, today)}.`}
                </p>
                {may("payDeductions.update") && (
                  <div className="actions">
                    {!deduction.archived && (
                      <Opens
                        about={about}
                        sheet={(close) => (
                          <DeductionForm driver={driver} deduction={deduction} close={close} />
                        )}
                      >
                        Edit
                      </Opens>
                    )}
                    <button
                      type="button"
                      className="button quiet"
                      disabled={save.isPending || !online}
                      onClick={() => save.mutate({ id: deduction.id, archived: !deduction.archived })}
                    >
                      <Glyph>{deduction.archived ? "Resume" : "Stop"}</Glyph>
                      <span className="hidden">{about}</span>
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {save.error && (
          <p className="problem" role="alert">
            {save.error.message}
          </p>
        )}
        {may("payDeductions.create") && (
          <div className="actions">
            <Opens sheet={(close) => <DeductionForm driver={driver} close={close} />}>Add deduction</Opens>
          </div>
        )}
      </Reading>
    </section>
  );
}

const MOVED = {
  deposit: "Paid in",
  withdrawal: "Paid out",
  interest: "Interest",
  opening: "Opening balance",
};

export function Escrows({ driver }: { driver: Person }) {
  const may = useCan();
  const query = useEscrows(driver.id);
  // Company drivers have none, so their page doesn't ask about it unless somebody may open one.
  if (query.data && !query.data.length && !may("escrowAccounts.create")) return null;
  return (
    <section className="card list">
      <h2>Escrow</h2>
      <Reading query={query} what="Escrow accounts">
        {!query.data?.length && <p className="muted">No escrow accounts.</p>}
        <ul>
          {query.data?.map((escrow) => (
            <OneEscrow key={escrow.id} driver={driver} escrow={escrow} />
          ))}
        </ul>
        {may("escrowAccounts.create") && (
          <div className="actions">
            <Opens sheet={(close) => <EscrowForm driver={driver} close={close} />}>Open account</Opens>
          </div>
        )}
      </Reading>
    </section>
  );
}

function OneEscrow({ driver, escrow }: { driver: Person; escrow: Escrow }) {
  const { client } = useInstall().session;
  const may = useCan();
  const today = dayOf(useNow());
  const about = `, ${escrow.name}`;
  const writes = may("escrowAccounts.update");
  return (
    <li>
      <div className="split">
        <strong>{escrow.name}</strong>
        <span className="amount">{money(escrow.balance)}</span>
      </div>
      <p className="muted">
        {escrow.closedOn
          ? `Closed ${dayFull(escrow.closedOn, today)}`
          : escrow.targetAmount
            ? `Target ${money(escrow.targetAmount)}${escrow.balance >= escrow.targetAmount ? " (reached, deposits stopped)" : ""}`
            : "No target"}
        {!escrow.closedOn &&
          !!escrow.minimumAmount &&
          escrow.balance < escrow.minimumAmount &&
          `. Below the ${money(escrow.minimumAmount)} minimum`}
      </p>
      <Entries escrow={escrow} today={today} />
      {writes && (
        <div className="actions">
          {escrow.closedOn ? (
            <Opens
              about={about}
              sheet={(close) => (
                <Sure
                  reads={PAY}
                  title={`Reopen ${escrow.name}?`}
                  submit="Reopen"
                  dismiss="Cancel"
                  words="Deposits can resume."
                  done={`${escrow.name} is open again.`}
                  change={(idempotencyKey) =>
                    client.escrowAccounts.update(escrow.id, { closedOn: null }, { idempotencyKey })
                  }
                  close={close}
                />
              )}
            >
              Reopen
            </Opens>
          ) : (
            <>
              <Opens
                about={about}
                sheet={(close) => <EscrowForm driver={driver} escrow={escrow} close={close} />}
              >
                Edit
              </Opens>
              {may("escrowAccounts.entries.create") && (
                <Opens about={about} sheet={(close) => <EscrowEntry escrow={escrow} close={close} />}>
                  Add interest or opening balance
                </Opens>
              )}
              {escrow.balance === 0 && (
                <Opens
                  about={about}
                  sheet={(close) => (
                    <Sure
                      reads={PAY}
                      title={`Close ${escrow.name}?`}
                      submit="Close"
                      dismiss="Cancel"
                      words="No more deposits. History is kept."
                      done={`${escrow.name} closed.`}
                      change={(idempotencyKey) =>
                        client.escrowAccounts.update(escrow.id, { closedOn: today }, { idempotencyKey })
                      }
                      close={close}
                    />
                  )}
                >
                  Close
                </Opens>
              )}
            </>
          )}
        </div>
      )}
    </li>
  );
}

function Entries({ escrow, today }: { escrow: Escrow; today: string }) {
  const { client } = useInstall().session;
  const query = useQuery({
    queryKey: ["pay", "escrow", "one", escrow.id],
    queryFn: () => client.escrowAccounts.get(escrow.id),
  });
  const entries = query.data?.entries ?? [];
  if (!entries.length) return null;
  return (
    <details>
      <summary>Transactions</summary>
      <ul className="parts">
        {entries.map((entry) => (
          <li key={entry.id} className="split">
            <span>
              {dayFull(entry.occurredOn, today)}, {MOVED[entry.kind].toLowerCase()}
              {entry.note && `. ${entry.note}`}
            </span>
            <span>{money(entry.amount)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
