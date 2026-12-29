import type { ReactNode } from "react";
import { pressed, type Sorting } from "./Pages.js";

/** What is wrong with a record, right under its name: beside another one it would read as that one's. */
export const Flag = ({ children }: { children: ReactNode }) => <span className="flag late">{children}</span>;

export interface Column<T> {
  name: string;
  /** Nothing at all leaves the cell out on a phone. */
  cell: (row: T) => ReactNode;
  /** Names the row. The first column does unless another says so. */
  head?: boolean;
  /** Lined up on the right, to be compared down the column. */
  amount?: boolean;
  /** The field the server sorts it by. */
  sort?: string;
  /** Buttons need no heading to be seen, only to be heard. */
  acts?: boolean;
}

/** Records in a table, on a phone a few short lines for each. */
export function PlainTable<T extends { id: string }>(props: {
  title: string;
  columns: Column<T>[];
  rows: T[];
  sorting?: Sorting | undefined;
}) {
  const { title, columns, rows, sorting } = props;
  const head = columns.find((column) => column.head) ?? columns[0];
  return (
    <table className="rows units">
      <caption className="hidden">{title}</caption>
      <thead>
        <tr>
          {columns.map(({ name, amount, acts, sort }) => {
            const down = sorting?.by === `-${sort}`;
            const up = sorting?.by === sort;
            return (
              <th
                key={name}
                scope="col"
                className={amount ? "amount" : undefined}
                aria-sort={sort && up ? "ascending" : sort && down ? "descending" : undefined}
              >
                {acts ? (
                  <span className="hidden">{name}</span>
                ) : sort && sorting?.fields.includes(sort) ? (
                  <button type="button" className="sorts" onClick={() => sorting.set(pressed(sorting, sort))}>
                    {name}
                    <span aria-hidden="true">{up ? "▲" : down ? "▼" : ""}</span>
                  </button>
                ) : (
                  name
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            {columns.map((column) => {
              const { name, cell, amount, acts } = column;
              return column === head ? (
                <th key={name} scope="row">
                  {cell(row)}
                </th>
              ) : (
                <td
                  key={name}
                  data-label={acts ? undefined : name}
                  className={amount ? "amount" : acts ? "acts" : undefined}
                >
                  {cell(row)}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The headings' part on a phone, where a table shows none. */
function SortBox<T>({ columns, sorting }: { columns: Column<T>[]; sorting: Sorting }) {
  return (
    <label className="field sortbox">
      Sort
      <select value={sorting.by} onChange={(e) => sorting.set(e.target.value)}>
        <option value="">Default</option>
        {columns.flatMap(({ name, sort }) =>
          sort && sorting.fields.includes(sort)
            ? [
                <option key={sort} value={sort}>
                  {name} ▲
                </option>,
                <option key={`-${sort}`} value={`-${sort}`}>
                  {name} ▼
                </option>,
              ]
            : [],
        )}
      </select>
    </label>
  );
}

/** A full list in its card, or one line where there is nothing. */
export function Table<T extends { id: string }>(props: {
  title: string;
  columns: Column<T>[];
  rows: T[];
  empty: string;
  sorting?: Sorting | undefined;
  children?: ReactNode;
}) {
  const { title, columns, rows, empty, sorting, children } = props;
  return (
    <div className="card scroll">
      {rows.length > 0 ? (
        <>
          {sorting && <SortBox columns={columns} sorting={sorting} />}
          <PlainTable title={title} columns={columns} rows={rows} sorting={sorting} />
        </>
      ) : (
        <p className="muted" role="status">
          {empty}
        </p>
      )}
      {children}
    </div>
  );
}

/** Several of something, or nothing at all. */
export const listed = (all: ReactNode[]): ReactNode =>
  all.length ? all.map((one, i) => [i > 0 && ", ", one]) : null;

/** How a record stands, in its tone. */
export const Say = ({ title, tone }: { title: ReactNode; tone: string }) => (
  <span className={`say tone-${tone}`}>{title}</span>
);
