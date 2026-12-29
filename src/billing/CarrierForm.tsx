import { type Body, OllieApiError } from "@olliefms/sdk";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { useFleetClock, useNames } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { plain } from "../problem.js";
import { openedOn, refused, useHeld } from "../save.js";
import { dayFull } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { fileNames, ScanBox } from "../ui/Documents.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { Reading } from "../ui/Reading.js";
import { rowId, useRows } from "../ui/rows.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { findHolders, holderOf } from "../ui/units.js";
import {
  CATEGORY_GROUPS,
  categorySays,
  EXTRAS,
  type Extra,
  freshLine,
  isBlank,
  isWhole,
  lineIn,
  NO_LOAD,
  nextAfter,
  offBy,
  type Read,
  type Row,
  rowOf,
  type Statement,
  savedRow,
} from "./carrier.js";
import { useStatement, useStatementSave } from "./carrierQueries.js";

export function EditCarrierStatement() {
  const { id = "" } = useParams();
  const query = useStatement(id, true);
  const data = query.isFetchedAfterMount ? query.data : undefined;
  return (
    <Reading query={{ ...query, data }} what="Statement">
      {data && <CarrierForm key={id} statement={data} />}
    </Reading>
  );
}

/** A new one, for a carrier, after its last one or in place of one that was voided. */
export function NewCarrierStatement() {
  const [params] = useSearchParams();
  const after = params.get("after") ?? "";
  const again = params.get("again") ?? "";
  const query = useStatement(after || again, true);
  if (!after && !again) return <CarrierForm />;
  const data = query.isFetchedAfterMount ? query.data : undefined;
  return (
    <Reading query={{ ...query, data }} what="Statement">
      {data && <CarrierForm key={after || again} {...(after ? { after: data } : { again: data })} />}
    </Reading>
  );
}

const MONEY = ["openingBalance", "netPay", "closingBalance", "escrowBalance", "ytdEarnings"];
const WORDS = ["statementNumber", "accountRef", "periodEnd", "paidOn", "paymentReference", "notes"];
/** What can still be put right once a statement is recorded. */
const LATER = ["paidOn", "paymentReference", "escrowBalance", "ytdEarnings", "notes"];

