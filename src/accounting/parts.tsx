import { OllieApiError } from "@olliefms/sdk";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { NotFound } from "../app.js";
import { useBoxes } from "../ui/boxes.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { type Account, type AccountType, accountName, BASES, type Basis, TYPES, writable } from "./model.js";
import { useAccounts, useBooks, useBooksSave } from "./queries.js";

const ORDER = Object.keys(TYPES) as AccountType[];

/** Chooses an account, those of one kind together. */
export function AccountBox(props: {
  label: string;
  value: string;
  onChange: (id: string) => void;
  types?: AccountType[];
  /** What leaving it empty means. Without this it has to be chosen. */
  none?: string;
  /** Accounts to offer instead of those a person may write to. */
  among?: Account[];
  /** The one account that makes no sense here. */
  except?: string;
}) {
  const { label, value, onChange, types, none } = props;
  const { data = [] } = useAccounts();
  const offered = (props.among ?? writable(data, types)).filter(({ id }) => id !== props.except);
  // One chosen before stays a choice, even where it wouldn't be offered now.
  const kept = value && !offered.some(({ id }) => id === value) && data.find(({ id }) => id === value);
  return (
    <label className="field">
      {label}
      <select required={none === undefined} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{none ?? "Choose an account"}</option>
        {kept && <option value={kept.id}>{accountName(kept)}</option>}
        {ORDER.map((type) => {
          const of = offered.filter((account) => account.type === type);
          return (
            of.length > 0 && (
              <optgroup key={type} label={TYPES[type]}>
                {of.map((account) => (
                  <option key={account.id} value={account.id}>
                    {accountName(account)}
                  </option>
                ))}
              </optgroup>
            )
          );
        })}
      </select>
    </label>
  );
}

/** Which way a report counts. Empty is the books' own. */
export function BasisBox({ value, onChange }: { value: string; onChange: (basis: string) => void }) {
  const own = useBooks().data?.basis;
  return (
    <label className="field">
      Money counts
      <select
        value={value in BASES ? value : (own ?? "accrual")}
        onChange={(e) => onChange(e.target.value === own ? "" : e.target.value)}
      >
        {Object.entries(BASES).map(([basis, words]) => (
          <option key={basis} value={basis}>
            {words}
          </option>
        ))}
      </select>
    </label>
  );
}
export const basisOf = (value: string | null): { basis?: Basis } =>
  value === "cash" || value === "accrual" ? { basis: value } : {};

/** Says when a report leaves something out. */
export function NotPosted({ count }: { count: number }) {
  if (!count) return null;
  return (
    <p className="old" role="status">
      {count === 1 ? "1 changed record isn't" : `${count} changed records aren't`} in these figures yet.{" "}
      <Link to="/accounting">See why</Link>
    </p>
  );
}

/** Asks for the reason of something that stays on record. */
export function ReasonSheet(props: {
  title: string;
  submit: string;
  words: string;
  done: string;
  label?: string;
  change: (reason: string, idempotencyKey: string) => Promise<unknown>;
  close: () => void;
}) {
  const boxes = useBoxes({ reason: "" });
  const save = useBooksSave(props.change);
  return (
    <Sheet
      title={props.title}
      submit={props.submit}
      busy={save.isPending}
      problem={save.error?.message}
      close={props.close}
      onSubmit={() =>
        save.mutate(boxes.typed("reason"), {
          onSuccess: () => {
            say(props.done);
            props.close();
          },
        })
      }
    >
      <p>{props.words}</p>
      {boxes.line("reason", props.label ?? "Why", { required: true, most: 500 })}
    </Sheet>
  );
}

/** One record's page: the way back, and what to say while it is read or when there is none. */
export function RecordPage<T>(props: {
  back: { to: string; words: string };
  query: Parameters<typeof Reading>[0]["query"] & { data: T | undefined };
  what: string;
  children: (data: T) => ReactNode;
}) {
  const { back, query, what, children } = props;
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to={back.to}>{back.words}</Link>
      </p>
      <Reading query={query} what={what}>
        {query.data !== undefined && children(query.data)}
      </Reading>
    </>
  );
}

export const Some = ({ what }: { what: string }) => (
  <p className="old">There are more {what} than are shown here. Narrow the search to find the rest.</p>
);
