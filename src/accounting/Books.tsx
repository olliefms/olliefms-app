import type { Body } from "@olliefms/sdk";
import { type FormEvent, useState } from "react";
import { Link, NavLink, useNavigate, useParams } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { plain } from "../problem.js";
import { openedOn, refused } from "../save.js";
import { addDays, dayFull, when } from "../time.js";
import { useAsked } from "../ui/asked.js";
import { useBoxes } from "../ui/boxes.js";
import { DAY, DayBox } from "../ui/DayBox.js";
import { download } from "../ui/download.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { rowId, useRows } from "../ui/rows.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import {
  type Account,
  type AccountType,
  accountName,
  BASES,
  type Basis,
  type Books,
  debitsLessCredits,
  type Entry,
  type EntryRow,
  entryProblem,
  freshEntryRow,
  monthEnd,
  monthName,
  monthStart,
  ONE_TYPE,
  type Rule,
  recordName,
  recordPath,
  ruleTypes,
  TYPES,
  yearStart,
} from "./model.js";
import { AccountBox, BasisBox, basisOf, NotPosted, ReasonSheet, RecordPage, Some } from "./parts.js";
import {
  type Journal,
  useAccountNames,
  useAccounts,
  useBooksSave,
  useCloses,
  useEntries,
  useEntry,
  useExports,
  useLedger,
  useRules,
  useTrialBalance,
  useWritesBooks,
} from "./queries.js";
import { ChangeBooks } from "./Setup.js";

const PARTS = {
  accounts: "Accounts",
  entries: "Journal",
  rules: "What goes where",
  closes: "Closed months",
};
export function BooksViews({ part, books }: { part: keyof typeof PARTS; books: Books }) {
  useTitle(PARTS[part]);
  return (
    <>
      <nav className="views below" aria-label="The books">
        {Object.entries(PARTS).map(([key, words]) => (
          <NavLink key={key} to={`/accounting/books${key === "accounts" ? "" : `/${key}`}`} end>
            {words}
          </NavLink>
        ))}
      </nav>
      {part === "accounts" ? (
        <Accounts books={books} />
      ) : part === "entries" ? (
        <Entries />
      ) : part === "rules" ? (
        <Rules books={books} />
      ) : (
        <Closes books={books} />
      )}
    </>
  );
}

// ---- accounts ----

