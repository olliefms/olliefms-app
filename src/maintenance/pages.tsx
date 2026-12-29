import { OllieApiError, type Result } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useTitle } from "../app.js";
import { ExpenseForm } from "../expenses/Actions.js";
import { useFleetClock } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { dayFull, dayOf, when } from "../time.js";
import { useCan, useHolds, useNow, useOn } from "../trips/queries.js";
import { NamedDocuments } from "../ui/Documents.js";
import { Fact, FactGroup, FactGroups } from "../ui/Facts.js";
import { Reading } from "../ui/Reading.js";
import { Clocks, Recorded } from "../ui/Recorded.js";
import { Opens } from "../ui/Sheets.js";
import { AddWork, DefectActions, JobActions, ReportDefect, UnitLink } from "./Actions.js";
import { ReportLinks, unitReports } from "./Inspections.js";
import {
  CATEGORIES,
  type Defect,
  type Job,
  jobSays,
  miles,
  type UnitKind,
  unitName,
  unitOf,
  unitOfDue,
} from "./model.js";
import { useDefect, useDefects, useDue, useJob, useJobs } from "./queries.js";
import { DefectRows, DueRows, JobRows } from "./Rows.js";

const Back = () => (
  <p>
    <Link to="/maintenance">Maintenance</Link>
  </p>
);
const gone = (query: { error: Error | null; data: unknown }) =>
  query.error instanceof OllieApiError && query.error.status === 404 && !query.data;

export function JobPage() {
  const { id = "" } = useParams();
  const query = useJob(id);
  if (gone(query)) return <NotFound />;
  return (
    <>
      <Back />
      <Reading query={query} what="Job">
        {query.data && <JobDetail key={id} job={query.data} />}
      </Reading>
    </>
  );
}

/** The expenses behind what a job cost, and adding one. */
function JobCosts({ job }: { job: Job }) {
  const may = useCan();
  const ids = job.costs?.expenseIds ?? [];
  const holds = useHolds();
  const unit = unitOf(job);
  const field = unit.kind === "truck" ? "truckId" : "trailerId";
  return (
    <div className="actions">
      {may("expenses.get") &&
        ids.map((id, i) => (
          <Link key={id} to={`/expenses/${id}`}>
            {ids.length === 1 ? "Expense" : `Expense ${i + 1}`}
          </Link>
        ))}
      {holds("expenses:write") && may("expenses.create") && !job.cancelled && (
        <Opens
          sheet={(close) => (
            <ExpenseForm
              start={{
                maintenanceId: job.id,
                draft: {
                  category: "repair",
                  vendor: job.vendor ?? "",
                  [field]: unit.id,
                  ...(job.completed ? { incurredOn: job.completed.on } : {}),
                },
                names: { [unit.id]: unitName(unit) },
              }}
              close={close}
            />
          )}
        >
          Add cost
        </Opens>
      )}
    </div>
  );
}

