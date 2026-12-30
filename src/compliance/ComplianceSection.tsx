import { useEffect, useRef } from "react";
import { Link, Navigate, NavLink, Route, Routes, useParams, useSearchParams } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { type Item, useAttention } from "../attention/attention.js";
import { addDays, dayFull, dayOf } from "../time.js";
import { useCan, useNow, useOn } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { Glyph } from "../ui/Glyph.js";
import { NeedRow } from "../ui/NeedRow.js";
import { Pager, usePiece } from "../ui/Pages.js";
import { Reading } from "../ui/Reading.js";
import { type Column, Say, Table } from "../ui/Table.js";
import { ItemActions, RenewButton } from "./Actions.js";
import { useLeases } from "./carriers.js";
import { AddLease, LeaseList, LeasePage, LeasesTo } from "./Leases.js";
import {
  type ComplianceRecord,
  complianceWords,
  fieldOf,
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
import { AddSafetyRecord, Safety, ScoresView, useSafetyRecords } from "./Safety.js";

const VIEWS = {
  today: "Expiring",
  holders: "By driver or truck",
  all: "All records",
  leases: "Leases",
  safety: "Safety",
  scores: "Scores",
};

function Views({ view }: { view: keyof typeof VIEWS }) {
  useTitle(view === "today" ? "Compliance" : `Compliance, ${VIEWS[view].toLowerCase()}`);
  const may = useCan();
  const safety = useSafetyRecords();
  const leases = useLeases();
  // On a phone the views run off the side, and the one on screen has to be in sight.
  const reads = !!safety.data || !!leases.data;
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => {
    if (view && reads)
      tabs.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [view, reads]);
  const about = view === "safety" || view === "scores";
  if (about ? safety.data === null : view === "leases" && leases.data === null) return <NotFound />;
  return (
    <>
      <header className="top">
        <h1>Compliance</h1>
        <div className="actions">
          <nav ref={tabs} className="views" aria-label="Views">
            <NavLink to="/compliance" end>
              {VIEWS.today}
            </NavLink>
            <NavLink to="/compliance/holders">{VIEWS.holders}</NavLink>
            {may("compliance.records.list") && <NavLink to="/compliance/all">{VIEWS.all}</NavLink>}
            {(view === "leases" || !!leases.data?.length || (leases.data && may("leases.create"))) && (
              <NavLink to="/compliance/leases">{VIEWS.leases}</NavLink>
            )}
            {safety.data && <NavLink to="/compliance/safety">{VIEWS.safety}</NavLink>}
            {safety.data && <NavLink to="/compliance/scores">{VIEWS.scores}</NavLink>}
          </nav>
          {view === "safety" && may("safetyRecords.create") && <AddSafetyRecord />}
          {view === "leases" && <AddLease />}
          {!about && view !== "leases" && may("compliance.records.create") && (
            <Link className="button" to="/compliance/new">
              <Glyph>Add record</Glyph>
            </Link>
          )}
        </div>
      </header>
      {view === "today" ? (
        <Today />
      ) : view === "holders" ? (
        <Holders />
      ) : view === "all" ? (
        <All />
      ) : view === "leases" ? (
        <LeaseList />
      ) : view === "safety" ? (
        <Safety />
      ) : (
        <ScoresView />
      )}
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
      {holdings.more && <p className="old">Not all records are shown.</p>}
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
            ? "Needs attention"
            : items.length
              ? `${items.length} need${items.length === 1 ? "s" : ""} attention`
              : "Nothing needs attention"}
        </h2>
        <Reading query={attention} what="Needs attention">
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
            Loading records…
          </p>
        ) : (
          <Ahead papers={papers} today={today} items={items} />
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

/** What expires in the next 12 months, month by month, and the papers of the one chosen. */
function Ahead({ papers, today, items }: { papers: Paper[]; today: string; items: Item[] }) {
  const [params] = useSearchParams();
  const year = yearAhead(papers, today);
  const chosen = year.find(({ month }) => month === params.get("month"))?.month;
  const most = Math.max(1, ...year.map(({ count }) => count));
  const dated = running(papers);
  // What the list beside this one has already isn't told twice.
  const beside = (paper: Paper) =>
    items.some((item) =>
      paper.record
        ? paper.record.id === item.subject.id
        : paper.holder.id === item.subject.id && fieldOf(item) === paper.field,
    );
  const over = dated.filter((paper) => paper.on < today && !beside(paper));
  const until = addDays(today, NEXT);
  const within = dated.filter(({ on }) => on >= today && on <= until);
  const next = chosen
    ? dated.filter(({ on }) => on >= today && on.startsWith(chosen))
    : within.filter((paper) => !beside(paper));
  const also = next.length < within.length;
  const undated = papers.filter(({ on }) => on === undefined);
  return (
    <>
      <section className="card">
        <h2>Expirations, next 12 months</h2>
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
      <PaperRows title="Expired" papers={over} today={today} />
      <PaperRows
        title={
          chosen
            ? `Expires in ${monthName(chosen, "long")}`
            : `${also ? "Also expires" : "Expires"} within ${NEXT} days`
        }
        papers={next}
        today={today}
        {...(chosen || !also ? { empty: "None." } : {})}
      />
      {undated.length > 0 && (
        <p className="card">
          {undated.length === 1 ? "1 missing date" : `${undated.length} missing dates`}: no reminders for{" "}
          {undated.length === 1 ? "it" : "them"}. <Link to="/compliance/holders?show=missing">View</Link>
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
      <PaperList papers={papers} today={today} holder={holder} />
    </section>
  );
}

function PaperList({ papers, today, holder }: { papers: Paper[]; today: string; holder: boolean }) {
  return (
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
  );
}

const SHOW = {
  "": "All",
  missing: "No date on record",
  company: "Company",
  driver: "Drivers",
  truck: "Trucks",
  trailer: "Trailers",
  carrier: "Carriers",
};
/** What each driver, truck and trailer has on record, and what is missing. */
function Holders() {
  const today = dayOf(useNow());
  const { params, q, set, box } = useAsked();
  const holdings = useHoldings();
  const on = useOn();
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
  const list = usePiece(all);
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
            {Object.entries(SHOW)
              .filter(
                ([value]) =>
                  (value !== "company" || on("compliance")) &&
                  (value !== "carrier" || show === value || !!holdings.found.leases?.length),
              )
              .map(([value, label]) => (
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
          Loading records…
        </p>
      ) : (
        <>
          {all.length > 0 && (
            <div className="card list loads holders">
              {list.rows.map(({ holder, papers }) => (
                <section key={holder.id}>
                  <h2>
                    <Link to={holderPath(holder)}>{holder.name}</Link>
                  </h2>
                  <PaperList papers={papers} today={today} holder={false} />
                </section>
              ))}
            </div>
          )}
          <Pager list={list} what="records" />
          {!all.length && <p className="card muted">No matches.</p>}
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
  const lessee = kind === "carrier" && holdings.found.leases?.find(({ carrier }) => carrier.id === id);
  const truck = kind === "truck" ? holdings.found.trucks?.find((one) => one.id === id) : undefined;
  const name =
    papers[0]?.holder.name ??
    past[0]?.holder.label ??
    (lessee ? lessee.carrier.name : kind === "company" ? "Company" : "");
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
            <Glyph>Add record</Glyph>
          </Link>
        )}
      </header>
      {kind === "carrier" && <LeasesTo carrierId={id} />}
      {truck?.leasedTo && (
        <p className="muted">
          Leased to {truck.leasedTo.carrierName}:{" "}
          <Link to={`/compliance/carriers/${truck.leasedTo.carrierId}`}>its permits and insurance</Link> count
          too.
        </p>
      )}
      <Missing holdings={holdings} />
      {holdings.pending ? (
        <p className="muted" role="status">
          Loading records…
        </p>
      ) : past.length ? (
        <section className="card list">
          <h2>Records</h2>
          <p className="muted">
            {name}{" "}
            {kind === "driver"
              ? "has left"
              : kind === "carrier"
                ? "has no truck leased to it now"
                : "is archived"}{" "}
            (no reminders)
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
        <PaperRows title="Records" papers={papers} today={today} holder={false} empty="No records yet." />
      )}
    </>
  );
}

const recordColumns = (today: string): Column<ComplianceRecord>[] => [
  { name: "Record", cell: ({ id, label }) => <Link to={`/compliance/records/${id}`}>{label}</Link> },
  {
    name: "Holder",
    cell: ({ holder }) => (
      <Link to={holderPath({ kind: holder.kind, id: holder.id ?? "" })}>
        {holder.kind === "company" ? "Company" : holder.label}
      </Link>
    ),
  },
  { name: "Kind", cell: ({ kind }) => KINDS[kind] },
  { name: "Number", cell: ({ number }) => number },
  { name: "Issuer", cell: ({ issuer }) => issuer },
  { name: "Expires", cell: ({ expiresOn }) => expiresOn && dayFull(expiresOn, today) },
  {
    name: "Status",
    cell: (record) => <Say title={RECORD_STATUS[record.status]} tone={recordTone(record)} />,
  },
];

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
  const list = usePiece(records);
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={100} placeholder="Name, number, issuer or holder" {...box} />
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
            <option value="">Active</option>
            {Object.entries(RECORD_STATUS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </search>
      <Reading query={query} what="Records">
        {query.data?.more && <p className="old">Not all records are shown.</p>}
        <Table title="Records" columns={recordColumns(today)} rows={list.rows} empty="No records found." />
        <Pager list={list} what="records" />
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
      {may("leases.list") && <Route path="leases" element={<Views view="leases" />} />}
      {may("leases.get") && <Route path="leases/:id" element={<LeasePage />} />}
      {may("safetyRecords.list") && <Route path="safety" element={<Views view="safety" />} />}
      {may("driverMeasures.list") && <Route path="scores" element={<Views view="scores" />} />}
      {may("compliance.records.create") && <Route path="new" element={<NewRecord />} />}
      <Route path="records" element={<Navigate to="/compliance/all" replace />} />
      <Route path="records/:id" element={<RecordPage />} />
      {may("compliance.records.update") && <Route path="records/:id/edit" element={<EditRecord />} />}
      <Route path="company" element={<HolderPage kind="company" />} />
      <Route path="drivers/:id" element={<HolderPage kind="driver" />} />
      <Route path="trucks/:id" element={<HolderPage kind="truck" />} />
      <Route path="trailers/:id" element={<HolderPage kind="trailer" />} />
      <Route path="carriers/:id" element={<HolderPage kind="carrier" />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
