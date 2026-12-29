import type { Body } from "@olliefms/sdk";
import { useState } from "react";
import { Link, NavLink, useParams } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { refused } from "../save.js";
import { addDays, dayFull, dayName, when } from "../time.js";
import { useAsked } from "../ui/asked.js";
import { useBoxes } from "../ui/boxes.js";
import { DAY, DayBox } from "../ui/DayBox.js";
import { Glyph } from "../ui/Glyph.js";
import { Pager, usePiece } from "../ui/Pages.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { LoadStatement } from "./Load.js";
import {
  add,
  type BankAccount,
  type BankLine,
  chosenMatch,
  matchOf,
  monthStart,
  moved,
  proposalOf,
  type Reconciliation,
  recordPath,
  type Suggestion,
  type Worksheet,
  writable,
} from "./model.js";
import { AccountBox, NotPosted, ReasonSheet, RecordPage } from "./parts.js";
import {
  READS,
  SUGGESTED,
  useAccountNames,
  useAccounts,
  useBankAccounts,
  useBankLines,
  useBooksSave,
  useByHand,
  useImports,
  useReconciliation,
  useReconciliations,
  useRules,
  useSuggestions,
  useWorksheet,
  useWritesBooks,
} from "./queries.js";
import { OneBank } from "./Today.js";

