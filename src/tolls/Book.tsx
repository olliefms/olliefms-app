import type { Body } from "@olliefms/sdk";
import { useQueries, useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { nameSays } from "../expenses/model.js";
import { useFleetClock, useNames } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { Outdated } from "../save.js";
import { dayFull } from "../time.js";
import { useCan, useEvery } from "../trips/queries.js";
import { Pager, usePiece } from "../ui/Pages.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Refusal } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { Table } from "../ui/Table.js";
import { type Booked, fitting, holds, leftSays, type TollGroup, unitOf } from "./model.js";
import { READS, useAccounts, useTollSave } from "./queries.js";
import { TripName } from "./TripName.js";

type Which = Pick<Body<"tolls.book">, "accountId">;

/** The expenses that tolls would make now. Nothing is made by asking. */
export function useReady(which: Which) {
  const { client } = useInstall().session;
  const allowed = useCan()("tolls.book");
  return useQuery({
    queryKey: ["tolls", "ready", which],
    enabled: allowed,
    refetchInterval: useEvery(),
    queryFn: ({ signal }) => client.tolls.book({ ...which, dryRun: true }, { signal }),
  });
}

export function BookTolls() {
  const ready = useReady({});
  useTitle("Create toll expenses");
  return (
    <>
      <p>
        <Link to="/expenses/tolls">Tolls</Link>
      </p>
      <header className="top">
        <h1>Create toll expenses</h1>
      </header>
      <Reading query={ready} what="Tolls">
        {ready.data && <Groups booked={ready.data} />}
      </Reading>
    </>
  );
}

const asOne = ({ groups }: Booked) =>
  JSON.stringify(groups.map(({ expenseId: _, ...group }) => JSON.stringify(group)).sort());

function Groups({ booked }: { booked: Booked }) {
  const { client } = useInstall().session;
  const go = useNavigate();
  const online = useOnline();
  const names = useNames();
  const { today } = useFleetClock();
  const { groups, amount, left } = booked;
  const accounts = useAccounts().data ?? [];
  const [anyway, setAnyway] = useState(false);
  const list = usePiece(groups.map((group, i) => ({ ...group, id: String(i) })));
  const doubtful = [...new Set(groups.flatMap(({ perhapsEntered }) => perhapsEntered))];
  const [sent] = useState<{ key?: string }>({});
  const save = useTollSave(async ({ seen, evenIfEntered }: { seen: string; evenIfEntered: boolean }, key) => {
    // Others can load a statement or settle a toll meanwhile. The same request again after a lost answer
    // finds nothing left to book, and the server says again what it made.
    if (sent.key !== key && asOne(await client.tolls.book({ dryRun: true })) !== seen)
      throw new Outdated("The tolls changed. Nothing was created. Check the list again.");
    sent.key = key;
    return client.tolls.book({ evenIfEntered }, { idempotencyKey: key });
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      { seen: asOne(booked), evenIfEntered: anyway },
      {
        onSuccess: ({ groups: made, amount: sum }) => {
          say(
            `${made.length} expense${made.length === 1 ? "" : "s"} created, ${money(sum)}. Pending review.`,
          );
          go("/expenses");
        },
      },
    );
  };
  const waits = leftSays(left);
  return (
    <form onSubmit={submit}>
      {waits && (
        <p className="old">
          Not included: {waits}. <Link to="/expenses/tolls">Review tolls</Link>
        </p>
      )}
      <Doubles ids={doubtful} groups={groups} />
      <Table
        title="Expenses to create"
        empty="No tolls ready for expenses."
        rows={list.rows}
        columns={[
          {
            name: "Vehicle",
            cell: (group) => {
              const unit = unitOf(group);
              return unit
                ? (names.get(unit.id) ?? (unit.kind === "truck" ? "Truck" : "Trailer"))
                : ["Account fees", accounts.find(({ id }) => id === group.accountId)?.name]
                    .filter(Boolean)
                    .join(", ");
            },
          },
          { name: "Driver", cell: ({ driverId }) => driverId && names.get(driverId) },
          { name: "Trip", cell: ({ tripId }) => tripId && <TripName id={tripId} /> },
          {
            name: "Dates",
            cell: ({ from, to }) =>
              from === to ? dayFull(from, today) : `${dayFull(from, today)} to ${dayFull(to, today)}`,
          },
          { name: "Charges", amount: true, cell: ({ charges }) => charges.toLocaleString("en-US") },
          { name: "Amount", amount: true, cell: (group) => money(group.amount) },
        ]}
      />
      <Pager list={list} what="expenses" />
      {groups.length > 0 && (
        <>
          <p>
            Total <strong>{money(amount)}</strong>. Each goes to review like any other expense.
          </p>
          {doubtful.length > 0 && (
            <div className="ticks">
              <label>
                <input
                  type="checkbox"
                  required
                  checked={anyway}
                  onChange={(e) => setAnyway(e.target.checked)}
                />
                These are different tolls from the expenses above
              </label>
            </div>
          )}
          {save.error && (
            <p className="problem" role="alert">
              {save.error.message}
            </p>
          )}
          <div className="actions">
            <button type="submit" className="button" disabled={!online || save.isPending}>
              {save.isPending
                ? "Saving…"
                : `Create ${groups.length} expense${groups.length === 1 ? "" : "s"}`}
            </button>
            <Link className="button quiet" to="/expenses/tolls">
              Cancel
            </Link>
          </div>
        </>
      )}
    </form>
  );
}

/** Toll expenses entered as one sum before, which may be this same money. */
function Doubles({ ids, groups }: { ids: string[]; groups: TollGroup[] }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const queries = useQueries({
    queries: ids.map((id) => ({ queryKey: ["expenses", "one", id], queryFn: () => client.expenses.get(id) })),
  });
  if (!ids.length) return null;
  return (
    <section className="card list">
      <h2>May already be entered</h2>
      <ul>
        {queries.map(({ data: expense }, i) =>
          expense ? (
            <li key={ids[i]}>
              <Link to={`/expenses/${expense.id}`}>{nameSays(expense)}</Link>
              <span className="muted">
                {" "}
                {[expense.vendor, dayFull(expense.incurredOn, today)].filter(Boolean).join(", ")}
              </span>{" "}
              <Opens
                about={` ${nameSays(expense)}`}
                sheet={(close) => <UnderSheet expense={expense} groups={groups} close={close} />}
              >
                Put under an expense
              </Opens>
            </li>
          ) : null,
        )}
      </ul>
    </section>
  );
}

function UnderSheet(props: {
  expense: { id: string; amount: number; category: string };
  groups: TollGroup[];
  close: () => void;
}) {
  const { expense, groups, close } = props;
  const { client } = useInstall().session;
  const fits = fitting(groups, expense);
  const about = groups.filter(({ perhapsEntered }) => perhapsEntered.includes(expense.id));
  if (!fits)
    return (
      <Refusal title="Amounts don't match" close={close}>
        <p>
          The expense is {money(expense.amount)} and these tolls come to{" "}
          {money(about.reduce((sum, group) => sum + Math.round(group.amount * 100), 0) / 100)}.
        </p>
        <p>If they are the same tolls, correct the expense's amount first. Otherwise, create new expenses.</p>
      </Refusal>
    );
  const count = fits.reduce((sum, { charges }) => sum + charges, 0);
  return (
    <Sure
      title="Put tolls under this expense?"
      submit="Put under expense"
      dismiss="Cancel"
      words={`${count} charge${count === 1 ? "" : "s"}, ${money(expense.amount)}. No new expense is created for them.`}
      done="Tolls added to the expense."
      reads={READS}
      change={async (idempotencyKey) => {
        const chargeIds: string[] = [];
        for (const group of fits) {
          const { accountId, truckId, trailerId, tripId, driverId, from, to } = group;
          const ask = {
            accountId,
            status: "open" as const,
            from,
            to,
            limit: 200,
            ...(truckId ? { truckId } : {}),
            ...(trailerId ? { trailerId } : {}),
            ...(tripId ? { tripId } : {}),
          };
          for await (const toll of client.tolls.listChargesAll(ask))
            if (
              toll.truckId === truckId &&
              toll.trailerId === trailerId &&
              toll.tripId === tripId &&
              toll.driverId === driverId &&
              toll.review !== "disputed" &&
              !holds(toll) &&
              !chargeIds.includes(toll.id)
            )
              chargeIds.push(toll.id);
        }
        return client.tolls.putUnderExpense(expense.id, { chargeIds }, { idempotencyKey });
      }}
      close={close}
    />
  );
}
