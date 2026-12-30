import { type Body, OllieApiError } from "@olliefms/sdk";
import { useQueries, useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { nameSays } from "../expenses/model.js";
import { useFleetClock, useNames } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { Outdated, refused } from "../save.js";
import { dayFull } from "../time.js";
import { useCan, useEvery } from "../trips/queries.js";
import { Pager, usePiece } from "../ui/Pages.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Refusal } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { Table } from "../ui/Table.js";
import { type Booked, fitting, holds, leftSays, unitOf } from "./model.js";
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

interface Asked {
  seen: string;
  expected: number | undefined;
  evenIfEntered: boolean;
}

/** Why nothing was created, where the tolls changed at the last moment. */
function bookingSays(e: Error): Error {
  if (!(e instanceof OllieApiError) || e.code !== "toll-state") return e;
  const { amount, expenseIds } = e.body as { amount?: number; expenseIds?: string[] };
  if (expenseIds) return new Outdated("Some of these may already be entered. Check the list again.");
  if (amount !== undefined)
    return new Outdated(`The tolls now come to ${money(amount)}. Check the list again.`);
  return e;
}

function Groups({ booked }: { booked: Booked }) {
  const { client } = useInstall().session;
  const go = useNavigate();
  const online = useOnline();
  const names = useNames();
  const { today } = useFleetClock();
  const { groups, amount, left } = booked;
  const accounts = useAccounts().data ?? [];
  const list = usePiece(groups.map((group, i) => ({ ...group, id: String(i) })));
  const doubtful = [...new Set(groups.flatMap(({ perhapsEntered }) => perhapsEntered))];
  // Said of these, and not of another that turns up later.
  const doubts = [...doubtful].sort().join();
  const [ticked, setTicked] = useState("");
  const anyway = !!doubts && ticked === doubts;
  const [sent, setSent] = useState(false);
  const save = useTollSave(async ({ seen, expected, evenIfEntered }: Asked, key) => {
    // Others can load a statement or settle a toll meanwhile, and a first try whose answer was lost can
    // have gone through.
    if (asOne(await client.tolls.book({ dryRun: true })) !== seen)
      throw new Outdated(`The tolls changed. ${sent ? "" : "Nothing was created. "}Check the list again.`);
    try {
      return await client.tolls.book(
        { evenIfEntered, ...(expected === undefined ? {} : { expectedAmount: expected }) },
        { idempotencyKey: key },
      );
    } catch (e) {
      if (!refused(e as Error)) setSent(true);
      throw bookingSays(e as Error);
    }
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(
      {
        seen: asOne(booked),
        // A server that doesn't name a group's tolls refuses this too.
        expected: groups[0]?.chargeIds ? amount : undefined,
        evenIfEntered: anyway,
      },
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
      <Doubles ids={doubtful} booked={booked} />
      {save.error && (
        <p className="problem" role="alert">
          {refused(save.error) && !sent ? (
            save.error.message
          ) : (
            <>
              {save.error.message} The expenses may already be created. Check{" "}
              <Link to="/expenses/all">All expenses</Link> first.
            </>
          )}
        </p>
      )}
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
                  onChange={(e) => setTicked(e.target.checked ? doubts : "")}
                />
                These are different tolls from the expenses above
              </label>
            </div>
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
function Doubles({ ids, booked }: { ids: string[]; booked: Booked }) {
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
        {queries.map(({ data: expense, isError }, i) =>
          expense ? (
            <li key={ids[i]}>
              <Link to={`/expenses/${expense.id}`}>{nameSays(expense)}</Link>
              <span className="muted">
                {" "}
                {[expense.vendor, dayFull(expense.incurredOn, today)].filter(Boolean).join(", ")}
              </span>{" "}
              <Opens
                about={` ${nameSays(expense)}`}
                sheet={(close) => <UnderSheet expense={expense} booked={booked} close={close} />}
              >
                Put under an expense
              </Opens>
            </li>
          ) : isError ? (
            <li key={ids[i]}>One expense couldn't be read. Check your connection and reload.</li>
          ) : null,
        )}
      </ul>
    </section>
  );
}

function UnderSheet(props: {
  expense: { id: string; amount: number; category: string };
  booked: Booked;
  close: () => void;
}) {
  const { expense, booked, close } = props;
  const { groups } = booked;
  const waits = leftSays(booked.left);
  const [found] = useState<{ ids?: string[] }>({});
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
        <p>
          {waits
            ? `Settle the tolls that wait first: ${waits}. They may be part of it.`
            : "If they are the same tolls, correct the expense's amount first. Otherwise, create new expenses."}
        </p>
      </Refusal>
    );
  const put = async (chargeIds: string[], idempotencyKey: string) => {
    try {
      return await client.tolls.putUnderExpense(expense.id, { chargeIds }, { idempotencyKey });
    } catch (e) {
      if (refused(e as Error)) found.ids = undefined;
      throw e;
    }
  };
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
        // The same ones again after a lost answer: by then they can be in the expense and no longer open.
        if (found.ids) return put(found.ids, idempotencyKey);
        // The page's list can be a minute old, and the server doesn't ask whose tolls they are.
        const now = fitting((await client.tolls.book({ dryRun: true })).groups, expense);
        if (!now || JSON.stringify(now) !== JSON.stringify(fits))
          throw new Outdated("The tolls changed. Nothing was added. Check the list again.");
        const chargeIds: string[] = [];
        let sum = 0;
        for (const group of fits) {
          if (group.chargeIds) {
            chargeIds.push(...group.chargeIds);
            sum += Math.round(group.amount * 100);
            continue;
          }
          // An older server doesn't say which tolls these are.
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
            ) {
              chargeIds.push(toll.id);
              sum += Math.round(toll.amount * 100);
            }
        }
        if (chargeIds.length !== count || sum !== Math.round(expense.amount * 100))
          throw new Outdated(
            "Money back from another trip or statement is part of these. Put the whole statement under the expense, from its account.",
          );
        found.ids = chargeIds;
        return put(chargeIds, idempotencyKey);
      }}
      close={close}
    />
  );
}
