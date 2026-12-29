import type { ReactNode } from "react";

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
  /** Buttons need no heading to be seen, only to be heard. */
  acts?: boolean;
}

/** Records in a table, on a phone a few short lines for each. */
export function PlainTable<T extends { id: string }>(props: {
  title: string;
  columns: Column<T>[];
  rows: T[];
}) {
  const { title, columns, rows } = props;
  const head = columns.find((column) => column.head) ?? columns[0];
  return (
    <table className="rows units">
      <caption className="hidden">{title}</caption>
      <thead>
        <tr>
          {columns.map(({ name, amount, acts }) => (
            <th key={name} scope="col" className={amount ? "amount" : undefined}>
              {acts ? <span className="hidden">{name}</span> : name}
            </th>
          ))}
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

/** A full list in its card, or one line where there is nothing. */
export function Table<T extends { id: string }>(props: {
  title: string;
  columns: Column<T>[];
  rows: T[];
  empty: string;
  children?: ReactNode;
}) {
  const { title, columns, rows, empty, children } = props;
  return (
    <div className="card scroll">
      {rows.length > 0 ? (
        <PlainTable title={title} columns={columns} rows={rows} />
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
