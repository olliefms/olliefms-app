import { Link, Navigate, NavLink, Route, Routes, useParams, useSearchParams } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { useAttention } from "../attention/attention.js";
import { addDays, dayFull, dayOf } from "../time.js";
import { useCan, useNow } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { Glyph } from "../ui/Glyph.js";
import { NeedRow } from "../ui/NeedRow.js";
import { Reading } from "../ui/Reading.js";
import { ItemActions, RenewButton } from "./Actions.js";
import {
  complianceWords,
  type Holder,
  type HolderKind,
  holderPath,
  KINDS,
  leftSays,
  type Paper,
  papersOf,
  RECORD_STATUS,
  type RecordKind,
  recordTone,
  running,
  yearAhead,
} from "./model.js";
import { useHoldings, useRecords } from "./queries.js";
import { EditRecord, NewRecord } from "./RecordForm.js";
import { RecordPage } from "./RecordPage.js";

const VIEWS = { today: "Running out", holders: "By driver or truck", all: "All records" };

function Views({ view }: { view: keyof typeof VIEWS }) {
  useTitle(view === "today" ? "Compliance" : `Compliance, ${VIEWS[view].toLowerCase()}`);
  const may = useCan();
  return (
    <>
      <header className="top">
        <h1>Compliance</h1>
        <div className="actions">
          <nav className="views" aria-label="What to look at">
            <NavLink to="/compliance" end>
              {VIEWS.today}
            </NavLink>
            <NavLink to="/compliance/holders">{VIEWS.holders}</NavLink>
            <NavLink to="/compliance/all">{VIEWS.all}</NavLink>
          </nav>
          {may("compliance.records.create") && (
            <Link className="button" to="/compliance/new">
              <Glyph>Add a record</Glyph>
            </Link>
          )}
        </div>
      </header>
      {view === "today" ? <Today /> : view === "holders" ? <Holders /> : <All />}
    </>
  );
}

/** Says which of the lists a page is made from can't be read, so that nothing is taken for in order. */
function Missing({ holdings }: { holdings: ReturnType<typeof useHoldings> }) {
  return (
    <>
      {holdings.failed.map(({ name, read }) => (
        <Reading key={name} query={read} what={name}>
          {null}
        </Reading>
      ))}
      {holdings.more && <p className="old">There are more records than this page can show.</p>}
    </>
  );
}

function Today() {
  const today = dayOf(useNow());
  const attention = useAttention("compliance");
  const holdings = useHoldings();
  const items = attention.data ?? [];
  const papers = papersOf(holdings.found, today);
  return (
    <div className="today half">
      <section className="card list" aria-labelledby="needs">
        <h2 id="needs">
          {!attention.data
            ? "What needs you"
            : items.length
              ? `${items.length} need${items.length === 1 ? "s" : ""} you`
              : "Nothing needs you"}
        </h2>
        <Reading query={attention} what="What needs you">
          <ul>
            {items.map((item) => {
              const { title, tone, more } = complianceWords(item, today);
              const { type, id } = item.subject;
              return (
                <NeedRow
                  key={item.key}
                  to={
                    type === "compliance_record"
                      ? `/compliance/records/${id}`
                      : type === "ifta_return"
                        ? `/fuel-tax/returns/${id}`
                        : holderPath({ kind: type as HolderKind, id })
                  }
                  title={title}
                  tone={tone}
                  facts={[more]}
                >
                  <ItemActions item={item} />
                </NeedRow>
              );
            })}
          </ul>
        </Reading>
      </section>
      <div>
        <Missing holdings={holdings} />
        {holdings.pending ? (
          <p className="muted" role="status">
            Reading records…
          </p>
        ) : (
          <Ahead papers={papers} today={today} />
        )}
      </div>
    </div>
  );
}

const monthName = (month: string, style: "short" | "long") =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: style,
    ...(style === "long" ? { year: "numeric" } : {}),
  }).format(new Date(`${month}-15T12:00:00Z`));

const NEXT = 90;