function CarrierForm(props: {
  statement?: Statement;
  /** The one before a new one. */
  after?: Statement;
  /** The voided one that a new one stands in for. */
  again?: Statement;
}) {
  const { statement, after } = props;
  const { client } = useInstall().session;
  const go = useNavigate();
  const online = useOnline();
  const may = useCan();
  const names = useNames();
  const { today } = useFleetClock();
  const [params] = useSearchParams();
  const [given] = useState(statement);
  const [again] = useState(props.again);
  const like = given ?? again ?? after;
  const named = params.get("customer");
  const [customer, setCustomer] = useState<Choice | undefined>(
    like
      ? { id: like.customerId, label: like.customerName }
      : named
        ? { id: named, label: params.get("name") ?? "" }
        : undefined,
  );
  const [truck, setTruck] = useState<Choice | undefined>(
    like?.truckId
      ? { id: `truck:${like.truckId}`, label: names.get(like.truckId) ?? "The same truck" }
      : undefined,
  );
  const text = (value: string | number | null | undefined) => (value ? String(value) : "");
  const boxes = useBoxes(
    given || again
      ? {
          ...Object.fromEntries(
            [...WORDS, ...MONEY].map((name) => [
              name,
              text(like?.[name as keyof Statement] as string | null),
            ]),
          ),
          netPay: String(like?.netPay),
        }
      : after
        ? { accountRef: after.accountRef ?? "", ...nextAfter(after) }
        : {},
  );
  const { typed, changed } = boxes;
  const [historyOnly, setHistoryOnly] = useState(like?.historyOnly ?? false);
  const [first] = useState(
    () => (given ?? again)?.lines.map(savedRow) ?? [freshLine(), freshLine(), freshLine()],
  );
  const rows = useRows<Row>(first, "add-line");
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState("");
  const [left, setLeft] = useState<string[]>([]);
  const recorded = given?.status === "recorded";
  const title = given ? `Edit statement, ${given.customerName}` : "Enter carrier statement";
  useTitle(title);

  const whole = rows.rows.filter(isWhole);
  const { reads, unread } = useLineReads(recorded ? undefined : customer?.id, whole);
  const off = offBy(
    { opening: typed("openingBalance"), closing: typed("closingBalance"), net: typed("netPay") },
    rows.rows.map(({ amount }) => amount),
  );

  const [guard] = useState(() => openedOn("statement"));
  const save = useStatementSave(
    async (
      input: { body: Record<string, unknown>; files: string[]; record: boolean },
      idempotencyKey: string,
    ): Promise<{ saved: Statement; unrecorded?: string }> => {
      if (given)
        await guard(
          idempotencyKey,
          async () => (await client.carrierStatements.get(given.id)).updatedAt !== given.updatedAt,
        );
      const body = { ...input.body };
      if (files.length)
        body.documentId = (
          await client.documents.create(
            {
              metadata: { type: "other", title: `Statement from ${customer?.label ?? "the carrier"}` },
              pages: files,
            },
            { idempotencyKey: `${idempotencyKey}-scan` },
          )
        ).id;
      const saved = given
        ? await client.carrierStatements.update(given.id, body, { idempotencyKey })
        : await client.carrierStatements.create(body as Body<"carrierStatements.create">, { idempotencyKey });
      if (!input.record) return { saved };
      try {
        return {
          saved: await client.carrierStatements.record(saved.id, {
            idempotencyKey: `${idempotencyKey}-record`,
          }),
        };
      } catch (e) {
        // It is saved by now, so that isn't done twice: its page says what is in the way.
        if (e instanceof Error && refused(e))
          return {
            saved,
            unrecorded:
              e instanceof OllieApiError && e.code === "carrier-statement-blocked"
                ? "Fix the checks to record it."
                : plain(e, ""),
          };
        throw e;
      }
    },
  );

  const { held, problem: unsaved, send: hold } = useHeld(save);
  const carriedBy = (other: Choice | undefined) => {
    setCustomer(other);
    if (other?.id === customer?.id) return;
    // Its loads, account and balance were the other carrier's.
    rows.replace(rows.rows.map((row) => ({ ...row, load: undefined, held: false })));
    if (!after) return;
    setTruck(undefined);
    boxes.set("accountRef", "");
    boxes.set("openingBalance", "");
  };

  const bodyOf = (): Record<string, unknown> => {
    const body: Record<string, unknown> = {};
    for (const name of recorded ? LATER : [...WORDS, ...MONEY]) {
      if (given ? !changed(name) : !typed(name)) continue;
      body[name] = !typed(name)
        ? // A balance that isn't there is none at all.
          name === "openingBalance" || name === "closingBalance"
          ? 0
          : null
        : MONEY.includes(name)
          ? Number(typed(name))
          : typed(name);
    }
    if (recorded) return body;
    const truckId = truck ? holderOf(truck).id : null;
    if (given ? truckId !== given.truckId : truckId) body.truckId = truckId;
    if (given ? historyOnly !== given.historyOnly : historyOnly) body.historyOnly = historyOnly;
    if (customer && customer.id !== given?.customerId) body.customerId = customer.id;
    if (again?.documentId && !files.length) body.documentId = again.documentId;
    const lines = whole.map(lineIn);
    if (!given || JSON.stringify(lines) !== JSON.stringify(first.map(lineIn))) body.lines = lines;
    return body;
  };
  const send = (record: boolean) => {
    const wrong = recorded
      ? ""
      : !customer
        ? "Choose the carrier."
        : rows.rows.some((row) => !isBlank(row) && !isWhole(row))
          ? "Every line needs a description and an amount."
          : "";
    setProblem(wrong);
    if (wrong) return;
    const body = bodyOf();
    if (given && !Object.keys(body).length && !files.length && !record)
      return go(`/billing/carrier/${given.id}`);
    hold({ body, files: fileNames(files), record }, ({ saved, unrecorded }) => {
      if (unrecorded !== undefined) say(`Draft saved, not recorded. ${unrecorded}`, true);
      else say(record ? `Statement of ${dayFull(saved.periodEnd, today)} recorded.` : "Statement saved.");
      go(
        record && unrecorded === undefined
          ? `/billing/carrier/new?after=${saved.id}`
          : `/billing/carrier/${saved.id}`,
      );
    });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(false);
  };
  const beyond = recorded || LATER.slice(1).some((name) => typed(name)) || !!truck || !!typed("accountRef");
  return (
    <>
      <h1>{title}</h1>
      <form className="form carrier-form" onSubmit={submit}>
        <fieldset className="card" disabled={held}>
          <legend>Statement</legend>
          {given ? (
            <p>
              {given.customerName}
              {recorded &&
                `, ${dayFull(given.periodEnd, today)}. To change anything else, void it and enter it again.`}
            </p>
          ) : (
            <Pick
              label="Carrier"
              of="customers"
              value={customer}
              onChange={carriedBy}
              find={async (q, signal) =>
                (await client.customers.list({ limit: 20, ...(q ? { q } : {}) }, { signal })).items.map(
                  (c) => ({
                    id: c.id,
                    label: c.name,
                  }),
                )
              }
            />
          )}
          <div className="pair">
            {!recorded && (
              <>
                {boxes.day("periodEnd", "Period end", { required: true })}
                {boxes.line("statementNumber", "Statement number", { most: 100 })}
                {boxes.dollars("openingBalance", "Opening balance, $", { signed: true })}
                {boxes.dollars("netPay", "Net pay, $", { required: true, zero: true })}
                {boxes.dollars("closingBalance", "Closing balance, $", { signed: true })}
              </>
            )}
            {boxes.day("paidOn", "Paid on")}
          </div>
          <details open={beyond || undefined}>
            <summary>More</summary>
            <div className="pair">
              {!recorded && (
                <>
                  {boxes.line("accountRef", "Account", { most: 100 })}
                  {may("trucks.list") && (
                    <Pick
                      label="Truck"
                      of="trucks"
                      optional
                      value={truck}
                      onChange={setTruck}
                      find={findHolders(client, ["truck"])}
                    />
                  )}
                </>
              )}
              {boxes.line("paymentReference", "Payment reference", { most: 100 })}
              {boxes.dollars("escrowBalance", "Escrow balance, $", { signed: true })}
              {boxes.dollars("ytdEarnings", "Year to date, $", { signed: true })}
            </div>
            {boxes.line("notes", "Notes", { most: 10_000 })}
          </details>
          {may("documents.create") && (
            <ScanBox
              label={given?.documentId ? "Replace the copy on file" : "Statement document"}
              onChange={setFiles}
            />
          )}
          {!recorded && (
            <div className="ticks">
              <label>
                <input
                  type="checkbox"
                  checked={historyOnly}
                  onChange={(e) => setHistoryOnly(e.target.checked)}
                />
                <span>
                  History only <span className="muted">No payments or expenses are created.</span>
                </span>
              </label>
            </div>
          )}
        </fieldset>
        {!recorded && (
          <fieldset className="card carrier-lines" disabled={held}>
            <legend>Lines</legend>
            <div className="actions">
              <Opens
                sheet={(close) => (
                  <PasteLines
                    customer={customer}
                    close={close}
                    found={(read, skipped) => {
                      rows.replace([...rows.rows.filter((row) => !isBlank(row)), ...read]);
                      setLeft(skipped);
                    }}
                  />
                )}
              >
                Paste lines
              </Opens>
            </div>
            {left.length > 0 && (
              <div className="old" role="status">
                <p>Not added:</p>
                <ul>
                  {left.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
            {rows.rows.map((row, i) => (
              <LineBoxes
                key={row.key}
                row={row}
                number={i + 1}
                customer={customer}
                read={reads.get(row.key)}
                set={(change) => rows.set(row.key, change)}
                remove={() => rows.remove(row.key)}
              />
            ))}
            <div className="split">
              <button
                type="button"
                id="add-line"
                className="button quiet"
                onClick={() => rows.addHere(freshLine())}
              >
                Add line
              </button>
              <p role="status" className={typed("netPay") && whole.length > 0 && off ? "late" : "muted"}>
                {whole.length > 0 &&
                  typed("netPay") &&
                  (off
                    ? `Lines are ${money(Math.abs(off))} ${off > 0 ? "more" : "less"} than the net pay and balances.`
                    : "Adds up.")}
              </p>
            </div>
            {unread && <p className="muted">No suggestions: {unread}</p>}
            <p className="muted">Enter deductions as negative amounts.</p>
          </fieldset>
        )}
        {(problem || unsaved) && (
          <p className="problem" role="alert">
            {problem || unsaved}
          </p>
        )}
        <div className="actions">
          {historyOnly && !recorded && (
            <button
              type="button"
              className="button"
              disabled={save.isPending || !online}
              onClick={(e) => e.currentTarget.form?.reportValidity() && send(true)}
            >
              Record and enter next
            </button>
          )}
          <button
            type="submit"
            className={`button${historyOnly && !recorded ? " quiet" : ""}`}
            disabled={save.isPending || !online}
          >
            {save.isPending ? "Saving…" : given ? "Save changes" : "Save draft"}
          </button>
          <Link className="button quiet" to={given ? `/billing/carrier/${given.id}` : "/billing/carrier"}>
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}

/** What the server makes of the lines so far: their loads and categories. By the row each is typed in. */
function useLineReads(customerId: string | undefined, whole: Row[]) {
  const { client } = useInstall().session;
  const now = JSON.stringify(
    whole.map((row) => ({ key: row.key, line: lineIn(row.held ? { ...row, load: undefined } : row) })),
  );
  const [asked, setAsked] = useState(now);
  useEffect(() => {
    const timer = setTimeout(() => setAsked(now), 500);
    return () => clearTimeout(timer);
  }, [now]);
  const { data, error } = useQuery({
    queryKey: ["carrierStatements", "read", customerId, asked],
    enabled: !!customerId && asked !== "[]",
    placeholderData: keepPreviousData,
    // A line that can't be read yet, half typed, isn't asked for again as it is.
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async ({ signal }) => {
      const sent = JSON.parse(asked) as { key: string; line: ReturnType<typeof lineIn> }[];
      const { lines } = await client.carrierStatements.preview(
        { customerId: customerId ?? "", lines: sent.map(({ line }) => line) },
        { signal },
      );
      return new Map(lines.map((line, i) => [sent[i]?.key ?? "", line]));
    },
  });
  return { reads: data ?? new Map<string, Read>(), unread: error?.message };
}

function LineBoxes(props: {
  row: Row;
  number: number;
  customer: Choice | undefined;
  read: Read | undefined;
  set: (change: Partial<Row>) => void;
  remove: () => void;
}) {
  const { row, number, customer, read, set, remove } = props;
  const { client } = useInstall().session;
  const may = useCan();
  const [more, setMore] = useState(Object.values(row.extra).some(Boolean));
  const guessed =
    read?.category && !row.category
      ? `${categorySays(read.kind, read.category)} (${read.categorySource === "remembered" ? "as before" : "suggested"})`
      : "";
  // It was left with no load, which one has by now, or had and wasn't meant.
  const fits = row.held && read?.loadId ? { id: read.loadId, label: read.loadNumber ?? "Load" } : undefined;
  const matched = row.more.expenseIds?.length ?? 0;
  const earning = read?.kind !== "deduction" || !!row.load;
  return (
    <fieldset id={rowId(row.key)} tabIndex={-1} className="carrier-line">
      <legend className="hidden">Line {number}</legend>
      <label className="field">
        <span className="cap">Description</span>
        <input
          maxLength={200}
          value={row.description}
          onChange={(e) => set({ description: e.target.value })}
        />
      </label>
      <label className="field">
        <span className="cap">Freight bill</span>
        <input
          maxLength={100}
          value={row.freightBill}
          onChange={(
            e, // Another bill is another load, to be matched again.
          ) => set({ freightBill: e.target.value, load: undefined, held: false })}
        />
      </label>
      {may("loads.list") && (
        <Pick
          label="Load"
          of={`carrier loads ${customer?.id ?? ""} ${read?.candidates.map(({ loadId }) => loadId).join(" ") ?? ""}`}
          optional
          placeholder={
            read?.loadNumber ??
            (read?.candidates.length
              ? "Choose…"
              : row.freightBill && read && earning
                ? "No match"
                : undefined)
          }
          value={row.load}
          onChange={(load) => set({ load, held: false })}
          disabled={!customer}
          find={async (q, signal) => {
            const likely = (read?.candidates ?? []).map(({ loadId, loadNumber }) => ({
              id: loadId,
              label: loadNumber,
              more: "Same freight bill",
            }));
            const { items } = await client.loads.list(
              {
                limit: 20,
                order: "newest",
                ...(customer ? { customerId: customer.id } : {}),
                ...(q ? { q } : {}),
              },
              { signal },
            );
            return [
              ...(q ? [] : likely),
              ...items
                .filter(({ id }) => q || !likely.some((one) => one.id === id))
                .map((load) => ({
                  id: load.id,
                  label: load.loadNumber ?? "Load",
                  ...(load.customerRef ? { more: load.customerRef } : {}),
                })),
              ...(q ? [] : [NO_LOAD]),
            ];
          }}
        />
      )}
      <label className="field">
        <span className="cap">Category</span>
        <select value={row.category} onChange={(e) => set({ category: e.target.value, was: undefined })}>
          <option value="">{guessed || (read ? "Choose…" : "Automatic")}</option>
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
      <label className="field">
        <span className="cap">Amount, $</span>
        <input
          type="number"
          inputMode="decimal"
          step="0.01"
          value={row.amount}
          onChange={(e) => set({ amount: e.target.value })}
        />
      </label>
      <div className="does">
        <button type="button" className="button quiet" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? "Less" : "More"}
          <span className="hidden"> about line {number}</span>
        </button>
        <button type="button" className="button quiet" onClick={remove}>
          Remove<span className="hidden"> line {number}</span>
        </button>
      </div>
      {fits && (
        <p className="carrier-note">
          {fits.label} has this freight bill.{" "}
          <button type="button" className="button quiet" onClick={() => set({ load: fits, held: false })}>
            Use {fits.label}
          </button>
        </p>
      )}
      {matched > 0 && (
        <p className="carrier-note">
          {matched} {matched === 1 ? "expense" : "expenses"} matched.{" "}
          <button
            type="button"
            className="button quiet"
            onClick={() => set({ more: { ...row.more, expenseIds: [] } })}
          >
            Remove match
          </button>
        </p>
      )}
      {more && (
        <div className="pair">
          {(Object.keys(EXTRAS) as Extra[]).map((name) => (
            <label key={name} className="field">
              {EXTRAS[name]}
              <input
                {...(name === "occurredOn"
                  ? { type: "date" }
                  : name === "percent"
                    ? { type: "number", inputMode: "decimal", step: "0.001", min: 0, max: 100 }
                    : { type: "number", inputMode: "decimal", step: "0.01" })}
                value={row.extra[name]}
                onChange={(e) => set({ extra: { ...row.extra, [name]: e.target.value } })}
              />
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

/** Lines copied from a spreadsheet or a CSV, read by the server. */
function PasteLines(props: {
  customer: Choice | undefined;
  found: (rows: Row[], skipped: string[]) => void;
  close: () => void;
}) {
  const { customer, found, close } = props;
  const { client } = useInstall().session;
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const read = async () => {
    if (!customer) return setProblem("Choose the carrier first.");
    setBusy(true);
    setProblem("");
    try {
      const { lines, skipped } = await client.carrierStatements.preview({ customerId: customer.id, text });
      const left = skipped.map(({ row, reason }) => `Row ${row}: ${reason}`);
      if (!lines.length) return setProblem(left[0] ?? "No lines found.");
      found(
        lines.map((line) => rowOf({ ...line, loadId: null, loadNumber: null })),
        left,
      );
      close();
    } catch (e) {
      setProblem(plain(e, "The lines couldn't be read."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet title="Paste lines" submit="Add lines" busy={busy} problem={problem} close={close} onSubmit={read}>
      <p className="muted">
        Copy a table with its headings. It needs an amount column. Others it knows: description, freight bill,
        date, category, gross, percent.
      </p>
      <label className="field">
        Table
        <textarea
          rows={10}
          required
          maxLength={500_000}
          placeholder={
            "Description\tFreight bill\tAmount\nLine haul\t123456\t1,250.00\nFuel advance\t\t-300.00"
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
    </Sheet>
  );
}