export function Banks() {
  useTitle("Bank");
  const query = useBankAccounts();
  const writes = useWritesBooks();
  const all = query.data ?? [];
  const used = all.filter(({ archived }) => !archived);
  const old = all.filter(({ archived }) => archived);
  return (
    <>
      <header className="top">
        <h1>Bank</h1>
      </header>
      <Reading query={query} what="Bank accounts">
        <section className="card list" aria-label="Bank and card accounts">
          <h2>Bank and card accounts</h2>
          {used.length ? (
            <ul>
              {used.map((account) => (
                <OneBank key={account.id} account={account} />
              ))}
            </ul>
          ) : (
            <p>Add your bank and card accounts, then import statements and match them.</p>
          )}
          {writes && (
            <div className="actions">
              <Opens main sheet={(close) => <AddBank banks={all} close={close} />}>
                Add account
              </Opens>
            </div>
          )}
        </section>
        {old.length > 0 && (
          <section className="card list" aria-label="Archived">
            <h2>Archived</h2>
            <ul>
              {old.map(({ id, name }) => (
                <li key={id}>
                  <Link to={`/accounting/bank/${id}`}>{name}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Reading>
    </>
  );
}

const KINDS = { bank: "Bank account", card: "Credit or fuel card" };
function AddBank({ banks, close }: { banks: BankAccount[]; close: () => void }) {
  const { client } = useInstall().session;
  const accounts = useAccounts();
  const boxes = useBoxes({ account: "", kind: "bank", institution: "", last4: "" });
  const { typed, now, set } = boxes;
  const taken = new Set(banks.map(({ accountId }) => accountId));
  const card = typed("kind") === "card";
  const among = writable(accounts.data ?? [], [card ? "liability" : "asset"]).filter(
    ({ id }) => !taken.has(id),
  );
  const save = useBooksSave((body: Body<"accounting.createBankAccount">, idempotencyKey) =>
    client.accounting.createBankAccount(body, { idempotencyKey }),
  );
  return (
    <Sheet
      title="Add bank or card account"
      submit="Add"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            accountId: typed("account"),
            kind: typed("kind") as BankAccount["kind"],
            ...(typed("institution") ? { institution: typed("institution") } : {}),
            ...(typed("last4") ? { last4: typed("last4") } : {}),
          },
          {
            onSuccess: ({ name }) => {
              say(`${name} added.`);
              close();
            },
          },
        )
      }
    >
      <label className="field">
        Type
        <select
          value={now.kind}
          onChange={(e) => {
            set("kind", e.target.value);
            set("account", "");
          }}
        >
          {Object.entries(KINDS).map(([kind, words]) => (
            <option key={kind} value={kind}>
              {words}
            </option>
          ))}
        </select>
      </label>
      <AccountBox
        label="Ledger account"
        among={among}
        value={now.account ?? ""}
        onChange={(id) => set("account", id)}
      />
      <p className="muted">Missing? Add it under Accounts first.</p>
      {boxes.line("institution", "Bank", { most: 100 })}
      <Last4 value={now.last4 ?? ""} onChange={(last4) => set("last4", last4)} />
    </Sheet>
  );
}
const Last4 = ({ value, onChange }: { value: string; onChange: (last4: string) => void }) => (
  <label className="field">
    Last 4 digits
    <input
      inputMode="numeric"
      pattern="[0-9]{4}"
      title="Four digits"
      maxLength={4}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  </label>
);
function ChangeBank({ account, close }: { account: BankAccount; close: () => void }) {
  const { client } = useInstall().session;
  const boxes = useBoxes({ institution: account.institution ?? "", last4: account.last4 ?? "" });
  const { typed, changed, now, set } = boxes;
  const save = useBooksSave((body: Body<"accounting.updateBankAccount">, idempotencyKey) =>
    client.accounting.updateBankAccount(account.id, body, { idempotencyKey }),
  );
  const send = () => {
    const body = Object.fromEntries(
      ["institution", "last4"].filter(changed).map((name) => [name, typed(name) || null]),
    );
    if (!Object.keys(body).length) return close();
    save.mutate(body, {
      onSuccess: () => {
        say(`${account.name} saved.`);
        close();
      },
    });
  };
  return (
    <Sheet
      title={`Edit ${account.name}`}
      submit="Save changes"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={send}
    >
      <p className="muted">The name comes from the ledger account.</p>
      {boxes.line("institution", "Bank", { most: 100 })}
      <Last4 value={now.last4 ?? ""} onChange={(last4) => set("last4", last4)} />
    </Sheet>
  );
}

const PARTS = { match: "To match", reconcile: "Reconcile", lines: "All lines", history: "History" };
export function BankPage({ part }: { part: keyof typeof PARTS }) {
  const { id = "" } = useParams();
  const query = useBankAccounts();
  const account = query.data?.find((one) => one.id === id);
  // Named among them or not there: the list is short and whole.
  return (
    <RecordPage
      back={{ to: "/accounting/bank", words: "Bank and cards" }}
      query={{ ...query, data: query.data && { account } }}
      what="Bank account"
    >
      {(found) =>
        found.account ? (
          <BankDetail account={found.account} part={part} />
        ) : (
          <p className="muted">Account not found.</p>
        )
      }
    </RecordPage>
  );
}
function BankDetail({ account, part }: { account: BankAccount; part: keyof typeof PARTS }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const writes = useWritesBooks();
  useTitle(account.name);
  const base = `/accounting/bank/${account.id}`;
  return (
    <>
      <header className="top">
        <div>
          <h1 className="record">{account.name}</h1>
          <p className="muted">
            {[
              account.institution,
              account.last4 && `ending ${account.last4}`,
              account.reconciledThrough
                ? `reconciled through ${dayFull(account.reconciledThrough, today)}`
                : "not reconciled yet",
            ]
              .filter(Boolean)
              .join(", ")}
          </p>
        </div>
        {writes && (
          <div className="actions">
            {!account.archived && (
              <Opens main sheet={(close) => <LoadStatement account={account} close={close} />}>
                Import statement
              </Opens>
            )}
            <Opens sheet={(close) => <ChangeBank account={account} close={close} />}>Edit</Opens>
            <Opens
              sheet={(close) => (
                <Sure
                  title={account.archived ? `Restore ${account.name}` : `Archive ${account.name}`}
                  submit={account.archived ? "Restore" : "Archive"}
                  dismiss="Cancel"
                  words={
                    account.archived
                      ? "Statements can be imported again."
                      : "No new statements can be imported. History is kept."
                  }
                  done={account.archived ? `${account.name} restored.` : `${account.name} archived.`}
                  reads={READS}
                  change={(idempotencyKey) =>
                    client.accounting.updateBankAccount(
                      account.id,
                      { archived: !account.archived },
                      { idempotencyKey },
                    )
                  }
                  close={close}
                />
              )}
            >
              {account.archived ? "Restore" : "Archive"}
            </Opens>
          </div>
        )}
      </header>
      {account.archived && <p className="old">This account is archived.</p>}
      <nav className="views below" aria-label="This account">
        {Object.entries(PARTS).map(([key, words]) => (
          <NavLink key={key} to={key === "match" ? base : `${base}/${key}`} end>
            {words}
          </NavLink>
        ))}
      </nav>
      {part === "match" ? (
        <ToMatch account={account} />
      ) : part === "reconcile" ? (
        <Reconcile key={account.reconciledThrough} account={account} />
      ) : part === "lines" ? (
        <Lines account={account} />
      ) : (
        <History account={account} />
      )}
    </>
  );
}

// ---- matching ----

function ToMatch({ account }: { account: BankAccount }) {
  const { client } = useInstall().session;
  const online = useOnline();
  const writes = useWritesBooks() && !account.archived;
  // Lines that wait on something, such as a payment nobody recorded yet, can be passed over.
  const [cursor, setCursor] = useState("");
  const query = useSuggestions(account.id, cursor);
  // What somebody ticked or unticked; the rest go by how sure each is.
  const [said, setSaid] = useState<Record<string, boolean>>({});
  const items = query.data?.items ?? [];
  const ticked = items.filter((one) => {
    const proposal = proposalOf(one);
    return proposal?.whole && (said[one.line.id] ?? proposal.sure);
  });
  const save = useBooksSave((matches: Body<"accounting.matchBankLines">["matches"], idempotencyKey) =>
    client.accounting.matchBankLines(account.id, { matches }, { idempotencyKey }),
  );
  return (
    <Reading query={query} what="Lines to match">
      <section className="card list" aria-label="Lines to match">
        <div className="split">
          <h2>
            {items.length
              ? `${items.length}${query.data?.nextCursor || cursor ? " or more" : ""} line${items.length === 1 ? "" : "s"} to match`
              : cursor
                ? "No later lines are left to match"
                : "Every line is matched"}
          </h2>
          {writes && ticked.length > 0 && (
            <button
              type="button"
              className="button"
              disabled={save.isPending || !online}
              onClick={() =>
                save.mutate(ticked.map(matchOf), {
                  onSuccess: ({ items: done }) => {
                    say(`${done.length} line${done.length === 1 ? " is" : "s are"} matched.`);
                    setSaid({});
                  },
                })
              }
            >
              <Glyph>{save.isPending ? "Matching…" : `Match ${ticked.length} selected`}</Glyph>
            </button>
          )}
        </div>
        {save.error && (
          <p className="problem" role="alert">
            {refused(save.error)
              ? `Not matched. ${save.error.message}`
              : "No response. Lines still listed below aren't matched."}
          </p>
        )}
        <ul>
          {items.map((one) => (
            <SuggestedLine
              key={one.line.id}
              account={account}
              suggestion={one}
              ticked={ticked.includes(one)}
              tick={(on) => setSaid({ ...said, [one.line.id]: on })}
              writes={writes}
            />
          ))}
        </ul>
        {query.data?.nextCursor && <p className="muted">Showing {SUGGESTED}. More lines remain.</p>}
        {(query.data?.nextCursor || cursor) && (
          <div className="actions stepper">
            {query.data?.nextCursor && (
              <button
                type="button"
                className="button quiet"
                onClick={() => {
                  setCursor(query.data?.nextCursor ?? "");
                  scrollTo(0, 0);
                }}
              >
                <Glyph>Skip these</Glyph>
              </button>
            )}
            {cursor && (
              <button type="button" className="button quiet" onClick={() => setCursor("")}>
                <Glyph>Back to start</Glyph>
              </button>
            )}
          </div>
        )}
      </section>
    </Reading>
  );
}

function SuggestedLine(props: {
  account: BankAccount;
  suggestion: Suggestion;
  ticked: boolean;
  tick: (on: boolean) => void;
  writes: boolean;
}) {
  const { account, suggestion, ticked, tick, writes } = props;
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const names = useAccountNames();
  const { line, items, difference } = suggestion;
  const proposal = proposalOf(suggestion);
  const says = proposal && (
    <span className="suggested left">
      {items.map(({ item, memo, on, left }) => (
        <span key={item}>
          {memo}, {dayName(on)}, {moved(left)}
          <br />
        </span>
      ))}
      {proposal.rest !== 0 && difference && (
        <span>
          {items.length > 0 && `The other ${moved(proposal.rest)}: `}
          {names.get(difference.accountId) ?? "An account"}
        </span>
      )}
      <span className="muted"> {proposal.because}.</span>
    </span>
  );
  return (
    <li className={`bank-line${writes ? "" : " read"}`}>
      <div>
        <h3>{line.description}</h3>
        <p className="muted">
          {dayFull(line.postedOn, today)}
          {line.reference && `, no. ${line.reference}`}
        </p>
      </div>
      <span className="amount">{moved(line.amount)}</span>
      {proposal &&
        (writes && proposal.whole ? (
          <div className="ticks">
            <label>
              <input type="checkbox" checked={ticked} onChange={(e) => tick(e.target.checked)} />
              {says}
            </label>
          </div>
        ) : (
          <p>{says}</p>
        ))}
      {!proposal && <p className="muted">No likely match.</p>}
      {writes && (
        <div className="actions">
          <Opens
            about={line.description}
            sheet={(close) => <MatchLine account={account} line={line} close={close} />}
          >
            {proposal ? "Find another match" : "Match"}
          </Opens>
          <Opens
            about={line.description}
            sheet={(close) => (
              <ReasonSheet
                title="Exclude line"
                submit="Exclude"
                words="Only for duplicate lines. Match anything that moved money."
                done="Line excluded."
                change={(ignoreReason, idempotencyKey) =>
                  client.accounting.updateBankLine(line.id, { ignoreReason }, { idempotencyKey })
                }
                close={close}
              />
            )}
          >
            Exclude
          </Opens>
        </div>
      )}
    </li>
  );
}

const SHOWN = 30;
function MatchLine(props: {
  account: BankAccount;
  line: Pick<BankLine, "id" | "amount" | "description">;
  close: () => void;
}) {
  const { account, line, close } = props;
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const query = useWorksheet(account.id, today);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Worksheet["outstanding"]>([]);
  const boxes = useBoxes({ account: "", memo: "" });
  const { items, rest, part } = chosenMatch(line.amount, picked);
  const names = useAccountNames();
  const waits = useRules().data?.findLast(({ key }) => key === "company_paid")?.accountId;
  const purchases = waits && waits !== account.accountId ? names.get(waits) : undefined;
  const save = useBooksSave((match: Body<"accounting.matchBankLines">["matches"][number], idempotencyKey) =>
    client.accounting.matchBankLines(account.id, { matches: [match] }, { idempotencyKey }),
  );
  const words = q.trim().toLowerCase();
  const chosen = new Set(picked.map(({ item }) => item));
  // What is nearest to the line's amount comes first.
  const near = (left: number) => Math.abs(left - line.amount);
  const found = (query.data?.outstanding ?? [])
    .filter(
      ({ item, memo, left }) =>
        !chosen.has(item) && `${memo} ${Math.abs(left).toFixed(2)}`.toLowerCase().includes(words),
    )
    .sort((a, b) => near(a.left) - near(b.left));
  const row = (item: Worksheet["outstanding"][number], on: boolean) => (
    <label key={item.item}>
      <input
        type="checkbox"
        checked={on}
        onChange={() => setPicked(on ? picked.filter((one) => one.item !== item.item) : [...picked, item])}
      />
      <span>
        {item.memo}, {dayFull(item.on, today)}, {moved(item.left)}
      </span>
    </label>
  );
  return (
    <Sheet
      title={`${moved(line.amount)}: ${line.description}`}
      submit="Match"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            lineId: line.id,
            items,
            ...(rest !== 0
              ? {
                  difference: {
                    accountId: boxes.typed("account"),
                    ...(boxes.typed("memo") ? { memo: boxes.typed("memo") } : {}),
                  },
                }
              : {}),
          },
          {
            onSuccess: () => {
              say("Line matched.");
              close();
            },
          },
        )
      }
    >
      <Reading query={query} what="Outstanding">
        <fieldset>
          <legend>Match to</legend>
          <div className="ticks">{picked.map((item) => row(item, true))}</div>
          <label className="field">
            Search
            <input type="search" maxLength={100} value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <div className="ticks">{found.slice(0, SHOWN).map((item) => row(item, false))}</div>
          {found.length > SHOWN && <p className="muted">{found.length - SHOWN} more. Search to narrow.</p>}
          {!found.length && !picked.length && (
            <p className="muted">{q ? "Nothing outstanding matches." : "Nothing outstanding."}</p>
          )}
        </fieldset>
      </Reading>
      {part !== 0 && <p role="status">Partial match: {money(Math.abs(part))} stays outstanding.</p>}
      {rest !== 0 && (
        <fieldset>
          <legend>{picked.length ? `The other ${moved(rest)}` : "Or create an entry"}</legend>
          {line.amount < 0 && purchases && (
            <p className="muted">
              Recorded expenses are in {purchases}. Use it for them to avoid double counting.
            </p>
          )}
          <AccountBox
            label="Account"
            except={account.accountId}
            value={boxes.now.account ?? ""}
            onChange={(id) => boxes.set("account", id)}
          />
          {boxes.line("memo", "Note (replaces the bank description)", { most: 500 })}
        </fieldset>
      )}
    </Sheet>
  );
}