function Accounts({ books }: { books: Books }) {
  const { today } = useFleetClock();
  const writes = useWritesBooks();
  const query = useAccounts();
  const balances = useTrialBalance({ asOf: today });
  const [old, setOld] = useState(false);
  const all = query.data ?? [];
  const archived = all.filter((account) => account.archived);
  // An asset or a cost stands on the debit side, everything else on the credit side.
  const balance = ({ id, type }: Account) => {
    const row = balances.data?.accounts.find(({ accountId }) => accountId === id);
    const debit = row ? row.debit - row.credit : 0;
    return Math.round((type === "asset" || type === "expense" ? debit : -debit) * 100) / 100;
  };
  return (
    <>
      <section className="card">
        <div className="split">
          <p>
            The books start on {dayFull(books.startsOn, today)}
            {books.closedThrough
              ? ` and are closed through ${dayFull(books.closedThrough, today)}`
              : ", and no month is closed yet"}
            . Reports count money {BASES[books.basis].toLowerCase()}.
          </p>
          {writes && <Opens sheet={(close) => <ChangeBooks close={close} />}>Change the set-up</Opens>}
        </div>
      </section>
      <Reading query={query} what="Accounts">
        {balances.data && <NotPosted count={balances.data.notPosted} />}
        {(Object.keys(TYPES) as AccountType[]).map((type) => {
          const accounts = all.filter(
            (account) => account.type === type && (old || !account.archived || balance(account) !== 0),
          );
          return (
            accounts.length > 0 && (
              <section key={type} className="card" aria-label={TYPES[type]}>
                <h2>{TYPES[type]}</h2>
                <dl className="facts">
                  {accounts.map((account) => (
                    <div key={account.id}>
                      <dt>
                        <Link to={`/accounting/books/accounts/${account.id}`}>{accountName(account)}</Link>
                        {account.archived && " (archived)"}
                      </dt>
                      <dd>{balances.data ? money(balance(account)) : ""}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )
          );
        })}
        <div className="actions">
          {writes && (
            <Opens main sheet={(close) => <AccountForm close={close} />}>
              Add an account
            </Opens>
          )}
          {archived.length > 0 && (
            <button type="button" className="button quiet" onClick={() => setOld(!old)}>
              <Glyph>{old ? "Hide archived ones" : `Show ${archived.length} archived`}</Glyph>
            </button>
          )}
        </div>
      </Reading>
    </>
  );
}

function AccountForm({ account, close }: { account?: Account; close: () => void }) {
  const { client } = useInstall().session;
  const [given] = useState(account);
  const boxes = useBoxes({
    number: given?.number ?? "",
    name: given?.name ?? "",
    type: given?.type ?? "",
    description: given?.description ?? "",
  });
  const { typed, changed, now, set } = boxes;
  const [guard] = useState(() => openedOn("account"));
  const save = useBooksSave(async (body: Body<"accounting.updateAccount">, idempotencyKey) => {
    if (!given)
      return client.accounting.createAccount(body as Body<"accounting.createAccount">, { idempotencyKey });
    await guard(idempotencyKey, async () => {
      const { items } = await client.accounting.listAccounts({ archived: "any" });
      return items.find(({ id }) => id === given.id)?.updatedAt !== given.updatedAt;
    });
    return client.accounting.updateAccount(given.id, body, { idempotencyKey });
  });
  const send = () => {
    const body = Object.fromEntries(
      ["number", "name", "type", "description"]
        .filter((name) => (given ? changed(name) : typed(name)))
        .map((name) => [name, typed(name) || null]),
    );
    if (!Object.keys(body).length) return close();
    save.mutate(body, {
      onSuccess: (saved) => {
        say(`${accountName(saved)} is ${given ? "changed" : "added"}.`);
        close();
      },
    });
  };
  return (
    <Sheet
      title={given ? `Change ${accountName(given)}` : "Add an account"}
      submit={given ? "Save changes" : "Add it"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={send}
    >
      <label className="field">
        Number
        <input
          required
          maxLength={20}
          pattern="[A-Za-z0-9][A-Za-z0-9.\-]*"
          title="Letters, digits, dots and dashes"
          value={now.number}
          onChange={(e) => set("number", e.target.value)}
        />
      </label>
      {boxes.line("name", "Name", { required: true, most: 100 })}
      {boxes.choice("type", "Kind", ONE_TYPE, given ? undefined : "Choose one")}
      {given && <p className="muted">The kind can change only while nothing uses the account.</p>}
      {boxes.line("description", "What it is for", { most: 500 })}
    </Sheet>
  );
}

export function AccountPage({ books }: { books: Books }) {
  const { id = "" } = useParams();
  const { today } = useFleetClock();
  const { params, set } = useAsked();
  const day = (name: string, usual: string) => {
    const said = params.get(name) ?? "";
    return DAY.test(said) ? said : usual;
  };
  const from = day("from", yearStart(today, books.fiscalYearStartMonth));
  const to = day("to", today);
  const good = from <= to;
  const query = useLedger(id, { from, to, ...basisOf(params.get("basis")) }, good);
  // Other days show what there was until they are read, but another account never does.
  const ledger = good && query.data?.account.id === id ? query.data : undefined;
  const accounts = useAccounts();
  const account = accounts.data?.find((one) => one.id === id);
  return (
    <RecordPage
      back={{ to: "/accounting/books", words: "Accounts" }}
      query={{ ...accounts, data: accounts.data && { account } }}
      what="Account"
    >
      {({ account }) =>
        account ? (
          <>
            <AccountHead account={account} />
            <div className="filters">
              <DayBox label="From" value={from} max={to} onChange={(day) => set("from", day)} />
              <DayBox label="To" value={to} min={from} onChange={(day) => set("to", day)} />
              <BasisBox value={params.get("basis") ?? ""} onChange={(basis) => set("basis", basis)} />
            </div>
            {good ? (
              <Reading query={{ ...query, data: ledger }} what="What went through it">
                {ledger && <Ledger ledger={ledger} />}
              </Reading>
            ) : (
              <p className="old">The first day is after the last.</p>
            )}
          </>
        ) : (
          <p className="muted">There is no such account.</p>
        )
      }
    </RecordPage>
  );
}
function Ledger({ ledger }: { ledger: NonNullable<ReturnType<typeof useLedger>["data"]> }) {
  const { today } = useFleetClock();
  return (
    <>
      <NotPosted count={ledger.notPosted} />
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a table wider than the screen is scrolled by keyboard */}
      <section className="card scroll" aria-label="What went through it" tabIndex={0}>
        <h2>
          {dayFull(ledger.from, today)} to {dayFull(ledger.to, today)}
        </h2>
        <table className="ledger">
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">What</th>
              <th scope="col">Debit</th>
              <th scope="col">Credit</th>
              <th scope="col">Balance</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td />
              <td>Before that</td>
              <td />
              <td />
              <td>{money(ledger.openingBalance)}</td>
            </tr>
            {ledger.items.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: an entry can touch one account twice
              <tr key={`${line.entryId}${i}`}>
                <td>{dayFull(line.entryOn, today)}</td>
                <td>
                  <Link to={`/accounting/books/entries/${line.entryId}`}>{line.memo}</Link>
                  {line.description && <p className="muted">{line.description}</p>}
                  {line.belongsOn !== line.entryOn && (
                    <p className="muted">For {dayFull(line.belongsOn, today)}</p>
                  )}
                </td>
                <td>{line.debit ? money(line.debit) : ""}</td>
                <td>{line.credit ? money(line.credit) : ""}</td>
                <td>{money(line.balance)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!ledger.items.length && <p className="muted">Nothing went through it in those days.</p>}
        {ledger.more && <p className="old">There is more than is shown here. Choose fewer days.</p>}
      </section>
    </>
  );
}
function AccountHead({ account }: { account: Account }) {
  const { client } = useInstall().session;
  const writes = useWritesBooks();
  const online = useOnline();
  const title = accountName(account);
  useTitle(title);
  const save = useBooksSave((archived: boolean, idempotencyKey) =>
    client.accounting.updateAccount(account.id, { archived }, { idempotencyKey }),
  );
  return (
    <>
      <header className="top">
        <div>
          <h1>{title}</h1>
          <p className="muted">
            {ONE_TYPE[account.type]}
            {account.controlledBy && ". It follows your records, so nothing is written to it by hand"}
          </p>
        </div>
        {writes && (
          <div className="actions">
            <Opens sheet={(close) => <AccountForm account={account} close={close} />}>Change</Opens>
            {!account.controlledBy && (
              <button
                type="button"
                className="button quiet"
                disabled={save.isPending || !online}
                onClick={() =>
                  save.mutate(!account.archived, {
                    onSuccess: ({ archived }) =>
                      say(`${title} is ${archived ? "archived. What it holds stays" : "in use again"}.`),
                  })
                }
              >
                <Glyph>{account.archived ? "Use it again" : "Archive"}</Glyph>
              </button>
            )}
          </div>
        )}
      </header>
      {account.archived && <p className="old">This account is archived.</p>}
      {account.description && <p>{account.description}</p>}
      {save.error && (
        <p className="problem" role="alert">
          {save.error.message}
        </p>
      )}
    </>
  );
}

// ---- the journal ----

const KINDS: Record<Entry["kind"], string> = {
  posted: "From a record",
  manual: "By hand",
  reversal: "Reversals",
};
function Entries() {
  const { today } = useFleetClock();
  const writes = useWritesBooks();
  const { params, q, set, box } = useAsked();
  const kind = params.get("kind") ?? "";
  const asked: Journal = {
    ...(q ? { q } : {}),
    ...(kind === "late" ? { late: "true" } : kind in KINDS ? { kind: kind as Entry["kind"] } : {}),
  };
  const query = useEntries(asked);
  const entries = query.data?.items ?? [];
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="What it says" {...box} />
        </label>
        <label className="field">
          Show
          <select
            value={kind === "late" || kind in KINDS ? kind : ""}
            onChange={(e) => set("kind", e.target.value)}
          >
            <option value="">All</option>
            {Object.entries(KINDS).map(([key, words]) => (
              <option key={key} value={key}>
                {words}
              </option>
            ))}
            <option value="late">Late: the month was closed</option>
          </select>
        </label>
      </search>
      {writes && (
        <p>
          <Link className="button" to="/accounting/books/entries/new">
            <Glyph>Write an entry</Glyph>
          </Link>
        </p>
      )}
      <Reading query={query} what="The journal">
        {query.data?.more && <Some what="entries" />}
        <section className="card list" aria-label="Entries">
          <h2>Entries</h2>
          {entries.length ? (
            <ul>
              {entries.map((entry) => (
                <li key={entry.id}>
                  <div className="split">
                    <h3>
                      <Link to={`/accounting/books/entries/${entry.id}`}>{entry.memo}</Link>
                    </h3>
                    <span className="amount">{money(sizeOf(entry))}</span>
                  </div>
                  <p className="muted">
                    No. {entry.number}, {dayFull(entry.entryOn, today)}
                    {entry.belongsOn !== entry.entryOn && `, for ${dayFull(entry.belongsOn, today)}`}
                    {entry.kind === "manual" && ", by hand"}
                    {entry.reversedById && ", reversed"}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">There are no such entries.</p>
          )}
        </section>
      </Reading>
    </>
  );
}
/** What an entry moves: its debits on one basis, not those of both added up. */
const sizeOf = ({ lines }: Entry) => {
  const on = (basis: Basis) =>
    lines
      .filter((line) => line.basis === "both" || line.basis === basis)
      .reduce((sum, { debit }) => sum + Math.round(debit * 100), 0) / 100;
  return on("accrual") || on("cash");
};

export function EntryPage() {
  const { id = "" } = useParams();
  return (
    <RecordPage
      back={{ to: "/accounting/books/entries", words: "Journal" }}
      query={useEntry(id)}
      what="Entry"
    >
      {(entry) => <EntryDetail entry={entry} />}
    </RecordPage>
  );
}
function EntryDetail({ entry }: { entry: Entry }) {
  const { today } = useFleetClock();
  const writes = useWritesBooks();
  const accounts = useAccountNames();
  const title = `Entry ${entry.number}: ${entry.memo}`;
  useTitle(title);
  const to = entry.source && recordPath(entry.source);
  const parted = entry.lines.some(({ basis }) => basis !== "both");
  return (
    <>
      <header className="top">
        <div>
          <h1>{title}</h1>
          <p className="muted">
            {dayFull(entry.entryOn, today)}
            {entry.belongsOn !== entry.entryOn &&
              `, for ${dayFull(entry.belongsOn, today)}: that month was closed`}
            .{" "}
            {entry.source ? (
              <>
                Posted from{" "}
                {to ? (
                  <Link to={to}>its {recordName(entry.source.kind).toLowerCase()}</Link>
                ) : (
                  `a ${recordName(entry.source.kind).toLowerCase()}`
                )}
                , and follows it.
              </>
            ) : (
              "Written by hand."
            )}{" "}
            {entry.reversesId && (
              <Link to={`/accounting/books/entries/${entry.reversesId}`}>See what it reverses</Link>
            )}
            {entry.reversedById && (
              <Link to={`/accounting/books/entries/${entry.reversedById}`}>See what reversed it</Link>
            )}
          </p>
        </div>
        {writes && entry.kind === "manual" && !entry.reversedById && (
          <div className="actions">
            <Opens sheet={(close) => <Reverse entry={entry} close={close} />}>Reverse it</Opens>
          </div>
        )}
      </header>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a table wider than the screen is scrolled by keyboard */}
      <section className="card scroll" aria-label="Its lines" tabIndex={0}>
        <table className="sums">
          <thead>
            <tr>
              <th scope="col">Account</th>
              <th scope="col">Debit</th>
              <th scope="col">Credit</th>
              {parted && <th scope="col">Counts</th>}
            </tr>
          </thead>
          <tbody>
            {entry.lines.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: an entry never changes
              <tr key={i}>
                <th scope="row">
                  <Link to={`/accounting/books/accounts/${line.accountId}`}>
                    {accounts.get(line.accountId) ?? "An account"}
                  </Link>
                  {line.description && <p className="muted">{line.description}</p>}
                </th>
                <td>{line.debit ? money(line.debit) : ""}</td>
                <td>{line.credit ? money(line.credit) : ""}</td>
                {parted && (
                  <td>{{ both: "Always", accrual: "When earned", cash: "When paid" }[line.basis]}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
function Reverse({ entry, close }: { entry: Entry; close: () => void }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const boxes = useBoxes({ entryOn: "", memo: "" });
  const save = useBooksSave((body: Body<"accounting.reverseEntry">, idempotencyKey) =>
    client.accounting.reverseEntry(entry.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Reverse entry ${entry.number}`}
      submit="Reverse it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            ...(boxes.typed("entryOn") ? { entryOn: boxes.typed("entryOn") } : {}),
            ...(boxes.typed("memo") ? { memo: boxes.typed("memo") } : {}),
          },
          {
            onSuccess: ({ entryOn }) => {
              say(`The entry is reversed on ${dayFull(entryOn, today)}.`);
              close();
            },
          },
        )
      }
    >
      <p>A second entry takes this one back out. Both stay in the journal.</p>
      {boxes.day("entryOn", "Date of the reversal", { min: entry.entryOn })}
      <p className="muted">Left empty, it is the entry's own day, or the first open one after it.</p>
      {boxes.line("memo", "What it says", { most: 500 })}
    </Sheet>
  );
}

const COUNTS = { both: "Always", accrual: "Only when earned (accrual)", cash: "Only when paid (cash)" };
export function EntryForm({ books }: { books: Books }) {
  const { client } = useInstall().session;
  const go = useNavigate();
  const online = useOnline();
  const { today } = useFleetClock();
  useTitle("Write an entry");
  const boxes = useBoxes({ entryOn: today, memo: "", basis: "both" });
  const { typed } = boxes;
  const [first] = useState(() => [freshEntryRow(), freshEntryRow()]);
  const rows = useRows<EntryRow>(first, "add-line");
  const [problem, setProblem] = useState<string>();
  const save = useBooksSave((body: Body<"accounting.createEntry">, idempotencyKey) =>
    client.accounting.createEntry(body, { idempotencyKey }),
  );
  // What was sent, until its answer is known: anything but the very same again could write it twice.
  const [sent, setSent] = useState<Body<"accounting.createEntry">>();
  const off = debitsLessCredits(rows.rows);
  const send = (e: FormEvent) => {
    e.preventDefault();
    const wrong = entryProblem(rows.rows);
    setProblem(wrong);
    if (wrong) return;
    const body = sent ?? {
      entryOn: typed("entryOn"),
      memo: typed("memo"),
      basis: typed("basis") as keyof typeof COUNTS,
      lines: rows.rows.map(({ accountId, debit, credit, description }) => ({
        accountId,
        ...(Number(debit) ? { debit: Number(debit) } : { credit: Number(credit) }),
        ...(description.trim() ? { description: description.trim() } : {}),
      })),
    };
    setSent(body);
    save.mutate(body, {
      onSuccess: (entry) => {
        say(`Entry ${entry.number} is written.`);
        go(`/accounting/books/entries/${entry.id}`);
      },
      onError: (e) => {
        if (refused(e)) setSent(undefined);
      },
    });
  };
  // The day before the books start is for opening balances.
  const min = addDays(books.closedThrough ?? addDays(books.startsOn, -2), 1);
  const amount = (row: EntryRow, side: "debit" | "credit", label: string) => (
    <label className="field">
      {label}
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step="0.01"
        value={row[side]}
        onChange={(e) =>
          rows.set(row.key, {
            [side]: e.target.value,
            ...(e.target.value ? { [side === "debit" ? "credit" : "debit"]: "" } : {}),
          })
        }
      />
    </label>
  );
  return (
    <>
      <h1>Write an entry</h1>
      <p className="muted">
        For what no record says: a loan, depreciation, an owner's draw, or opening balances dated{" "}
        {dayFull(addDays(books.startsOn, -1), today)}. An entry can't be changed later, only reversed.
      </p>
      <form className="form" onSubmit={send}>
        <fieldset className="card" disabled={!!sent}>
          <legend>The entry</legend>
          {boxes.line("memo", "What it is", { required: true, most: 500 })}
          <div className="pair">
            {boxes.day("entryOn", "Date", { required: true, min })}
            {boxes.choice("basis", "Counts", COUNTS)}
          </div>
        </fieldset>
        <fieldset className="card" disabled={!!sent}>
          <legend>Its lines</legend>
          {rows.rows.map((row, i) => (
            <fieldset key={row.key} id={rowId(row.key)} tabIndex={-1} className="stop">
              <legend>Line {i + 1}</legend>
              <AccountBox
                label="Account"
                value={row.accountId}
                onChange={(accountId) => rows.set(row.key, { accountId })}
              />
              <div className="pair">
                {amount(row, "debit", "Debit, $")}
                {amount(row, "credit", "Credit, $")}
              </div>
              <label className="field">
                Note
                <input
                  maxLength={500}
                  value={row.description}
                  onChange={(e) => rows.set(row.key, { description: e.target.value })}
                />
              </label>
              {rows.rows.length > 2 && (
                <button type="button" className="button quiet" onClick={() => rows.remove(row.key)}>
                  <Glyph>Remove</Glyph>
                  <span className="hidden"> line {i + 1}</span>
                </button>
              )}
            </fieldset>
          ))}
          <button
            type="button"
            id="add-line"
            className="button quiet"
            onClick={() => rows.add(freshEntryRow())}
          >
            <Glyph>Add a line</Glyph>
          </button>
          <p role="status" className="muted">
            {off
              ? `${money(Math.abs(off))} more in ${off > 0 ? "debits" : "credits"} so far.`
              : rows.rows.some(({ debit }) => Number(debit))
                ? "Debits and credits come to the same."
                : ""}
          </p>
        </fieldset>
        {(problem || save.error) && (
          <p className="problem" role="alert">
            {problem ||
              (sent
                ? "No answer came, so it may be written already. Send it again to be sure: it is written only once."
                : save.error?.message)}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={save.isPending || !online}>
            {save.isPending ? "Saving…" : "Write the entry"}
          </button>
          <Link className="button quiet" to="/accounting/books/entries">
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}

// ---- posting rules ----

function Rules({ books }: { books: Books }) {
  const { today } = useFleetClock();
  const writes = useWritesBooks();
  const query = useRules();
  const accounts = useAccountNames();
  // One kind of record can go to one account up to a day and to another after it.
  const byKey = new Map<string, Rule[]>();
  for (const rule of query.data ?? []) byKey.set(rule.key, [...(byKey.get(rule.key) ?? []), rule]);
  return (
    <Reading query={query} what="Rules">
      <section className="card list" aria-label="Where your records are posted">
        <h2>Where your records are posted</h2>
        <p className="muted">
          Each amount on an invoice, a payment, an expense or a driver statement goes to one of these
          accounts.
        </p>
        <ul>
          {[...byKey.values()].map((rules) => {
            const sorted = [...rules].sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));
            const last = sorted.at(-1);
            return (
              last && (
                <li key={last.key}>
                  <div className="split">
                    <div>
                      <h3>{last.label}</h3>
                      {sorted.map(({ from, accountId }) => (
                        <p key={from ?? ""} className="muted">
                          {accounts.get(accountId) ?? "An account"}
                          {from && `, from ${dayFull(from, today)}`}
                        </p>
                      ))}
                    </div>
                    {writes && !last.fixed && (
                      <Opens
                        about={`where ${last.label} goes`}
                        sheet={(close) => <RuleForm rule={last} books={books} close={close} />}
                      >
                        Change
                      </Opens>
                    )}
                  </div>
                </li>
              )
            );
          })}
        </ul>
      </section>
    </Reading>
  );
}
function RuleForm({ rule, books, close }: { rule: Rule; books: Books; close: () => void }) {
  const { client } = useInstall().session;
  const boxes = useBoxes({ account: rule.accountId, from: "" });
  const { typed, now, set } = boxes;
  const types = ruleTypes(rule.key, useAccounts().data?.find(({ id }) => id === rule.accountId)?.type);
  const once = rule.key === "retained_earnings";
  const save = useBooksSave((body: Body<"accounting.setRule">, idempotencyKey) =>
    client.accounting.setRule(rule.key, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Where ${rule.label} goes`}
      submit="Save changes"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        if (!boxes.changed("account") && !typed("from")) return close();
        save.mutate(
          { accountId: typed("account"), ...(typed("from") ? { from: typed("from") } : {}) },
          {
            onSuccess: () => {
              say("The rule is changed, and what it touches is being posted again.");
              close();
            },
          },
        );
      }}
    >
      <AccountBox
        label="Account"
        value={now.account ?? ""}
        onChange={(id) => set("account", id)}
        {...(types ? { types } : {})}
      />
      {!once && (
        <>
          {boxes.day("from", "From", books.closedThrough ? { min: addDays(books.closedThrough, 1) } : {})}
          <p className="muted">
            Left empty, it counts from {books.closedThrough ? "the first open day" : "the beginning"}. What is
            posted on or after that day moves with it.
          </p>
        </>
      )}
    </Sheet>
  );
}

// ---- closed months and exports ----

function Closes({ books }: { books: Books }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const writes = useWritesBooks();
  const query = useCloses();
  const files = useExports();
  const online = useOnline();
  const [problem, setProblem] = useState("");
  const closes = [...(query.data ?? [])].sort((a, b) => b.closedAt.localeCompare(a.closedAt));
  const last = closes.find((one) => !one.reopened && one.through === books.closedThrough);
  return (
    <>
      <section className="card list" aria-label="Closed months">
        <h2>Closed months</h2>
        <Reading query={query} what="Closed months">
          {closes.length ? (
            <ul>
              {closes.map((one) => (
                <li key={one.id}>
                  <h3>{monthName(one.through)}</h3>
                  <p className="muted">
                    Closed {when(one.closedAt)}.{one.note && ` ${one.note}`}
                  </p>
                  {one.reopened && (
                    <p className="muted">
                      Opened again {when(one.reopened.at)}: {one.reopened.reason}
                    </p>
                  )}
                  {writes && one === last && (
                    <Opens
                      about={monthName(one.through)}
                      sheet={(close) => (
                        <ReasonSheet
                          title={`Open ${monthName(one.through)} again`}
                          submit="Open it again"
                          words="Changes that had to wait move back to their own days, so reports of that month can change. To reach an earlier month, open this one first."
                          done={`${monthName(one.through)} is open again.`}
                          change={(reason, idempotencyKey) =>
                            client.accounting.reopen({ reason }, { idempotencyKey })
                          }
                          close={close}
                        />
                      )}
                    >
                      Open again
                    </Opens>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">None yet. The page Today says when a month is ready to close.</p>
          )}
        </Reading>
      </section>
      <section className="card list" aria-label="Files for another program">
        <h2>Files for another program</h2>
        <p className="muted">
          Every entry not sent before, as one CSV file to bring into QuickBooks, Xero or whatever your
          accountant uses.
        </p>
        {writes && <Opens sheet={(close) => <MakeExport books={books} close={close} />}>Make a file</Opens>}
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
        <Reading query={files} what="Files">
          <ul>
            {files.data?.items.map((file) => (
              <li key={file.id}>
                <div className="split">
                  <div>
                    <h3>
                      File {file.number}, through {dayFull(file.through, today)}
                    </h3>
                    <p className="muted">
                      {file.entryCount} entr{file.entryCount === 1 ? "y" : "ies"},{" "}
                      {BASES[file.basis].toLowerCase()}. Made {when(file.createdAt)}.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="button quiet"
                    disabled={!online}
                    onClick={() => {
                      setProblem("");
                      download(
                        client.accounting.exportCsv(file.id),
                        `journal-${file.number}-${file.through}.csv`,
                      ).catch((e) => setProblem(`The file can't be downloaded. ${plain(e)}`));
                    }}
                  >
                    <Glyph>Download</Glyph>
                    <span className="hidden"> file {file.number}</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Reading>
      </section>
    </>
  );
}
function MakeExport({ books, close }: { books: Books; close: () => void }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const boxes = useBoxes({
    through: books.closedThrough ?? addDays(monthStart(today), -1),
    basis: books.basis,
  });
  const save = useBooksSave((body: Body<"accounting.createExport">, idempotencyKey) =>
    client.accounting.createExport(body, { idempotencyKey }),
  );
  return (
    <Sheet
      title="Make a file for another program"
      submit="Make the file"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          { through: boxes.typed("through"), basis: boxes.typed("basis") as Basis },
          {
            onSuccess: ({ number, entryCount }) => {
              say(
                `File ${number} is made, with ${entryCount} entr${entryCount === 1 ? "y" : "ies"}. Download it below.`,
              );
              close();
            },
          },
        )
      }
    >
      <p className="muted">
        Best once the month is closed. An entry goes in one file only, so nothing is brought over twice.
      </p>
      {boxes.day("through", "Entries through", { required: true, max: monthEnd(today) })}
      {boxes.choice("basis", "Money counts", BASES)}
    </Sheet>
  );
}
