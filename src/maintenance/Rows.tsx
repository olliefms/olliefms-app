import { Link } from "react-router";
import { ago } from "../time.js";
import { AddWork, DefectActions, UnitLink } from "./Actions.js";
import {
  CATEGORIES,
  type Defect,
  type Due,
  dueSays,
  every,
  howFar,
  isOpenJob,
  type Job,
  jobSays,
  unitName,
  unitOf,
  unitOfDue,
} from "./model.js";

/** A group of jobs under one heading. */
export function JobRows(props: {
  title: string;
  jobs: Job[];
  today: string;
  empty?: string;
  unit?: boolean;
}) {
  const { title, jobs, today, empty, unit = true } = props;
  if (!jobs.length && !empty) return null;
  return (
    <section className="card list loads">
      <h2>
        {title}
        {jobs.length > 0 && ` (${jobs.length})`}
      </h2>
      {!jobs.length && <p className="muted">{empty}</p>}
      <ul>
        {jobs.map((job) => {
          const { title: says, tone } = jobSays(job, today);
          return (
            <li key={job.id} className="load">
              <span>
                <Link to={`/maintenance/jobs/${job.id}`}>
                  <strong>{job.description}</strong>
                </Link>
                <span className="muted">
                  {unit ? <UnitLink unit={unitOf(job)} /> : CATEGORIES[job.category]}
                </span>
              </span>
              <span className={`say tone-${tone}`}>{says}</span>
              <span className="muted">{job.vendor}</span>
              <span className="amount">{isOpenJob(job) && job.outOfService && "Out of service"}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The services of one unit, or of several where `unit` names each. */
export function DueRows(props: { title: React.ReactNode; due: Due[]; today: string; empty?: string }) {
  const { title, due, today, empty } = props;
  return (
    <section className="card list loads">
      <h2>{title}</h2>
      {!due.length && <p className="muted">{empty}</p>}
      <DueList due={due} today={today} />
    </section>
  );
}

export function DueList({ due, today }: { due: Due[]; today: string }) {
  return (
    <ul>
      {due.map((service) => {
        const { title: says, tone } = dueSays(service);
        const far = howFar(service, today);
        const unit = unitOfDue(service);
        return (
          <li key={`${service.unitId} ${service.serviceId}`} className="load acts">
            <span>
              <strong>{service.serviceName}</strong>
              <span className="muted">{every(service.intervals)}</span>
            </span>
            <span>
              <span className={`say tone-${tone}`}>{says}</span>
              <span className="muted">{far.length > 0 && `Due ${far.join("; ")}`}</span>
            </span>
            <span className="amount">
              {service.openMaintenanceId ? (
                <Link to={`/maintenance/jobs/${service.openMaintenanceId}`}>
                  View job<span className="hidden"> for {service.serviceName}</span>
                </Link>
              ) : (
                <AddWork
                  start={{
                    unit,
                    service: {
                      id: service.serviceId,
                      name: service.serviceName,
                      category: service.category,
                    },
                  }}
                  label="Schedule"
                  of={`${service.serviceName}, ${unitName(unit)}`}
                  quiet
                />
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const DEFECT_STATUS: Record<Defect["status"], string> = {
  open: "Open",
  scheduled: "Repair planned",
  resolved: "Closed",
};
export function DefectRows(props: { title: string; defects: Defect[]; now: number; unit?: boolean }) {
  const { title, defects, now, unit = true } = props;
  if (!defects.length) return null;
  return (
    <section className="card list">
      <h2>{title}</h2>
      <ul>
        {defects.map((defect) => (
          <li key={defect.id}>
            <Link to={`/maintenance/defects/${defect.id}`}>
              <strong>
                {unit ? `${unitName(unitOf(defect))}: ${defect.description}` : defect.description}
              </strong>
            </Link>
            <p className="muted">
              {DEFECT_STATUS[defect.status]}. {CATEGORIES[defect.category]}, reported{" "}
              {ago(defect.reportedAt, now)}.
              {defect.unsafe && defect.status !== "resolved" && " Unsafe to drive."}
              {defect.repeatOfId && " Repeat."}
            </p>
            <DefectActions defect={defect} />
          </li>
        ))}
      </ul>
    </section>
  );
}