// ---- lines ----

const LINES = { open: "To match", matched: "Matched", ignored: "Excluded" };
function Lines({ account }: { account: BankAccount }) {
  const { params, q, set, box } = useAsked();
  const asked = params.get("status") ?? "";
  const status = asked in LINES ? (asked as BankLine["status"]) : undefined;
  const day = (name: string) => {
    const said = params.get(name) ?? "";
    return DAY.test(said) ? said : "";
  };
  const [from, to] = [day("from"), day("to")];
  const good = !from || !to || from <= to;
  const query = useBankLines(
    account.id,
    {
      ...(q ? { q } : {}),
      ...(status ? { status } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    },
    good,
  );
  const lines = query.data?.items ?? [];
  const list = usePiece(lines);
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="Bank description" {...box} />
        </label>
        <label className="field">
          Show
          <select value={status ?? ""} onChange={(e) => set("status", e.target.value)}>
            <option value="">All</option>
            {Object.entries(LINES).map(([key, words]) => (
              <option key={key} value={key}>
                {words}
              </option>
            ))}
          </select>
        </label>
        <DayBox label="From" value={from} max={to} onChange={(day) => set("from", day)} />
        <DayBox label="To" value={to} min={from} onChange={(day) => set("to", day)} />
      </search>
      {!good && <p className="old">Start date is after end date.</p>}
      {good && (
        <Reading query={query} what="Lines">
          {query.data?.more && (
            <p className="old">Showing the oldest matches. Set a start date to see later ones.</p>
          )}
          <section className="card list" aria-label="Lines">
            <h2>Statement lines</h2>
            {lines.length ? (
              <ul>
                {list.rows.map((line) => (
                  <OneLine key={line.id} account={account} line={line} />
                ))}
              </ul>
            ) : (
              <p className="muted">
                {q || status || from || to ? "No lines found." : "No statements imported."}
              </p>
            )}
          </section>
          <Pager list={list} what="lines" />
        </Reading>
      )}
    </>
  );
}
function OneLine({ account, line }: { account: BankAccount; line: BankLine }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const writes = useWritesBooks();
  const { match, ignored } = line;
  const fixed = !!match?.reconciliationId;
  return (
    <li>
      <div className="split">
        <h3>{line.description}</h3>
        <span className="amount">{moved(line.amount)}</span>
      </div>
      <p className="muted">
        {dayFull(line.postedOn, today)}
        {line.reference && `, no. ${line.reference}`}. {LINES[line.status]}
        {fixed && " and reconciled"}.
      </p>
      {match && (
        <p>
          {match.items.map(({ memo, amount }) => `${memo}, ${moved(amount)}`).join("; ")}
          {match.entryId && (
            <>
              {match.items.length > 0 && ". "}
              <Link to={`/accounting/books/entries/${match.entryId}`}>
                {match.items.length > 0 ? "Entry for the difference" : "Entry created"}
              </Link>
            </>
          )}
        </p>
      )}
      {ignored && (
        <p>
          Excluded {when(ignored.at)}: {ignored.reason}
        </p>
      )}
      {writes && !account.archived && line.status === "open" && (
        <Opens
          about={line.description}
          sheet={(close) => <MatchLine account={account} line={line} close={close} />}
        >
          Match
        </Opens>
      )}
      {writes && match && !fixed && (
        <Opens
          about={`the match of ${line.description}`}
          sheet={(close) => (
            <Sure
              title="Undo match"
              submit="Undo"
              dismiss="Cancel"
              words={`The line becomes unmatched.${match.entryId ? " The difference entry is reversed." : ""}`}
              done="Match undone."
              reads={READS}
              change={(idempotencyKey) => client.accounting.undoBankMatch(match.id, { idempotencyKey })}
              close={close}
            />
          )}
        >
          Undo
        </Opens>
      )}
      {writes && ignored && (
        <Opens
          about={line.description}
          sheet={(close) => (
            <Sure
              title="Include this line"
              submit="Include"
              dismiss="Cancel"
              words="It must be matched before the statement can be reconciled."
              done="Line included."
              reads={READS}
              change={(idempotencyKey) =>
                client.accounting.updateBankLine(line.id, { ignoreReason: null }, { idempotencyKey })
              }
              close={close}
            />
          )}
        >
          Include
        </Opens>
      )}
    </li>
  );
}

