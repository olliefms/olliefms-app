import { Link, Navigate, NavLink, Route, Routes } from "react-router";
import { NotFound, useTitle } from "../app.js";
import { useAttention } from "../attention/attention.js";
import { money } from "../loads/model.js";
import { addDays, dayName, dayOf } from "../time.js";
import { useCan, useNow, useTrucks } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { Glyph } from "../ui/Glyph.js";
import { NeedRow } from "../ui/NeedRow.js";
import { Pager, usePiece } from "../ui/Pages.js";
import { Reading } from "../ui/Reading.js";
import { type Column, Flag, Say, Table } from "../ui/Table.js";
import { useTrailers } from "../ui/units.js";
import { AddWork, ItemActions, ReportDefect, UnitLink } from "./Actions.js";
import { ChecklistPage, InspectionPage, Inspections } from "./Inspections.js";
import {
  CATEGORIES,
  type Category,
  calendar,
  type Due,
  ENTRY,
  type Entry,
  type EntryKind,
  isOpenJob,
  JOB_STATUS,
  type Job,
  jobSays,
  maintenanceWords,
  sunday,
  undated,
  unitName,
  unitOf,
  unitOfDue,
  unitPath,
} from "./model.js";
import { ProgramForm, ProgramPage, Programs } from "./Programs.js";
import { DefectPage, JobPage, UnitPage } from "./pages.js";
import { monthStart, useCosts, useDefects, useDue, useInspected, useJobs } from "./queries.js";
import { DefectRows, DueList, JobRows } from "./Rows.js";

const VIEWS = {
  today: "Today",
  units: "By truck",
  work: "All work",
  inspections: "Inspections",
  programs: "Service plans",
};

function Views({ view }: { view: keyof typeof VIEWS }) {
  useTitle(view === "today" ? "Maintenance" : `Maintenance, ${VIEWS[view].toLowerCase()}`);
  const may = useCan();
  return (
    <>
      <header className="top">
        <h1>Maintenance</h1>
        <div className="actions">
          <nav className="views" aria-label="Views">
            <NavLink to="/maintenance" end>
              {VIEWS.today}
            </NavLink>
            <NavLink to="/maintenance/units">{VIEWS.units}</NavLink>
            <NavLink to="/maintenance/work">{VIEWS.work}</NavLink>
            {may("maintenance.inspections.list") && (
              <NavLink to="/maintenance/inspections">{VIEWS.inspections}</NavLink>
            )}
            <NavLink to="/maintenance/programs">{VIEWS.programs}</NavLink>
          </nav>
          {view === "programs" ? (
            may("maintenance.programs.create") && (
              <Link className="button" to="/maintenance/programs/new">
                <Glyph>New service plan</Glyph>
              </Link>
            )
          ) : view === "inspections" ? (
            <Link className="button quiet" to="/maintenance/inspections/checklist">
              Checklist
            </Link>
          ) : (
            <>
              <AddWork label="Add work" />
              <ReportDefect />
            </>
          )}
        </div>
      </header>
      {view === "today" ? (
        <Today />
      ) : view === "units" ? (
        <Units />
      ) : view === "work" ? (
        <Work />
      ) : view === "inspections" ? (
        <Inspections />
      ) : (
        <Programs />
      )}
    </>
  );
}

