import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useInstall } from "../app.js";
import { type Expense, nameSays } from "../expenses/model.js";
import { useFleetClock } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { addDays, dayFull } from "../time.js";
import { useCan } from "../trips/queries.js";
import { Paged, usePages } from "../ui/Pages.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Refusal, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { PlainTable } from "../ui/Table.js";
import { charges, type Loaded, type Toll } from "./model.js";
import { orNone, READS, useTollSave } from "./queries.js";
import { useTollColumns } from "./Tolls.js";

/** Whether an expense is made of tolls, or had them put under it. Undefined until it is known. */
export function useTollsOf(expense: Pick<Expense, "id" | "category"> | undefined) {
  const { client } = useInstall().session;
  const may = useCan()("tolls.listCharges");
  const asks = may && expense?.category === "toll";
  const query = useQuery({
    queryKey: ["tolls", "of", expense?.id ?? ""],
    enabled: asks,
    queryFn: ({ signal }) =>
      client.tolls
        .listCharges({ expenseId: expense?.id ?? "", limit: 1 }, { signal })
        .then(({ items }) => items)
        .catch(orNone),
  });
  const first = query.data?.[0];
  return {
    // Nothing to wait for where there can't be any.
    query: asks ? query : { ...query, data: null },
    held: first ? (first.attached ? ("attached" as const) : ("booked" as const)) : undefined,
  };
}

/** The tolls an expense is made of, plaza by plaza. */
export function TollsOf({ expense }: { expense: Expense }) {
  return useTollsOf(expense).held ? <List expense={expense} /> : null;
}

function List({ expense }: { expense: Expense }) {
  const { client } = useInstall().session;
  const may = useCan();
  const { when, plaza, vehicle, read, amount } = useTollColumns();
  const { held } = useTollsOf(expense);
  const list = usePages<Toll>({
    queryKey: ["tolls", "charges", "expense", expense.id],
    local: true,
    read: (paging, options) => client.tolls.listCharges({ expenseId: expense.id, ...paging }, options),
  });
  // One made for a truck names it already.
  const several = list.rows.some(({ truckId }) => truckId !== expense.truckId);
  return (
    <section className="card">
      <header className="top">
        <h2>Tolls{!!list.total && ` (${list.total.toLocaleString("en-US")})`}</h2>
        {held === "attached" && may("tolls.takeOffExpense") && (
          <div className="actions">
            <Opens
              sheet={(close) => (
                <Sure
                  title="Take tolls off this expense?"
                  submit="Take off"
                  dismiss="Cancel"
                  words="The expense keeps its amount. The tolls can then go into another expense."
                  done="Tolls taken off."
                  reads={READS}
                  change={() => client.tolls.takeOffExpense(expense.id)}
                  close={close}
                />
              )}
            >
              Remove tolls
            </Opens>
          </div>
        )}
      </header>
      <Paged list={list} what="Tolls">
        <PlainTable
          title="Tolls"
          rows={list.rows}
          columns={[when, plaza, ...(several ? [vehicle] : []), read, amount]}
        />
      </Paged>
    </section>
  );
}

/** Puts a statement's tolls under the one expense it was entered as before. */
export function StatementUnder(props: { statement: Loaded; name: string; close: () => void }) {
  const { statement, name, close } = props;
  const { client } = useInstall().session;
  const query = useQuery({
    queryKey: ["tolls", "under", statement.id],
    staleTime: 0,
    queryFn: async ({ signal }) => {
      let sum = 0;
      let count = 0;
      let [from, to] = ["9999", ""];
      const open = { importId: statement.id, status: "open", limit: 200 } as const;
      for await (const toll of client.tolls.listChargesAll(open, { signal })) {
        sum += Math.round(toll.amount * 100);
        count++;
        if (toll.occurredOn < from) from = toll.occurredOn;
        if (toll.occurredOn > to) to = toll.occurredOn;
      }
      const same: Expense[] = [];
      if (count) {
        const ask = {
          category: "toll",
          paidBy: "company",
          from: addDays(from, -31),
          to: addDays(to, 92),
        } as const;
        for await (const one of client.expenses.listAll({ ...ask, limit: 200 }, { signal }))
          if (one.status !== "voided" && Math.round(one.amount * 100) === sum) same.push(one);
      }
      return { amount: sum / 100, count, same };
    },
  });
  const data = query.isFetchedAfterMount ? query.data : undefined;
  return (
    <ReadingSheet query={{ ...query, data }} what="Expenses" close={close}>
      {data &&
        (data.same.length ? (
          <Choose statement={statement} name={name} data={data} close={close} />
        ) : (
          <Refusal title={`Put ${name} under an expense`} close={close}>
            <p>
              {data.count
                ? `No company-paid toll expense of ${money(data.amount)} found. The amounts must match.`
                : "All its tolls are in expenses already."}
            </p>
          </Refusal>
        ))}
    </ReadingSheet>
  );
}

function Choose(props: {
  statement: Loaded;
  name: string;
  data: { amount: number; count: number; same: Expense[] };
  close: () => void;
}) {
  const { statement, name, data, close } = props;
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const [id, setId] = useState(data.same.length === 1 ? (data.same[0]?.id ?? "") : "");
  const save = useTollSave((expenseId: string, idempotencyKey) =>
    client.tolls.putUnderExpense(expenseId, { importId: statement.id }, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Put ${name} under an expense`}
      submit="Put under expense"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(id, {
          onSuccess: () => {
            say("Tolls added to the expense.");
            close();
          },
        })
      }
    >
      <p>
        {charges(data.count)}, {money(data.amount)}. For a statement already entered as one expense.
      </p>
      <fieldset className="ticks">
        <legend>Expense</legend>
        {data.same.map((expense) => (
          <label key={expense.id}>
            <input
              type="radio"
              name="expense"
              required
              checked={id === expense.id}
              onChange={() => setId(expense.id)}
            />
            {[nameSays(expense), expense.vendor, dayFull(expense.incurredOn, today)]
              .filter(Boolean)
              .join(", ")}
          </label>
        ))}
      </fieldset>
    </Sheet>
  );
}