// ---- reconciling ----

function Reconcile({ account }: { account: BankAccount }) {
  const { client } = useInstall().session;
  const online = useOnline();
  const { today } = useFleetClock();
  const writes = useWritesBooks() && !account.archived;
  const card = account.kind === "card";
  const lastMonth = addDays(monthStart(today), -1);
  const boxes = useBoxes({
    through: !account.reconciledThrough || lastMonth > account.reconciledThrough ? lastMonth : today,
    balance: "",
    note: "",
  });
  const { typed, set, now } = boxes;
  const through = typed("through");
  const after = account.reconciledThrough && addDays(account.reconciledThrough, 1);
  const good = /^20\d\d-/.test(through) && through <= today && (!after || through >= after);
  const query = useWorksheet(account.id, through, good);
  const sheet = query.data;
  // A card's statement says what is owed, which the books hold below zero.
  const balance = typed("balance") ? add([Number(typed("balance")) * (card ? -1 : 1)]) : undefined;
  const off = sheet && balance !== undefined ? add([balance, -sheet.clearedBalance]) : undefined;
  const open = sheet?.openLines.count ?? 0;
  const save = useBooksSave((body: Body<"accounting.reconcileBankAccount">, idempotencyKey) =>
    client.accounting.reconcileBankAccount(account.id, body, { idempotencyKey }),
  );
  return (
    <>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (balance === undefined || off !== 0 || open || !good) return;
          save.mutate(
            {
              through,
              statementBalance: balance,
              ...(typed("note") ? { note: typed("note") } : {}),
            },
            {
              onSuccess: () => say(`${account.name} reconciled through ${dayFull(through, today)}.`),
            },
          );
        }}
      >
        <fieldset className="card">
          <legend>Statement</legend>
          <div className="pair">
            {boxes.day("through", "Closing date", {
              required: true,
              max: today,
              ...(after ? { min: after } : {}),
            })}
            <label className="field">
              {card ? "Statement balance owed, $" : "Closing balance, $"}
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                required
                value={now.balance}
                onChange={(e) => set("balance", e.target.value)}
              />
            </label>
          </div>
          {good ? (
            <Reading query={query} what="Worksheet">
              {sheet && (
                <>
                  <NotPosted count={sheet.notPosted} />
                  <dl className="facts">
                    <div>
                      <dt>Book balance</dt>
                      <dd>{money(sheet.bookBalance)}</dd>
                    </div>
                    <div>
                      <dt>Cleared</dt>
                      <dd>{money(sheet.clearedBalance)}</dd>
                    </div>
                    {off !== undefined && (
                      <div className="total">
                        <dt>Difference</dt>
                        <dd>{money(off)}</dd>
                      </div>
                    )}
                  </dl>
                  <p role="status" className={off === 0 && !open ? "say tone-good" : "muted"}>
                    {open
                      ? `${open} unmatched line${open === 1 ? "" : "s"}, ${moved(sheet.openLines.amount)}.`
                      : off === undefined
                        ? "Enter the closing balance."
                        : off === 0
                          ? "Balanced."
                          : "Clear items below, or check for missing or wrong matches."}{" "}
                    {open > 0 && <Link to={`/accounting/bank/${account.id}`}>Match lines</Link>}
                  </p>
                </>
              )}
            </Reading>
          ) : (
            <p className="muted">
              Choose a day {after ? `after ${dayFull(account.reconciledThrough ?? "", today)} and ` : ""}not
              later than today.
            </p>
          )}
          {writes && boxes.line("note", "Note", { most: 500 })}
          {save.error && (
            <p className="problem" role="alert">
              {save.error.message}
            </p>
          )}
          {writes && (
            <button
              type="submit"
              className="button"
              disabled={save.isPending || !online || !good || off !== 0 || open > 0}
            >
              {save.isPending ? "Saving…" : "Reconcile"}
            </button>
          )}
        </fieldset>
      </form>
      {good && sheet && <Outstanding key={through} account={account} sheet={sheet} open={open} />}
    </>
  );
}

