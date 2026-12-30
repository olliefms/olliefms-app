import { OllieApiError } from "@olliefms/sdk";
import { type ReactNode, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { NotFound, useInstall, useTitle } from "../app.js";
import { CATEGORIES } from "../expenses/model.js";
import { useExpenses, useFleetClock, useNames } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { Outdated, openedOn } from "../save.js";
import { addDays, dayFull } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { NamedDocuments } from "../ui/Documents.js";
import { Fact, FactGroup, FactGroups } from "../ui/Facts.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { Recorded } from "../ui/Recorded.js";
import { say } from "../ui/Said.js";
import { Refusal, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { type Column, listed, PlainTable } from "../ui/Table.js";
import { Void } from "./Actions.js";
import {
  CATEGORY_GROUPS,
  type Check,
  categorySays,
  checkSays,
  choices,
  EFFECTS,
  EXTRAS,
  handlings,
  type Line,
  type LineIn,
  type LoadIn,
  type Outcome,
  openChecks,
  type Statement,
  sameLine,
  sameOutcome,
  signed,
  statusSays,
  TREATMENTS,
  type Treatment,
} from "./carrier.js";
import { READS, useStatement, useStatementSave } from "./carrierQueries.js";
import { cents, REASONS, type Reason } from "./model.js";

export function CarrierPage() {
  const { id = "" } = useParams();
  const query = useStatement(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/billing/carrier">Carrier statements</Link>
      </p>
      <Reading query={query} what="Statement">
        {query.data && <Detail statement={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ statement }: { statement: Statement }) {
  const { today } = useFleetClock();
  const { title: standing, tone } = statusSays(statement, today);
  const title = `${statement.customerName}, ${dayFull(statement.periodEnd, today)}`;
  useTitle(title);
  return (
    <>
      <header className="top">
        <div>
          <p className={`say tone-${tone}`}>
            {standing}
            {statement.historyOnly && statement.status === "draft" && ", history only"}
          </p>
          <h1 className="record">{title}</h1>
          <p className="muted">
            {[
              statement.statementNumber && `Statement ${statement.statementNumber}`,
              `net pay ${money(statement.netPay)}`,
            ]
              .filter(Boolean)
              .join(", ")
              .replace(/^n/, "N")}
          </p>
        </div>
        <Does statement={statement} />
      </header>
      {statement.voided && (
        <p className="old">
          Voided <Recorded at={statement.voided.at} />. {statement.voided.reason}
        </p>
      )}
      <div className="trip">
        <div>
          <Checks statement={statement} />
          <Loads statement={statement} />
          <Lines statement={statement} />
        </div>
        <div>
          <Effects statement={statement} />
          <About statement={statement} />
          {statement.documentId && <NamedDocuments ids={[statement.documentId]} />}
        </div>
      </div>
    </>
  );
}

function Does({ statement }: { statement: Statement }) {
  const { client } = useInstall().session;
  const may = useCan();
  const past = useCan(true);
  const go = useNavigate();
  const { id, status, netPay, paidOn, historyOnly } = statement;
  const blocks = statement.checks.filter((check) => check.blocks);
  const draft = status === "draft";
  return (
    <div className="actions">
      {draft && may("carrierStatements.record") && (
        <Opens
          main
          sheet={(close) =>
            blocks.length ? (
              <Refusal title="This statement can't be recorded yet" close={close}>
                <ul>
                  {blocks.map((check, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the checks never move while this is open
                    <li key={i}>{checkSays(check, statement)}</li>
                  ))}
                </ul>
              </Refusal>
            ) : (
              <Record statement={statement} close={close} />
            )
          }
        >
          Record
        </Opens>
      )}
      {status === "recorded" && !historyOnly && netPay > 0 && !paidOn && may("carrierStatements.update") && (
        <Opens main sheet={(close) => <MarkPaid statement={statement} close={close} />}>
          Mark paid
        </Opens>
      )}
      {status === "void" && may("carrierStatements.create") && (
        <Link className="button" to={`/billing/carrier/new?again=${id}`}>
          <Glyph>Enter again</Glyph>
        </Link>
      )}
      {status === "recorded" && may("carrierStatements.create") && (
        <Link className="button quiet" to={`/billing/carrier/new?after=${id}`}>
          <Glyph>Enter next statement</Glyph>
        </Link>
      )}
      {status !== "void" && may("carrierStatements.update") && (
        <Link className="button quiet" to={`/billing/carrier/${id}/edit`}>
          <Glyph>Edit</Glyph>
        </Link>
      )}
      {draft && past("carrierStatements.delete") && (
        <Opens
          sheet={(close) => (
            <Sure
              title="Delete this draft?"
              submit="Delete"
              dismiss="Keep"
              words="It hasn't been recorded, so nothing else changes."
              done="Draft deleted."
              reads={READS}
              change={() => client.carrierStatements.delete(id)}
              after={() => go("/billing/carrier")}
              close={close}
            />
          )}
        >
          Delete
        </Opens>
      )}
      {status === "recorded" && past("carrierStatements.void") && (
        <Opens
          sheet={(close) => (
            <Void
              what="this statement"
              more={
                historyOnly
                  ? "It created no payments or expenses."
                  : "The payment and the expenses it created are voided, and its invoices are owed again."
              }
              most={400}
              reads={READS}
              change={(reason, idempotencyKey) =>
                client.carrierStatements.void(id, { reason }, { idempotencyKey })
              }
              close={close}
            />
          )}
        >
          Void
        </Opens>
      )}
    </div>
  );
}

/** Asks for the day the money came, which can also be said later. */
function Record({ statement, close }: { statement: Statement; close: () => void }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const boxes = useBoxes({ paidOn: statement.paidOn ?? "" });
  // What is shown here is what is recorded, or nothing is.
  const shown = useRef(statement);
  const [guard] = useState(() => openedOn("statement"));
  const save = useStatementSave(async ({ paidOn }: { paidOn: string }, idempotencyKey) => {
    await guard(idempotencyKey, async () => {
      const now = await client.carrierStatements.get(statement.id);
      if (now.status !== "draft") throw new Outdated("It is recorded already.");
      return !sameOutcome(now, shown.current);
    });
    if (paidOn !== (shown.current.paidOn ?? ""))
      shown.current = await client.carrierStatements.update(
        statement.id,
        { paidOn: paidOn || null },
        { idempotencyKey: `${idempotencyKey}-paid` },
      );
    return client.carrierStatements.record(statement.id, { idempotencyKey });
  });
  const open = openChecks(statement).length;
  return (
    <Sheet
      title="Record this statement"
      submit="Record"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          { paidOn: boxes.typed("paidOn") },
          {
            onSuccess: () => {
              say(`Statement of ${dayFull(statement.periodEnd, today)} recorded.`);
              close();
            },
          },
        )
      }
    >
      {open > 0 && (
        <p className="old">
          {open} {open === 1 ? "check" : "checks"} to look at first.
        </p>
      )}
      {statement.historyOnly ? (
        <p>No payments or expenses are created.</p>
      ) : (
        <>
          <EffectList statement={statement} />
          {statement.netPay > 0 && (
            <>
              {boxes.day("paidOn", "Paid on", { max: today })}
              <p className="muted">Leave empty until the money arrives.</p>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

function MarkPaid({ statement, close }: { statement: Statement; close: () => void }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const boxes = useBoxes({ paidOn: today, paymentReference: statement.paymentReference ?? "" });
  const save = useStatementSave((body: { paidOn: string; paymentReference: string | null }, idempotencyKey) =>
    client.carrierStatements.update(statement.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Mark ${money(statement.netPay)} paid`}
      submit="Mark paid"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          { paidOn: boxes.typed("paidOn"), paymentReference: boxes.typed("paymentReference") || null },
          {
            onSuccess: () => {
              say(`${money(statement.netPay)} marked paid.`);
              close();
            },
          },
        )
      }
    >
      {boxes.day("paidOn", "Paid on", { required: true, max: today })}
      {boxes.line("paymentReference", "Payment reference", { most: 100 })}
    </Sheet>
  );
}

function Checks({ statement }: { statement: Statement }) {
  const may = useCan();
  const { status, checks } = statement;
  const draft = status === "draft";
  if (status === "void" || (!draft && !checks.length)) return null;
  const changes = draft && may("carrierStatements.update");
  const sorted = [...checks].sort((a, b) => Number(b.blocks) - Number(a.blocks));
  const blocking = checks.filter(({ blocks }) => blocks).length;
  return (
    <section className="card list">
      <h2>
        {blocking ? `${blocking} to fix before recording` : checks.length ? "Checks" : "No problems found"}
      </h2>
      {checks.length > 0 && (
        <ul>
          {sorted.map((check) => (
            <li
              key={`${check.code} ${check.lineId ?? ""} ${check.loadId ?? ""}`}
              className="split carrier-check"
            >
              <span className={check.blocks ? "late" : undefined}>{checkSays(check, statement)}</span>
              {changes && <Fix check={check} statement={statement} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The one thing that settles a check, where there is one. The rest are put right in the form. */
function Fix({ check, statement }: { check: Check; statement: Statement }): ReactNode {
  const may = useCan();
  const line = statement.lines.find(({ id }) => id === check.lineId);
  const load = statement.loads.find(({ loadId }) => loadId === check.loadId);
  switch (check.code) {
    case "category_missing":
      return (
        line && (
          <Opens
            about={`for ${line.description}`}
            sheet={(close) => <SetCategory line={line} statement={statement} close={close} />}
          >
            Set category
          </Opens>
        )
      );
    case "treatment_needed":
    case "settle_unclear":
    case "paid_short":
      return (
        load &&
        !statement.historyOnly && (
          <Opens
            about={`for ${load.loadNumber}`}
            sheet={(close) => <Treat load={load} statement={statement} close={close} />}
          >
            Change handling
          </Opens>
        )
      );
    case "expense_maybe_counted":
    case "expense_unavailable":
    case "expenses_exceed_line":
      return (
        line &&
        may("expenses.list") && (
          <MatchButton line={line} statement={statement} likely={check.expenseIds ?? []} />
        )
      );
    default:
      return null;
  }
}

const MatchButton = (props: { line: Line; statement: Statement; likely?: string[] }) => (
  <Opens about={`to ${props.line.description}`} sheet={(close) => <MatchExpenses {...props} close={close} />}>
    Match expenses
  </Opens>
);

/** One line changed. They are sent all together, so nobody else's change to another may be lost. */
function useLineSave(statement: Statement) {
  const { client } = useInstall().session;
  const [guard] = useState(() => openedOn("statement"));
  return useStatementSave(
    async ({ id, change }: { id: string; change: Partial<LineIn> }, idempotencyKey: string) => {
      await guard(
        idempotencyKey,
        async () => (await client.carrierStatements.get(statement.id)).updatedAt !== statement.updatedAt,
      );
      return client.carrierStatements.update(
        statement.id,
        {
          lines: statement.lines.map((line) => ({ ...sameLine(line), ...(line.id === id ? change : {}) })),
        },
        { idempotencyKey },
      );
    },
  );
}

function SetCategory(props: { line: Line; statement: Statement; close: () => void }) {
  const { line, statement, close } = props;
  const [category, setCategory] = useState(line.category ? `${line.kind}:${line.category}` : "");
  const save = useLineSave(statement);
  return (
    <Sheet
      title={`Category for ${line.description}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const [kind, name] = category.split(":");
        const change = { kind, category: name, ...(isCost(kind, name) ? {} : { expenseIds: [] }) };
        save.mutate({ id: line.id, change: change as Partial<LineIn> }, { onSuccess: close });
      }}
    >
      <label className="field">
        Category
        <select required value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Choose one</option>
          {CATEGORY_GROUPS.map(({ kind, label, among }) => (
            <optgroup key={kind} label={label}>
              {Object.entries(among).map(([value, words]) => (
                <option key={value} value={`${kind}:${value}`}>
                  {words}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <p className="muted">Used again for this carrier's next statements.</p>
    </Sheet>
  );
}

const isCost = (kind?: string, category?: string | null) =>
  kind === "deduction" && !!category && !["escrow", "advance", "loan"].includes(category);

const AROUND = 45;
/** The carrier's charge is a cost of the company's whatever was thought of the receipt. */
const COUNTS = ["approved", "rejected"];

/** Expenses entered before that a deduction is the same money as, so that they aren't counted twice. */
function MatchExpenses(props: { line: Line; statement: Statement; likely?: string[]; close: () => void }) {
  const { line, statement, likely = [], close } = props;
  const { today } = useFleetClock();
  const names = useNames();
  const named = line.expenses.filter(({ made }) => !made).map(({ expenseId }) => expenseId);
  const [chosen, setChosen] = useState(named);
  const about = line.occurredOn ?? statement.periodEnd;
  const query = useExpenses({
    paidBy: "company",
    from: addDays(about, -AROUND),
    to: addDays(about, AROUND),
  });
  const amount = Math.abs(line.amount);
  // Its own first, then what looks most like it.
  const rank = ({ id, amount: of, category }: { id: string; amount: number; category: string }) =>
    Number(chosen.includes(id) || likely.includes(id)) * 4 +
    Number(cents(of) === cents(amount)) * 2 +
    Number(category === line.category);
  const [order, setOrder] = useState<string[]>();
  const all = (query.data?.expenses ?? []).filter(({ status }) => COUNTS.includes(status));
  if (!order && query.data) {
    setOrder([...all].sort((a, b) => rank(b) - rank(a)).map(({ id }) => id));
    // Only one that can be seen is chosen for somebody.
    const best = likely.find((id) => all.some((expense) => expense.id === id));
    if (!named.length && best) setChosen([best]);
  }
  const found = (order ?? []).flatMap((id) => all.find((expense) => expense.id === id) ?? []);
  // Named already, but voided or too long ago to be in the list. They can only be taken off.
  const others = query.data
    ? line.expenses.filter(({ made, expenseId }) => !made && !all.some(({ id }) => id === expenseId))
    : [];
  const sum =
    [...all, ...others.map(({ expenseId, amount: of }) => ({ id: expenseId, amount: of }))]
      .filter(({ id }) => chosen.includes(id))
      .reduce((so, one) => so + cents(one.amount), 0) / 100;
  const save = useLineSave(statement);
  return (
    <Sheet
      title={`Expenses in ${line.description}`}
      submit="Save"
      busy={save.isPending}
      waiting={!query.data}
      problem={save.error?.message}
      close={close}
      onSubmit={() => save.mutate({ id: line.id, change: { expenseIds: chosen } }, { onSuccess: close })}
    >
      <p className="muted">Choose expenses already entered. Only the rest becomes a new expense.</p>
      <Reading query={query} what="Expenses">
        {query.data?.more && <p className="old">Not all expenses are shown.</p>}
        {found.length + others.length ? (
          <div className="ticks many">
            {others.map(({ expenseId, amount: of }) => (
              <label key={expenseId}>
                <input
                  type="checkbox"
                  checked={chosen.includes(expenseId)}
                  onChange={(e) =>
                    setChosen(
                      e.target.checked ? [...chosen, expenseId] : chosen.filter((id) => id !== expenseId),
                    )
                  }
                />
                <span>{money(of)} Another expense</span>
              </label>
            ))}
            {found.map((expense) => (
              <label key={expense.id}>
                <input
                  type="checkbox"
                  checked={chosen.includes(expense.id)}
                  onChange={(e) =>
                    setChosen(
                      e.target.checked ? [...chosen, expense.id] : chosen.filter((id) => id !== expense.id),
                    )
                  }
                />
                <span>
                  {money(expense.amount)}{" "}
                  {[
                    CATEGORIES[expense.category],
                    dayFull(expense.incurredOn, today),
                    expense.vendor,
                    expense.truckId && names.get(expense.truckId),
                    expense.status === "rejected" && "rejected",
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p className="muted">No company expenses around this date.</p>
        )}
      </Reading>
      <p role="status" className={cents(sum) > cents(amount) ? "late" : undefined}>
        {money(sum)} of {money(amount)}
      </p>
    </Sheet>
  );
}

function Loads({ statement }: { statement: Statement }) {
  const may = useCan();
  const { loads, historyOnly, status } = statement;
  if (!loads.length) return null;
  const changes = status === "draft" && !historyOnly && may("carrierStatements.update");
  const earlier = loads.some(({ paid, paidInAll }) => paid !== paidInAll);
  const columns: Column<Outcome & { id: string }>[] = [
    {
      name: "Load",
      cell: ({ loadId, loadNumber }) =>
        may("loads.get") ? <Link to={`/loads/${loadId}`}>{loadNumber}</Link> : loadNumber,
    },
    { name: "Quoted", amount: true, cell: ({ quoted }) => money(quoted) },
    { name: "This statement", amount: true, cell: ({ paid }) => money(paid) },
    ...(earlier
      ? [{ name: "Paid in all", amount: true, cell: ({ paidInAll }: Outcome) => money(paidInAll) }]
      : []),
    {
      name: "Difference",
      amount: true,
      cell: ({ difference }) => (
        <span className={difference < 0 ? "late" : undefined}>
          {difference ? signed(difference) : money(0)}
        </span>
      ),
    },
    ...(historyOnly
      ? []
      : [
          {
            name: "Handling",
            cell: ({ treatment, reason, note, applied, onAccount }: Outcome) => (
              <>
                {!treatment ? (
                  <span className="late">Choose</span>
                ) : onAccount > 0 && !applied ? (
                  "On account"
                ) : (
                  TREATMENTS[treatment].label
                )}
                {treatment === "settle" && reason && (
                  <span className="under">
                    {REASONS[reason]}
                    {note && `. ${note}`}
                  </span>
                )}
              </>
            ),
          },
        ]),
    ...(changes
      ? [
          {
            name: "Actions",
            acts: true,
            cell: (load: Outcome) => (
              <Opens
                about={`for ${load.loadNumber}`}
                sheet={(close) => <Treat load={load} statement={statement} close={close} />}
              >
                Change handling
              </Opens>
            ),
          },
        ]
      : []),
  ];
  return (
    <section className="card">
      <h2>Loads ({loads.length})</h2>
      <PlainTable
        title="Loads"
        columns={columns}
        rows={loads.map((load) => ({ ...load, id: load.loadId }))}
      />
    </section>
  );
}

/** What a load's money is. */
function Treat({ load, statement, close }: { load: Outcome; statement: Statement; close: () => void }) {
  const { client } = useInstall().session;
  const [treatment, setTreatment] = useState<Treatment | "">(load.treatment ?? "");
  const boxes = useBoxes({ reason: load.reason ?? "", note: load.note ?? "" });
  const [guard] = useState(() => openedOn("statement"));
  const save = useStatementSave(async (loads: LoadIn[], idempotencyKey: string) => {
    await guard(
      idempotencyKey,
      async () => (await client.carrierStatements.get(statement.id)).updatedAt !== statement.updatedAt,
    );
    return client.carrierStatements.update(statement.id, { loads }, { idempotencyKey });
  });
  return (
    <Sheet
      title={`${money(load.paid)} for ${load.loadNumber}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        treatment &&
        save.mutate(
          choices(statement, {
            loadId: load.loadId,
            treatment,
            ...(treatment === "settle"
              ? {
                  reason: boxes.typed("reason") as Reason,
                  ...(boxes.typed("note") ? { note: boxes.typed("note") } : {}),
                }
              : {}),
          }),
          { onSuccess: close },
        )
      }
    >
      <fieldset className="ticks">
        <legend className="hidden">Handling</legend>
        {handlings(load, statement).map((one) => (
          <label key={one}>
            <input
              type="radio"
              name="treatment"
              required
              checked={treatment === one}
              onChange={() => setTreatment(one)}
            />
            <span>
              {TREATMENTS[one].label} <span className="muted">{TREATMENTS[one].about}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {treatment === "settle" && (
        <>
          {boxes.choice("reason", "Reason", REASONS, "Choose one")}
          {boxes.line("note", "Note", { required: boxes.typed("reason") === "other", most: 500 })}
        </>
      )}
    </Sheet>
  );
}

function EffectList({ statement }: { statement: Statement }) {
  const some = EFFECTS.filter(([name]) => statement.effects[name]);
  return some.length ? (
    <dl className="facts sums">
      {some.map(([name, label]) => (
        <div key={name}>
          <dt>{label}</dt>
          <dd>{money(statement.effects[name])}</dd>
        </div>
      ))}
    </dl>
  ) : (
    <p className="muted">Nothing.</p>
  );
}

function Effects({ statement }: { statement: Statement }) {
  const may = useCan();
  const { status, historyOnly, paymentId } = statement;
  if (status === "void") return null;
  return (
    <section className="card">
      <h2>{status === "draft" ? "Recording will create" : "Recorded"}</h2>
      {historyOnly ? (
        <p className="muted">History only: no payments or expenses.</p>
      ) : (
        <EffectList statement={statement} />
      )}
      {paymentId && may("payments.get") && (
        <p>
          <Link to={`/billing/payments/${paymentId}`}>View payment</Link>
        </p>
      )}
    </section>
  );
}

function Lines({ statement }: { statement: Statement }) {
  const { today } = useFleetClock();
  const may = useCan();
  const changes = statement.status === "draft" && !statement.historyOnly && may("carrierStatements.update");
  const { lines } = statement;
  const cost = ({ kind, category }: Line) => isCost(kind, category);
  const matches = changes && may("expenses.list");
  const columns: Column<Line>[] = [
    {
      name: "Description",
      cell: (line) => {
        const more = [
          line.occurredOn && dayFull(line.occurredOn, today),
          line.gross !== null &&
            `${line.percent === null ? "" : `${line.percent}% of `}${money(line.gross)}${line.percent === null ? " gross" : ""}`,
          line.originalBalance !== null &&
            `${EXTRAS.originalBalance.replace(", $", "")} ${money(line.originalBalance)}`,
          line.remainingBalance !== null &&
            `${EXTRAS.remainingBalance.replace(", $", "")} ${money(line.remainingBalance)}`,
        ].filter(Boolean);
        return (
          <>
            {line.description}
            {more.length > 0 && <span className="under">{more.join(", ")}</span>}
          </>
        );
      },
    },
    {
      name: "Load",
      cell: ({ loadId, loadNumber, freightBill }) =>
        loadId && loadNumber && may("loads.get") ? (
          <Link to={`/loads/${loadId}`}>{loadNumber}</Link>
        ) : (
          (loadNumber ?? freightBill)
        ),
    },
    {
      name: "Category",
      cell: ({ kind, category, categorySource }) =>
        category ? (
          <>
            {categorySays(kind, category)}
            {categorySource === "guessed" && changes && <span className="muted"> (suggested)</span>}
          </>
        ) : (
          <span className="late">Missing</span>
        ),
    },
    ...(lines.some(({ expenses }) => expenses.length)
      ? [
          {
            name: "Expenses",
            cell: ({ expenses }: Line) =>
              listed(
                expenses.map(({ expenseId, amount }) =>
                  may("expenses.get") ? (
                    <Link key={expenseId} to={`/expenses/${expenseId}`}>
                      {money(amount)}
                    </Link>
                  ) : (
                    money(amount)
                  ),
                ),
              ),
          },
        ]
      : []),
    { name: "Amount", amount: true, cell: ({ amount }) => money(amount) },
    ...(matches && lines.some(cost)
      ? [
          {
            name: "Actions",
            acts: true,
            cell: (line: Line) => cost(line) && <MatchButton line={line} statement={statement} />,
          },
        ]
      : []),
  ];
  return (
    <section className="card">
      <h2>Lines ({lines.length})</h2>
      {lines.length ? (
        <PlainTable title="Lines" columns={columns} rows={lines} />
      ) : (
        <p className="muted">None yet.</p>
      )}
    </section>
  );
}

function About({ statement }: { statement: Statement }) {
  const { today } = useFleetClock();
  const names = useNames();
  const may = useCan();
  const { openingBalance, closingBalance, customerId, customerName, truckId, recorded } = statement;
  return (
    <section className="card">
      <h2>Details</h2>
      <FactGroups>
        <FactGroup title="Balance">
          <Fact name="Opening">{openingBalance !== 0 && money(openingBalance)}</Fact>
          <Fact name="Earnings">{money(statement.earnings)}</Fact>
          <Fact name="Deductions">{money(statement.deductions)}</Fact>
          <Fact name="Net pay">{money(statement.netPay)}</Fact>
          <Fact name="Closing">{closingBalance !== 0 && money(closingBalance)}</Fact>
        </FactGroup>
        <FactGroup title="Payment">
          <Fact name="Paid on">{statement.paidOn && dayFull(statement.paidOn, today)}</Fact>
          <Fact name="Reference">{statement.paymentReference}</Fact>
        </FactGroup>
        <FactGroup title="Carrier">
          <Fact name="Customer">
            {may("customers.get") ? (
              <Link to={`/customers/${customerId}`}>{customerName}</Link>
            ) : (
              customerName
            )}
          </Fact>
          <Fact name="Account">{statement.accountRef}</Fact>
          <Fact name="Truck">{truckId && (names.get(truckId) ?? "One truck")}</Fact>
          <Fact name="Escrow balance">
            {statement.escrowBalance !== null && money(statement.escrowBalance)}
          </Fact>
          <Fact name="Year to date">{statement.ytdEarnings !== null && money(statement.ytdEarnings)}</Fact>
        </FactGroup>
        <FactGroup title="Record">
          <Fact name="Recorded">{recorded && <Recorded at={recorded.at} />}</Fact>
        </FactGroup>
      </FactGroups>
      {statement.notes && <p className="notes">{statement.notes}</p>}
    </section>
  );
}
