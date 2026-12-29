import { useEffect, useState } from "react";

/**
 * A form's list of rows that can be added to, changed, moved and removed. Give each row's element
 * `rowId`. Where every row can go, `around` is the id of what then takes the keyboard.
 */
export function useRows<T extends { key: string }>(first: T[] | (() => T[]), around = "") {
  const [rows, setRows] = useState(first);
  // The button that was pressed can go with its row, so the keyboard is put on the row that is meant.
  const [focus, setFocus] = useState<{ row: string | undefined }>();
  useEffect(() => {
    if (focus) document.getElementById(focus.row ? rowId(focus.row) : around)?.focus();
  }, [focus, around]);
  return {
    rows,
    add: (...more: T[]) => setRows((all) => [...all, ...more]),
    /** Adds one and puts the keyboard on it, which the button that adds can't keep once there are enough. */
    addHere: (row: T) => {
      setRows((all) => [...all, row]);
      setFocus({ row: row.key });
    },
    set: (key: string, change: Partial<T>) =>
      setRows((all) => all.map((row) => (row.key === key ? { ...row, ...change } : row))),
    move: (i: number, by: number) => {
      const next = [...rows];
      next.splice(i + by, 0, ...next.splice(i, 1));
      setRows(next);
      setFocus({ row: rows[i]?.key });
    },
    replace: (all: T[]) => setRows(all),
    remove: (key: string) => {
      const i = rows.findIndex((row) => row.key === key);
      setFocus({ row: (rows[i - 1] ?? rows[i + 1])?.key });
      setRows(rows.filter((row) => row.key !== key));
    },
  };
}
export const rowId = (key: string) => `row-${key}`;

export const sameRows = (a: { key: string }[], b: { key: string }[]) =>
  a.length === b.length && a.every((row, i) => row.key === b[i]?.key);