const AT_ONCE = 2000;
/** What the books have and the bank hasn't, to be ticked off by hand where there is no file. */
function Outstanding(props: { account: BankAccount; sheet: Worksheet; open: number }) {
  const { account, sheet, open } = props;
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const writes = useWritesBooks() && !account.archived;
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const items = sheet.outstanding;
  // What the bank had after that day is outstanding on it still, and is no longer there to be ticked.
  const now = useWorksheet(account.id, today, writes && sheet.through < today);
  const left = new Map((now.data ?? sheet).outstanding.map((one) => [one.item, one.left]));
  const known = sheet.through >= today || !!now.data;
  const free = known
    ? items.flatMap((one) => (left.get(one.item) ? [{ ...one, left: left.get(one.item) ?? 0 }] : []))
    : [];
  const on = free.filter(({ item }) => ticked.has(item)).slice(0, AT_ONCE);
  const all = free.length > 0 && on.length === Math.min(free.length, AT_ONCE);
  return (
    <section className="card list" aria-label="Outstanding">
      <h2>
        {items.length
          ? `${items.length} outstanding: ${money(add(items.map(({ left }) => left)))}`
          : "Nothing outstanding"}
      </h2>
      {items.length > 0 && (
        <>
          <p className="muted">
            Uncashed checks and deposits in transit.
            {writes && " Select what cleared before your first import or on paper statements."}
          </p>
          {writes && free.length > 0 && (
            <div className="actions">
              <button
                type="button"
                className="button quiet"
                onClick={() => setTicked(new Set(all ? [] : free.map(({ item }) => item)))}
              >
                {all ? "Clear all" : "Select all"}
              </button>
              {on.length > 0 && (
                <Opens
                  main
                  sheet={(close) => (
                    <Sure
                      title={`Clear ${on.length}, ${moved(add(on.map(({ left }) => left)))}`}
                      submit="Mark cleared"
                      dismiss="Cancel"
                      words={`Cleared as of ${dayFull(sheet.through, today)}.${open ? " Items that match an unmatched line would count twice: match those instead." : ""}`}
                      done={`${on.length} item${on.length === 1 ? "" : "s"} cleared.`}
                      reads={READS}
                      change={(idempotencyKey) =>
                        client.accounting.clearBankItems(
                          account.id,
                          {
                            clearedOn: sheet.through,
                            items: on.map(({ item, left }) => ({ item, amount: left })),
                          },
                          { idempotencyKey },
                        )
                      }
                      after={() => setTicked(new Set())}
                      close={close}
                    />
                  )}
                >
                  Mark cleared {on.length}
                </Opens>
              )}
            </div>
          )}
          <ul>
            {items.map((item) => (
              <li key={item.item}>
                <ItemRow
                  item={item}
                  today={today}
                  later={known && !left.get(item.item)}
                  {...(writes && left.get(item.item) && known
                    ? {
                        ticked: ticked.has(item.item),
                        tick: () => {
                          const next = new Set(ticked);
                          if (!next.delete(item.item)) next.add(item.item);
                          setTicked(next);
                        },
                      }
                    : {})}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
function ItemRow(props: {
  item: Worksheet["outstanding"][number];
  today: string;
  /** The bank had it, after the day this is about. */
  later?: boolean;
  ticked?: boolean;
  tick?: () => void;
}) {
  const { item, today, later = false, ticked = false, tick } = props;
  const to = item.source && recordPath(item.source);
  return (
    <>
      <div className="split">
        {tick ? (
          <div className="ticks">
            <label>
              <input type="checkbox" checked={ticked} onChange={tick} />
              <span>{item.memo}</span>
            </label>
          </div>
        ) : (
          <span>{item.memo}</span>
        )}
        <span className="amount">{moved(item.left)}</span>
      </div>
      <p className="muted">
        {dayFull(item.on, today)}
        {item.cleared !== 0 && `. Bank amount: ${money(Math.abs(item.cleared))}`}
        {item.changedBy !== 0 && `. Changed by ${money(Math.abs(item.changedBy))} since matching`}
        {later && ". Cleared later"}. {to && <Link to={to}>View</Link>}
      </p>
    </>
  );
}

// ---- history ----

function History({ account }: { account: BankAccount }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const writes = useWritesBooks();
  const done = useReconciliations(account.id);
  const imports = useImports(account.id);
  const hand = useByHand(account.id);
  const byHand = (hand.data?.items ?? []).flatMap((match) => match ?? []);
  return (
    <>
      <section className="card list" aria-label="Reconciled statements">
        <h2>Reconciled statements</h2>
        <Reading query={done} what="Reconciled statements">
          {done.data?.length ? (
            <ul>
              {done.data.map((one) => (
                <li key={one.id}>
                  <div className="split">
                    <h3>
                      <Link to={`/accounting/bank/reconciliations/${one.id}`}>
                        Through {dayFull(one.through, today)}
                      </Link>
                    </h3>
                    <span className="amount">{money(one.statementBalance)}</span>
                  </div>
                  {one.reopened && <p className="say tone-quiet">Reopened</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">None yet.</p>
          )}
        </Reading>
      </section>
      <section className="card list" aria-label="Imported files">
        <h2>Imported files</h2>
        <Reading query={imports} what="Files">
          {imports.data?.items.length ? (
            <ul>
              {imports.data.items.map(({ id, name, added, known, reconciled, createdAt }) => (
                <li key={id}>
                  <h3>{name ?? "File"}</h3>
                  <p className="muted">
                    {when(createdAt)}. {added} line{added === 1 ? "" : "s"} added
                    {known > 0 && `, ${known} there already`}
                    {reconciled > 0 && `, ${reconciled} skipped (already reconciled)`}.
                  </p>
                  {writes && added > 0 && (
                    <Opens
                      about={name ?? "this file"}
                      sheet={(close) => (
                        <Sure
                          title={`Remove ${name ?? "this file"}`}
                          submit="Remove"
                          dismiss="Cancel"
                          words="Removes the file's lines. Re-import any later file that overlapped it. Not possible once a line is matched or reconciled."
                          done="File removed."
                          reads={READS}
                          change={(idempotencyKey) =>
                            client.accounting.undoBankImport(id, { idempotencyKey })
                          }
                          close={close}
                        />
                      )}
                    >
                      Remove
                    </Opens>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">None yet.</p>
          )}
          {imports.data?.nextCursor && <p className="muted">These are the latest.</p>}
        </Reading>
      </section>
      {hand.error && !hand.data && (
        <Reading query={hand} what="Items cleared manually">
          {null}
        </Reading>
      )}
      {hand.data?.more && <p className="old">Showing the latest only.</p>}
      {byHand.length > 0 && (
        <section className="card list" aria-label="Cleared manually">
          <h2>Cleared manually</h2>
          <ul>
            {byHand.map((match) => (
              <li key={match.id}>
                <div className="split">
                  <h3>By {dayFull(match.clearedOn, today)}</h3>
                  <span className="amount">{moved(add(match.items.map(({ amount }) => amount)))}</span>
                </div>
                <p className="muted">
                  {match.items
                    .slice(0, 5)
                    .map(({ memo }) => memo)
                    .join("; ")}
                  {match.items.length > 5 && ` and ${match.items.length - 5} more`}
                </p>
                {writes && !match.reconciliationId && (
                  <Opens
                    about={`items cleared as of ${dayFull(match.clearedOn, today)}`}
                    sheet={(close) => (
                      <Sure
                        title="Undo cleared items"
                        submit="Undo"
                        dismiss="Cancel"
                        words={`${match.items.length} ${match.items.length === 1 ? "item is" : "items are"} outstanding again.`}
                        done="Items are outstanding again."
                        reads={READS}
                        change={(idempotencyKey) =>
                          client.accounting.undoBankMatch(match.id, { idempotencyKey })
                        }
                        close={close}
                      />
                    )}
                  >
                    Undo
                  </Opens>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export function ReconciliationPage() {
  const { id = "" } = useParams();
  return (
    <RecordPage
      back={{ to: "/accounting/bank", words: "Bank and cards" }}
      query={useReconciliation(id)}
      what="Reconciled statement"
    >
      {(done) => <ReconciliationDetail done={done} />}
    </RecordPage>
  );
}
function ReconciliationDetail({ done }: { done: NonNullable<ReturnType<typeof useReconciliation>["data"]> }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const writes = useWritesBooks();
  const account = useBankAccounts().data?.find((one) => one.id === done.bankAccountId);
  const name = account?.name ?? "The account";
  const title = `${name} through ${dayFull(done.through, today)}`;
  useTitle(title);
  const last = (one: Reconciliation) => !one.reopened && account?.reconciledThrough === one.through;
  return (
    <>
      <header className="top">
        <div>
          <h1 className="record">{title}</h1>
          <p className="muted">
            Reconciled {when(done.closedAt)}
            {account && (
              <>
                . <Link to={`/accounting/bank/${account.id}`}>View account</Link>
              </>
            )}
          </p>
        </div>
        {writes && last(done) && (
          <div className="actions">
            <Opens
              sheet={(close) => (
                <ReasonSheet
                  title="Reopen statement"
                  submit="Reopen"
                  words="Matches can be edited, and the statement must be reconciled again."
                  done="Statement reopened."
                  change={(reason, idempotencyKey) =>
                    client.accounting.reopenBankReconciliation(done.id, { reason }, { idempotencyKey })
                  }
                  close={close}
                />
              )}
            >
              Reopen
            </Opens>
          </div>
        )}
      </header>
      {done.reopened && (
        <p className="old">
          Reopened {when(done.reopened.at)}. {done.reopened.reason}
        </p>
      )}
      <section className="card">
        <h2>Summary</h2>
        <dl className="facts">
          <div>
            <dt>Statement</dt>
            <dd>{money(done.statementBalance)}</dd>
          </div>
          {done.outstanding.map(({ item, memo, on, amount }) => (
            <div key={item}>
              <dt>
                Outstanding: {memo}, {dayFull(on, today)}
              </dt>
              <dd>{money(amount)}</dd>
            </div>
          ))}
          <div className="total">
            <dt>Book balance</dt>
            <dd>{money(done.bookBalance)}</dd>
          </div>
        </dl>
        {done.note && <p className="notes">{done.note}</p>}
      </section>
      {done.changed.length > 0 && (
        <section className="card list" aria-label="Changed since reconciling">
          <h2>Changed since reconciling</h2>
          <p className="muted">Changed after reconciling. The changes are now outstanding.</p>
          <ul>
            {done.changed.map((item) => (
              <li key={item.item}>
                <ItemRow item={item} today={today} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
