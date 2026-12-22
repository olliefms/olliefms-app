import type { ReactNode } from "react";
import { Link } from "react-router";
import { money } from "../loads/model.js";
import { dayFull } from "../time.js";
import { CATEGORIES, type Expense, expenseSays } from "./model.js";

/** Who or what an expense was for, as far as this person is told. */
export const whose = (expense: Expense, names: Map<string, string>): string =>
  [expense.driverId, expense.truckId, expense.trailerId]
    .flatMap((id) => (id ? (names.get(id) ?? []) : []))
    .join(", ");

/** Expenses under one heading. */
export function ExpenseRows(props: {
  title: string;
  expenses: Expense[];
  today: string;
  names: Map<string, string>;
  empty?: string;
  /** More of what somebody has to know about one, under its row. */
  note?: (expense: Expense) => ReactNode;
}) {
  const { title, expenses, today, names, empty, note } = props;
  if (!expenses.length && !empty) return null;
  return (
    <section className="card list loads">
      <h2>
        {title}
        {expenses.length > 0 && ` (${expenses.length})`}
      </h2>
      {!expenses.length && <p className="muted">{empty}</p>}
      <ul>
        {expenses.map((expense) => {
          const says = expenseSays(expense);
          return (
            <li key={expense.id} className="load">
              <span>
                <Link to={`/expenses/${expense.id}`}>
                  <strong>
                    {CATEGORIES[expense.category]}
                    {expense.vendor && `, ${expense.vendor}`}
                  </strong>
                </Link>
                <span className="muted">{whose(expense, names)}</span>
              </span>
              <span className={`say tone-${says.tone}`}>{says.title}</span>
              <span className="muted">{dayFull(expense.incurredOn, today)}</span>
              <span className="amount">{money(expense.amount)}</span>
              {note && <div className="note-row">{note(expense)}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