function JobDetail({ job }: { job: Job }) {
  const today = dayOf(useNow());
  const { title, tone } = jobSays(job, today);
  const unit = unitOf(job);
  const defects = useDefects(unit).data?.filter((defect) => job.defectIds.includes(defect.id)) ?? [];
  useTitle(`${job.description}, ${unitName(unit)}`);
  return (
    <>
      <header className="top">
        <div>
          <p>
            <UnitLink unit={unit} />
          </p>
          <h1 className="record">{job.description}</h1>
          <p className={`say tone-${tone}`}>{title}</p>
        </div>
        <JobActions job={job} />
      </header>
      {job.outOfService && !job.completed && !job.cancelled && (
        <p className="old">{unitName(unit)} is out of service until completed.</p>
      )}
      {job.cancelled && (
        <p className="old">
          Canceled {when(job.cancelled.at)}. {job.cancelled.reason}
        </p>
      )}
      <div className="trip">
        <div>
          <section className="card">
            <h2>Details</h2>
            <FactGroups>
              <FactGroup>
                <Fact name="Type">
                  {CATEGORIES[job.category]}
                  {job.annualInspection && ", the annual inspection"}
                </Fact>
                <Fact name="Shop">{job.vendor}</Fact>
                <Fact name="Work order">{job.workOrderRef}</Fact>
              </FactGroup>
              <FactGroup>
                <Fact name="Scheduled for">{job.scheduledFor && dayFull(job.scheduledFor, today)}</Fact>
                <Fact name="Started">{job.startedAt && when(job.startedAt)}</Fact>
                <Fact name="Done">{job.completed && dayFull(job.completed.on, today)}</Fact>
                <Fact name="Odometer">{job.odometer !== null && miles(job.odometer)}</Fact>
                <Fact name="Engine hours">{job.engineHours}</Fact>
              </FactGroup>
            </FactGroups>
            {job.notes && <p className="notes">{job.notes}</p>}
          </section>
          {defects.length > 0 && (
            <section className="card list">
              <h2>Linked defects</h2>
              <ul>
                {defects.map((defect) => (
                  <li key={defect.id}>
                    <Link to={`/maintenance/defects/${defect.id}`}>{defect.description}</Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <div>
          {job.costs && (
            <section className="card">
              <h2>Cost</h2>
              {job.costs.expenseIds.length ? (
                <dl className="facts">
                  <Fact name="Approved">{money(job.costs.approved)}</Fact>
                  <Fact name="Pending review">{job.costs.submitted > 0 && money(job.costs.submitted)}</Fact>
                </dl>
              ) : (
                <p className="muted">No costs.</p>
              )}
              <JobCosts job={job} />
            </section>
          )}
          <NamedDocuments ids={job.documentIds} />
        </div>
      </div>
    </>
  );
}

export function DefectPage() {
  const { id = "" } = useParams();
  const query = useDefect(id);
  if (gone(query)) return <NotFound />;
  return (
    <>
      <Back />
      <Reading query={query} what="Defect">
        {query.data && <DefectDetail key={id} defect={query.data} />}
      </Reading>
    </>
  );
}

function DefectDetail({ defect }: { defect: Defect }) {
  const unit = unitOf(defect);
  const { zone } = useFleetClock();
  useTitle(`Defect on ${unitName(unit)}`);
  return (
    <Clocks zones={defect.inspectionIds.length ? [zone] : []}>
      <header className="top">
        <div>
          <p>
            <UnitLink unit={unit} />
          </p>
          <h1 className="record">Defect on {unitName(unit)}</h1>
          <p
            className={`say tone-${defect.status === "resolved" ? "good" : defect.unsafe ? "bad" : "watch"}`}
          >
            {defect.status === "resolved"
              ? "Closed"
              : `${defect.unsafe ? "Unsafe to drive" : "Open"}${defect.status === "scheduled" ? ", repair planned" : ""}`}
          </p>
        </div>
        <DefectActions defect={defect} />
      </header>
      {defect.repeatOfId && (
        <p className="old">
          Found again after it was <Link to={`/maintenance/defects/${defect.repeatOfId}`}>closed</Link>.
        </p>
      )}
      {defect.outOfService && (
        <p className="old">{unitName(unit)} is out of service because of this defect.</p>
      )}
      <div className="trip">
        <section className="card">
          <h2>Description</h2>
          <p className="notes">{defect.description}</p>
          <dl className="facts">
            <Fact name="Area">{CATEGORIES[defect.category]}</Fact>
            <Fact name="Reported">
              <Recorded at={defect.reportedAt} />
            </Fact>
            <Reporters ids={defect.reportedByDriverIds} />
            <Fact name="Odometer">{defect.odometer !== null && miles(defect.odometer)}</Fact>
            <Fact name="Inspections">
              {defect.inspectionIds.length > 0 && <ReportLinks ids={defect.inspectionIds} />}
            </Fact>
            <Fact name="Repair">
              {defect.maintenanceId && <Link to={`/maintenance/jobs/${defect.maintenanceId}`}>View job</Link>}
            </Fact>
            <Fact name="Closed">
              {defect.resolved && (
                <>
                  <Recorded at={defect.resolved.at} />,{" "}
                  {defect.resolved.resolution === "repaired" ? "repaired" : "no repair needed"}
                </>
              )}
            </Fact>
          </dl>
          {defect.resolved?.note && <p className="notes">{defect.resolved.note}</p>}
          {defect.acknowledgements.length > 0 && (
            <p className="muted">Seen by drivers before driving: {defect.acknowledgements.length}</p>
          )}
        </section>
        <NamedDocuments ids={defect.documentIds} />
      </div>
    </Clocks>
  );
}

/** Who was in the truck when a defect was reported. */
function Reporters({ ids }: { ids: string[] }) {
  const { client } = useInstall().session;
  const allowed = useCan()("drivers.get");
  const { data } = useQuery({
    queryKey: ["drivers", "names", ids],
    enabled: allowed && ids.length > 0,
    queryFn: () => Promise.all(ids.map(async (id) => (await client.drivers.get(id)).name)),
  });
  return <Fact name="By">{data?.join(" and ")}</Fact>;
}

/** One truck or trailer: what is due on it, what is wrong with it and what was done. */
export function UnitPage({ kind }: { kind: UnitKind }) {
  const { client } = useInstall().session;
  const { id = "" } = useParams();
  const now = useNow();
  const today = dayOf(now);
  const may = useCan()("trucks.get");
  const on = useOn();
  const asset = useQuery({
    queryKey: [`${kind}s`, "one", id],
    enabled: may,
    queryFn: async (): Promise<Result<"trucks.get"> | Result<"trailers.get">> =>
      kind === "truck" ? client.trucks.get(id) : client.trailers.get(id),
  });
  const due = useDue(id);
  const jobs = useJobs(kind === "truck" ? { truckId: id } : { trailerId: id });
  const defects = useDefects({ kind, id, number: "" });
  const first = due.data?.[0];
  const record = jobs.data?.jobs[0] ?? defects.data?.[0];
  const number = asset.data?.unitNumber ?? (first ? unitOfDue(first).number : record?.unitNumber) ?? "";
  const unit = { kind, id, number };
  const name = number ? unitName(unit) : kind === "truck" ? "Truck" : "Trailer";
  useTitle(name);
  if (gone(asset)) return <NotFound />;
  const all = jobs.data?.jobs ?? [];
  const open = all.filter((job) => job.status === "open" || job.status === "in_progress");
  return (
    <>
      <Back />
      <header className="top">
        <div>
          <h1 className="record">{name}</h1>
          {asset.data && (
            <p className="muted">
              {[
                [asset.data.year, asset.data.make].filter(Boolean).join(" "),
                asset.data.inspectionDueOn &&
                  `Annual inspection due ${dayFull(asset.data.inspectionDueOn, today)}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
        <div className="actions">
          {on("inspections") && <Link to={unitReports(kind, id)}>Inspections</Link>}
          {!asset.data?.archived && (
            <>
              <AddWork start={{ unit }} label="Add work" />
              <ReportDefect unit={unit} />
            </>
          )}
        </div>
      </header>
      {asset.data?.archived && <p className="old">{name} is archived.</p>}
      {asset.data?.outOfService && (
        <p className="old">
          Out of service{asset.data.outOfServiceAt && ` since ${when(asset.data.outOfServiceAt)}`}.{" "}
          {asset.data.outOfServiceReason}
        </p>
      )}
      <Reading query={defects} what="Defects">
        <DefectRows
          title="Defects"
          unit={false}
          defects={(defects.data ?? []).filter((defect) => defect.status !== "resolved")}
          now={now}
        />
      </Reading>
      <Reading query={due} what="Due">
        <DueRows title="Service" due={due.data ?? []} today={today} empty="Not in a service plan." />
      </Reading>
      <Reading query={jobs} what="Work">
        <JobRows title="Open work" jobs={open} today={today} unit={false} />
        <JobRows
          title="History"
          jobs={all.filter((job) => !open.includes(job))}
          today={today}
          unit={false}
          empty="No history."
        />
      </Reading>
    </>
  );
}