/** What runs out over the next year, month by month, and the papers of the one chosen. */
function Ahead({ papers, today }: { papers: Paper[]; today: string }) {
  const [params] = useSearchParams();
  const year = yearAhead(papers, today);
  const chosen = year.find(({ month }) => month === params.get("month"))?.month;
  const most = Math.max(1, ...year.map(({ count }) => count));
  const dated = running(papers);
  const over = dated.filter(({ on }) => on < today);
  const until = addDays(today, NEXT);
  const next = dated.filter(({ on }) => on >= today && (chosen ? on.startsWith(chosen) : on <= until));
  const undated = papers.filter(({ on }) => on === undefined);
  return (
    <>
      <section className="card">
        <h2>What runs out over the next year</h2>
        <ol className="year">
          {year.map(({ month, count }) => (
            <li key={month}>
              <Link
                to={chosen === month ? "/compliance" : `/compliance?month=${month}`}
                aria-current={chosen === month ? "true" : undefined}
              >
                <span className="count-of" aria-hidden="true">
                  {count || ""}
                </span>
                <svg aria-hidden="true" viewBox="0 0 10 100" preserveAspectRatio="none">
                  <rect x="0" width="10" y={100 - (100 * count) / most} height={(100 * count) / most} />
                </svg>
                <span aria-hidden="true">{monthName(month, "short")}</span>
                <span className="hidden">
                  {monthName(month, "long")}: {count || "nothing"}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>
      <PaperRows title="Run out already" papers={over} today={today} />
      <PaperRows
        title={chosen ? `Runs out in ${monthName(chosen, "long")}` : `Runs out in the next ${NEXT} days`}
        papers={next}
        today={today}
        empty="Nothing does."
      />
      {undated.length > 0 && (
        <p className="card">
          {undated.length === 1 ? "One date isn't" : `${undated.length} dates aren't`} on record, so nobody is
          reminded of {undated.length === 1 ? "it" : "them"}.{" "}
          <Link to="/compliance/holders?show=missing">See which</Link>
        </p>
      )}
    </>
  );
}

function PaperRows(props: {
  title: React.ReactNode;
  papers: Paper[];
  today: string;
  holder?: boolean;
  empty?: string;
}) {
  const { title, papers, today, holder = true, empty } = props;
  if (!papers.length && !empty) return null;
  return (
    <section className="card list loads">
      <h2>{title}</h2>
      {!papers.length && <p className="muted">{empty}</p>}
      <ul>
        {papers.map((paper) => {
          const { title: says, tone } = leftSays(paper.on, today);
          const to = paper.record ? `/compliance/records/${paper.record.id}` : undefined;
          return (
            <li key={paper.key} className="load acts">
              <span>
                {to ? (
                  <Link to={to}>
                    <strong>{paper.what}</strong>
                  </Link>
                ) : (
                  <strong>{paper.what}</strong>
                )}
                {holder && (
                  <span className="muted">
                    <Link to={holderPath(paper.holder)}>{paper.holder.name}</Link>
                  </span>
                )}
              </span>
              <span>
                <span>{paper.on && dayFull(paper.on, today)}</span>
                <span className={`say tone-${tone}`}>{says}</span>
              </span>
              <span className="amount">
                <RenewButton paper={paper} quiet />
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const SHOW = {
  "": "Everything",
  missing: "Without a date on record",
  company: "The company",
  driver: "Drivers",
  truck: "Trucks",
  trailer: "Trailers",
};
const MOST = 100;

/** What each driver, truck and trailer has on record, and what is missing. */
function Holders() {
  const today = dayOf(useNow());
  const { params, q, set, box } = useAsked();
  const holdings = useHoldings();
  const show = params.get("show") ?? "";
  const words = q.toLowerCase();
  const groups = new Map<string, { holder: Holder; papers: Paper[] }>();
  for (const paper of papersOf(holdings.found, today)) {
    if (show === "missing" ? paper.on !== undefined : show in SHOW && show && paper.holder.kind !== show)
      continue;
    if (!paper.holder.name.toLowerCase().includes(words)) continue;
    const group = groups.get(paper.holder.id) ?? { holder: paper.holder, papers: [] };
    group.papers.push(paper);
    groups.set(paper.holder.id, group);
  }
  const all = [...groups.values()];
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="Name or unit number" {...box} />
        </label>
        <label className="field">
          Show
          <select value={show in SHOW ? show : ""} onChange={(e) => set("show", e.target.value)}>
            {Object.entries(SHOW).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </search>
      <Missing holdings={holdings} />
      {holdings.pending ? (
        <p className="muted" role="status">
          Reading records…
        </p>
      ) : (
        <>
          {all.length > MOST && (
            <p className="old">
              These are the first {MOST} of {all.length}. Search to find the others.
            </p>
          )}
          {all.slice(0, MOST).map(({ holder, papers }) => (
            <PaperRows
              key={holder.id}
              title={<Link to={holderPath(holder)}>{holder.name}</Link>}
              papers={papers}
              today={today}
              holder={false}
            />
          ))}
          {!all.length && <p className="card muted">There is nothing like that.</p>}
        </>
      )}
    </>
  );
}

/** One driver's, truck's or trailer's papers, or the company's own. */
function HolderPage({ kind }: { kind: HolderKind }) {
  const { id = "company" } = useParams();
  const today = dayOf(useNow());
  const may = useCan();
  const holdings = useHoldings();
  const papers = papersOf(holdings.found, today).filter(({ holder }) => holder.id === id);
  // Someone who left, or a truck that was sold: nothing of theirs runs out, and it is still on record.
  const past = papers.length
    ? []
    : (holdings.found.records ?? []).filter(({ holder }) => kind !== "company" && holder.id === id);
  const name = papers[0]?.holder.name ?? past[0]?.holder.label ?? (kind === "company" ? "The company" : "");
  useTitle(name || "Compliance");
  if (!holdings.pending && !holdings.failed.length && !name) return <NotFound />;
  const about =
    kind === "company"
      ? ""
      : `?holder=${encodeURIComponent(`${kind}:${id}`)}&name=${encodeURIComponent(name)}`;
  return (
    <>
      <p>
        <Link to="/compliance">Compliance</Link>
      </p>
      <header className="top">
        <h1>{name || "Compliance"}</h1>
        {name && !past.length && may("compliance.records.create") && (
          <Link className="button" to={`/compliance/new${about}`}>
            <Glyph>Add a record</Glyph>
          </Link>
        )}
      </header>
      <Missing holdings={holdings} />
      {holdings.pending ? (
        <p className="muted" role="status">
          Reading records…
        </p>
      ) : past.length ? (
        <section className="card list">
          <h2>Papers</h2>
          <p className="muted">
            {name} {kind === "driver" ? "has left" : "is archived"}, so nobody is reminded of these.
          </p>
          <ul>
            {past.map((record) => (
              <li key={record.id}>
                <Link to={`/compliance/records/${record.id}`}>{record.label}</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <PaperRows
          title="Papers"
          papers={papers}
          today={today}
          holder={false}
          empty="None are on record yet."
        />
      )}
    </>
  );
}

/** Every permit, filing and policy, its past terms too. */
function All() {
  const today = dayOf(useNow());
  const { params, q, set, box } = useAsked();
  const archived = params.get("status") === "archived";
  const query = useRecords(archived ? "true" : "false");
  const kind = params.get("kind") ?? "";
  const status = params.get("status") ?? "";
  const words = q.toLowerCase();
  const records = (query.data?.records ?? [])
    .filter(
      (record) =>
        (!(kind in KINDS) || record.kind === kind) &&
        (!(status in RECORD_STATUS) || record.status === status) &&
        [record.label, record.number, record.issuer, record.holder.label].some((text) =>
          text?.toLowerCase().includes(words),
        ),
    )
    .sort((a, b) => (a.expiresOn ?? "9999").localeCompare(b.expiresOn ?? "9999"));
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="Name, number, issuer or who holds it" {...box} />
        </label>
        <label className="field">
          Kind
          <select value={kind in KINDS ? kind : ""} onChange={(e) => set("kind", e.target.value)}>
            <option value="">Any</option>
            {(Object.keys(KINDS) as RecordKind[]).map((value) => (
              <option key={value} value={value}>
                {KINDS[value]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Status
          <select
            value={status in RECORD_STATUS ? status : ""}
            onChange={(e) => set("status", e.target.value)}
          >
            <option value="">Any but archived</option>
            {Object.entries(RECORD_STATUS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </search>
      <Reading query={query} what="Records">
        {query.data?.more && <p className="old">There are more records than this page can show.</p>}
        <section className="card list loads">
          <h2>Records{records.length > 0 && ` (${records.length})`}</h2>
          {!records.length && <p className="muted">There are no such records.</p>}
          <ul>
            {records.map((record) => (
              <li key={record.id} className="load">
                <span>
                  <Link to={`/compliance/records/${record.id}`}>
                    <strong>{record.label}</strong>
                  </Link>
                  <span className="muted">
                    {record.holder.kind === "company" ? "The company" : record.holder.label}
                  </span>
                </span>
                <span className={`say tone-${recordTone(record)}`}>{RECORD_STATUS[record.status]}</span>
                <span className="muted">{record.number}</span>
                <span className="amount">{record.expiresOn && dayFull(record.expiresOn, today)}</span>
              </li>
            ))}
          </ul>
        </section>
      </Reading>
    </>
  );
}

export function ComplianceSection() {
  const may = useCan();
  return (
    <Routes>
      <Route index element={<Views view="today" />} />
      <Route path="holders" element={<Views view="holders" />} />
      <Route path="all" element={<Views view="all" />} />
      {may("compliance.records.create") && <Route path="new" element={<NewRecord />} />}
      <Route path="records" element={<Navigate to="/compliance/all" replace />} />
      <Route path="records/:id" element={<RecordPage />} />
      {may("compliance.records.update") && <Route path="records/:id/edit" element={<EditRecord />} />}
      <Route path="company" element={<HolderPage kind="company" />} />
      <Route path="drivers/:id" element={<HolderPage kind="driver" />} />
      <Route path="trucks/:id" element={<HolderPage kind="truck" />} />
      <Route path="trailers/:id" element={<HolderPage kind="trailer" />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