function Today() {
  const now = useNow();
  const today = dayOf(now);
  const attention = useAttention("maintenance");
  const jobs = useJobs({ open: "true" });
  const defects = useDefects();
  const items = attention.data ?? [];
  const listed = new Set(items.map(({ subject }) => subject.id));
  const loose = (jobs.data?.jobs ?? []).filter((job) => job.status === "in_progress" || !job.scheduledFor);
  return (
    <div className="today">
      <div>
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
                const { title, tone, more } = maintenanceWords(item, today);
                const kind = item.subject.type === "trailer" ? "trailer" : "truck";
                return (
                  <NeedRow
                    key={item.key}
                    to={
                      item.kind === "defect_open"
                        ? `/maintenance/defects/${item.subject.id}`
                        : unitPath({ kind, id: item.subject.id })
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
        <OffTheRoad />
        <Spent today={today} />
      </div>
      <div>
        <Reading query={jobs} what="Work">
          <Calendar jobs={jobs.data?.jobs ?? []} today={today} />
          <JobRows title="In progress or unscheduled" jobs={loose} today={today} />
        </Reading>
        <Reading query={defects} what="Defects">
          <DefectRows
            title="Other defects"
            defects={(defects.data ?? []).filter((defect) => !listed.has(defect.id))}
            now={now}
          />
        </Reading>
      </div>
    </div>
  );
}

/** Trucks and trailers that aren't to be dispatched, and why. */
function OffTheRoad() {
  const trucks = useTrucks();
  const trailers = useTrailers();
  const may = useCan();
  if (!may("trucks.list")) return null;
  // Neither list says anything of the other, so both are read before anything is claimed.
  const both = trucks.data === undefined ? trucks : trailers;
  const off = [
    ...(trucks.data ?? []).map((truck) => ({ ...truck, kind: "truck" as const })),
    ...(trailers.data ?? []).map((trailer) => ({ ...trailer, kind: "trailer" as const })),
  ].filter((unit) => unit.outOfService);
  return (
    <section className="card list">
      <h2>Out of service{off.length > 0 && ` (${off.length})`}</h2>
      <Reading query={both} what={both === trucks ? "Trucks" : "Trailers"}>
        {!off.length && <p className="muted">None.</p>}
        <ul>
          {off.map((unit) => (
            <li key={unit.id}>
              <UnitLink unit={{ kind: unit.kind, id: unit.id, number: unit.unitNumber }} />
              {unit.outOfServiceReason && <p className="muted">{unit.outOfServiceReason}</p>}
            </li>
          ))}
        </ul>
      </Reading>
    </section>
  );
}

function Spent({ today }: { today: string }) {
  const costs = useCosts(monthStart(today), today);
  if (!costs.isEnabled) return null;
  const groups = costs.data?.groups ?? [];
  return (
    <section className="card">
      <h2>Spent this month</h2>
      <Reading query={costs} what="Spending">
        {groups.length ? (
          <dl className="facts">
            {groups.map(({ key, approved }) => (
              <div key={key}>
                <dt>{CATEGORIES[key as Category] ?? key}</dt>
                <dd>{money(approved)}</dd>
              </div>
            ))}
            <div className="total">
              <dt>Total</dt>
              <dd>{money(groups.reduce((sum, { approved }) => sum + approved, 0))}</dd>
            </div>
          </dl>
        ) : (
          <p className="muted">No maintenance expenses.</p>
        )}
      </Reading>
    </section>
  );
}

const WEEKS = 5;
const TONE: Record<EntryKind, string> = {
  overdue: "bad",
  working: "good",
  booked: "good",
  due: "watch",
  guess: "watch",
};

/** The weeks ahead: work booked, and what falls due. On a phone, only the days with something. */
function Calendar({ jobs, today }: { jobs: Job[]; today: string }) {
  const due = useDue();
  const inspected = useInspected();
  const first = sunday(today);
  const entries = calendar(jobs, due.data ?? [], inspected.units, today);
  const all = Array.from({ length: WEEKS * 7 }, (_, i) => addDays(first, i));
  const without = undated(due.data ?? [], today).length;
  const any = all.some((day) => entries.has(day));
  return (
    <section className="card list">
      <h2>The next {WEEKS} weeks</h2>
      <Reading query={due} what="Due">
        <ul className="legend">
          {(Object.keys(ENTRY) as EntryKind[]).map((kind) => (
            <li key={kind}>
              <i className={`on tone-${TONE[kind]} is-${kind}`} />
              {ENTRY[kind]}
            </li>
          ))}
        </ul>
        {!any && <p className="muted">Nothing scheduled or due.</p>}
        {inspected.failed && (
          <p className="problem" role="alert">
            Some annual inspections couldn't be loaded.
          </p>
        )}
        {without > 0 && (
          <p className="muted">
            {without === 1 ? "1 service has" : `${without} services have`} no date, only miles or engine
            hours. <Link to="/maintenance/units">View by truck</Link>
          </p>
        )}
        <div className="weekdays muted" aria-hidden="true">
          {all.slice(0, 7).map((day) => (
            <span key={day}>{dayName(day).slice(0, 3)}</span>
          ))}
        </div>
        <ol className="calendar">
          {all.map((day) => {
            const here = entries.get(day) ?? [];
            return (
              <li
                key={day}
                className={[!here.length && "none", day < today && "past", day === today && "is-today"]
                  .filter(Boolean)
                  .join(" ")}
              >
                <time dateTime={day}>
                  <span className="long">{day === today ? "Today" : dayName(day)}</span>
                  <span className="short" aria-hidden="true">
                    {day === today
                      ? "Today"
                      : day.endsWith("-01") || day === first
                        ? dayName(day).slice(5)
                        : Number(day.slice(8))}
                  </span>
                </time>
                {here.map((entry) => (
                  <OnDay key={entry.key} entry={entry} />
                ))}
              </li>
            );
          })}
        </ol>
      </Reading>
    </section>
  );
}
const OnDay = ({ entry: { kind, unit, what, to } }: { entry: Entry }) => (
  <Link className={`on tone-${TONE[kind]} is-${kind}`} to={to}>
    <strong>{unit.kind === "truck" ? unit.number : `Trailer ${unit.number}`}</strong> {what}
    <span className="how">{ENTRY[kind]}</span>
  </Link>
);

/** Every truck and trailer with a service plan, the one with the most pressing service first. */
function Units() {
  const today = dayOf(useNow());
  const { q, box } = useAsked();
  const query = useDue();
  const units = new Map<string, Due[]>();
  for (const service of query.data ?? [])
    units.set(service.unitId, [...(units.get(service.unitId) ?? []), service]);
  const words = q.toLowerCase();
  const shown = [...units.values()].filter(([first]) =>
    first ? unitName(unitOfDue(first)).toLowerCase().includes(words) : false,
  );
  const list = usePiece(shown);
  return (
    <>
      <search className="filters">
        <label className="field">
          Search
          <input type="search" maxLength={64} placeholder="Truck or trailer number" {...box} />
        </label>
      </search>
      <Reading query={query} what="Due">
        {shown.length > 0 && (
          <div className="card list loads holders">
            {list.rows.map(
              (services) =>
                services[0] && (
                  <section key={services[0].unitId}>
                    <h2>
                      <UnitLink unit={unitOfDue(services[0])} />
                    </h2>
                    <DueList due={services} today={today} />
                  </section>
                ),
            )}
          </div>
        )}
        <Pager list={list} what="units" />
        {!shown.length && (
          <p className="card muted">
            {units.size ? "No matching unit in a service plan." : "No units in a service plan."}
          </p>
        )}
      </Reading>
    </>
  );
}

const SINCE = 365;
const WHOLE_DAY = /^20\d{2}-\d{2}-\d{2}$/;

const workColumns = (today: string): Column<Job>[] => [
  {
    name: "Job",
    cell: ({ id, description }) => <Link to={`/maintenance/jobs/${id}`}>{description}</Link>,
  },
  {
    name: "Unit",
    cell: (job) => (
      <>
        <UnitLink unit={unitOf(job)} />
        {isOpenJob(job) && job.outOfService && <Flag>Out of service</Flag>}
      </>
    ),
  },
  { name: "Type", cell: ({ category }) => CATEGORIES[category] },
  { name: "Vendor", cell: ({ vendor }) => vendor },
  { name: "Work order", cell: ({ workOrderRef }) => workOrderRef },
  { name: "Status", cell: (job) => <Say {...jobSays(job, today)} /> },
];
function Work() {
  const today = dayOf(useNow());
  const { params, set } = useAsked();
  const asked = params.get("status") ?? "";
  const status = asked in JOB_STATUS ? (asked as Job["status"]) : undefined;
  const kind = params.get("kind") ?? "";
  const category = kind in CATEGORIES ? (kind as Category) : undefined;
  const typed = params.get("since") ?? "";
  const since = WHOLE_DAY.test(typed) ? typed : addDays(today, -SINCE);
  const jobs = useJobs({
    ...(status ? { status } : { open: "true" as const }),
    ...(category ? { category } : {}),
    ...(status === "completed" ? { from: since } : {}),
  });
  const list = usePiece(jobs.data?.jobs ?? []);
  return (
    <>
      <search className="filters">
        <label className="field">
          Which
          <select value={status ?? ""} onChange={(e) => set("status", e.target.value)}>
            <option value="">All open</option>
            {Object.entries(JOB_STATUS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Type
          <select value={category ?? ""} onChange={(e) => set("kind", e.target.value)}>
            <option value="">Any</option>
            {Object.entries(CATEGORIES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {status === "completed" && (
          <label className="field">
            Done since
            <input
              type="date"
              defaultValue={since}
              onChange={(e) => WHOLE_DAY.test(e.target.value) && set("since", e.target.value)}
            />
          </label>
        )}
      </search>
      <Reading query={jobs} what="Work">
        {jobs.data?.more && <p className="old">Showing the newest.</p>}
        <Table title="Work" columns={workColumns(today)} rows={list.rows} empty="No jobs found." />
        <Pager list={list} what="jobs" />
      </Reading>
    </>
  );
}

export const MaintenanceSection = () => {
  const may = useCan();
  return (
    <Routes>
      <Route index element={<Views view="today" />} />
      <Route path="units" element={<Views view="units" />} />
      <Route path="work" element={<Views view="work" />} />
      <Route path="jobs" element={<Navigate to="/maintenance/work" replace />} />
      <Route path="jobs/:id" element={<JobPage />} />
      <Route path="inspections" element={<Views view="inspections" />} />
      <Route path="inspections/checklist" element={<ChecklistPage />} />
      <Route path="inspections/:id" element={<InspectionPage />} />
      <Route path="defects/:id" element={<DefectPage />} />
      <Route path="trucks/:id" element={<UnitPage kind="truck" />} />
      <Route path="trailers/:id" element={<UnitPage kind="trailer" />} />
      <Route path="programs" element={<Views view="programs" />} />
      {may("maintenance.programs.create") && <Route path="programs/new" element={<ProgramForm />} />}
      <Route path="programs/:id" element={<ProgramPage />} />
      {may("maintenance.programs.update") && (
        <Route path="programs/:id/edit" element={<ProgramForm editing />} />
      )}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
};
