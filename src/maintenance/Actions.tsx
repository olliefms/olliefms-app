import type { Body } from "@olliefms/sdk";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useInstall, useOnline } from "../app.js";
import type { Item } from "../attention/attention.js";
import { openedOn } from "../save.js";
import { addDays, dayOf } from "../time.js";
import { useCan, useHolds } from "../trips/queries.js";
import { fileNames, fileScan, ScanBox } from "../ui/Documents.js";
import { Glyph } from "../ui/Glyph.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { useSheets } from "../ui/Sheets.js";
import { findHolders, holderOf } from "../ui/units.js";
import {
  CATEGORIES,
  type Category,
  type Defect,
  isOpenJob,
  type Job,
  type Unit,
  unitBody,
  unitName,
  unitOf,
  unitPath,
  unread,
} from "./model.js";
import { useDefects, useIntervals, useJob, useMaintenanceSave } from "./queries.js";

const text = (typed: string) => typed.trim() || null;
const reading = (typed: string) => (typed ? Number(typed) : null);

/** The readings and the day of finished work. */
interface Done {
  completedOn: string;
  odometer: string;
  engineHours: string;
  nextInspectionDueOn: string;
}
const NOT_DONE: Done = { completedOn: "", odometer: "", engineHours: "", nextInspectionDueOn: "" };
const doneBody = (done: Done, annual: boolean): Body<"maintenance.complete"> => ({
  ...(done.completedOn ? { completedOn: done.completedOn } : {}),
  ...(done.odometer ? { odometer: Number(done.odometer) } : {}),
  ...(done.engineHours ? { engineHours: Number(done.engineHours) } : {}),
  ...(annual && done.nextInspectionDueOn ? { nextInspectionDueOn: done.nextInspectionDueOn } : {}),
});

/** What the odometer and the engine's clock said. A trailer can have a hub odometer. */
export function Readings(props: {
  readings: Pick<Done, "odometer" | "engineHours">;
  set: (change: Partial<Pick<Done, "odometer" | "engineHours">>) => void;
}) {
  const { readings, set } = props;
  return (
    <>
      <label className="field">
        Odometer, miles
        <input
          type="number"
          min={0}
          max={9_999_999}
          value={readings.odometer}
          onChange={(e) => set({ odometer: e.target.value })}
        />
      </label>
      <label className="field">
        Engine hours
        <input
          type="number"
          min={0}
          max={999_999}
          step={0.1}
          value={readings.engineHours}
          onChange={(e) => set({ engineHours: e.target.value })}
        />
      </label>
    </>
  );
}

/** Warns once that a service can't be counted on without its reading, and then lets it be. */
function useUnread(intervals: Parameters<typeof unread>[0] | undefined, done: Done) {
  const [warned, setWarned] = useState("");
  const missing = intervals ? unread(intervals, done) : "";
  const told = !!missing && warned === missing;
  return {
    told,
    problem: told ? `${missing} Add it, or record the work without it.` : undefined,
    /** Whether to stop and say so first. */
    stop: () => {
      if (!missing || told) return false;
      setWarned(missing);
      return true;
    },
  };
}

function DoneBoxes(props: { done: Done; annual: boolean; set: (change: Partial<Done>) => void }) {
  const { done, annual, set } = props;
  return (
    <div className="pair">
      <label className="field">
        Done on, empty for today
        <input
          type="date"
          max={addDays(dayOf(Date.now()), 1)}
          value={done.completedOn}
          onChange={(e) => set({ completedOn: e.target.value })}
        />
      </label>
      <Readings readings={done} set={set} />
      {annual && (
        <label className="field">
          Next inspection due, empty for a year on
          <input
            type="date"
            value={done.nextInspectionDueOn}
            onChange={(e) => set({ nextInspectionDueOn: e.target.value })}
          />
        </label>
      )}
    </div>
  );
}

const heldAlready = (unit: string) =>
  `${unit} was out of service already, so this job doesn't keep it there: it goes back once that reason is gone.`;

/** What a new job starts from: the service it does, or the defects it repairs. */
export interface Start {
  unit?: Unit;
  service?: { id: string; name: string; category: Category };
  defects?: string[];
  category?: Category;
  description?: string;
  notes?: string;
  done?: boolean;
}

const jobDraft = (job: Job | undefined, start: Start) => ({
  category: job?.category ?? start.service?.category ?? start.category ?? ("repair" as Category),
  description: job?.description ?? start.service?.name ?? start.description ?? "",
  scheduledFor: job?.scheduledFor ?? "",
  vendor: job?.vendor ?? "",
  workOrderRef: job?.workOrderRef ?? "",
  notes: job?.notes ?? start.notes ?? "",
  odometer: job?.odometer?.toString() ?? "",
  engineHours: job?.engineHours?.toString() ?? "",
  outOfService: job?.outOfService ?? false,
  annualInspection: job?.annualInspection ?? false,
  defectIds: job?.defectIds ?? start.defects ?? [],
});
type JobDraft = ReturnType<typeof jobDraft>;

/** Only what was changed in the form, in the server's words. */
export function jobPatch(form: JobDraft, was: JobDraft): Body<"maintenance.update"> {
  const body: Body<"maintenance.update"> = {};
  if (form.category !== was.category) body.category = form.category;
  if (form.description.trim() !== was.description) body.description = form.description.trim();
  if (form.scheduledFor !== was.scheduledFor) body.scheduledFor = form.scheduledFor || null;
  if (form.vendor.trim() !== was.vendor) body.vendor = text(form.vendor);
  if (form.workOrderRef.trim() !== was.workOrderRef) body.workOrderRef = text(form.workOrderRef);
  if (form.notes.trim() !== was.notes) body.notes = text(form.notes);
  if (form.odometer !== was.odometer) body.odometer = reading(form.odometer);
  if (form.engineHours !== was.engineHours) body.engineHours = reading(form.engineHours);
  if (form.outOfService !== was.outOfService) body.outOfService = form.outOfService;
  const annual = form.annualInspection && form.category === "inspection";
  if (annual !== was.annualInspection) body.annualInspection = annual;
  if ([...form.defectIds].sort().join() !== [...was.defectIds].sort().join()) body.defectIds = form.defectIds;
  return body;
}

/** A new job, work already done, or a change to a job. */
function JobForm({ job: given, start = {}, close }: { job?: Job; start?: Start; close: () => void }) {
  // As it was when opened: what others change meanwhile must not be written over.
  const [job] = useState(given);
  const { client } = useInstall().session;
  const go = useNavigate();
  const [picked, setPicked] = useState<Choice>();
  const [was] = useState(() => jobDraft(job, start));
  const [form, setForm] = useState(was);
  const set = (change: Partial<JobDraft>) => setForm((now) => ({ ...now, ...change }));
  const [isDone, setIsDone] = useState(!!start.done);
  const [done, setDone] = useState(NOT_DONE);
  const [files, setFiles] = useState<File[]>([]);
  const may = useCan();
  const [guard] = useState(() => openedOn("job"));
  const chosen = picked && holderOf(picked);
  const unit: Unit | undefined = job
    ? unitOf(job)
    : (start.unit ??
      (picked && chosen && chosen.kind !== "driver"
        ? { kind: chosen.kind, id: chosen.id, number: picked.label.replace(/^\S+ /, "") }
        : undefined));
  const over = job?.status === "completed" || job?.status === "cancelled";
  const annual = form.annualInspection && form.category === "inspection";
  const reads = useUnread(useIntervals(unit?.id, isDone ? start.service?.id : undefined), done);
  type Asked = { body: Body<"maintenance.create"> | Body<"maintenance.update">; names: string[] };
  const save = useMaintenanceSave(async ({ body }: Asked, idempotencyKey) => {
    if (job) {
      await guard(idempotencyKey, async () => {
        const theirs = jobPatch(jobDraft(await client.maintenance.get(job.id), {}), was);
        return Object.keys(theirs).some((name) => name in body);
      });
      return { job: await client.maintenance.update(job.id, body, { idempotencyKey }), wrong: "" };
    }
    const made = await client.maintenance.create(body as Body<"maintenance.create">, { idempotencyKey });
    const link = { kind: "maintenance" as const, id: made.id };
    const type = made.category === "inspection" ? ("inspection" as const) : ("other" as const);
    return { job: made, wrong: await fileScan(client, { type, links: [link] }, files, idempotencyKey) };
  });
  const send = () => {
    if (job) {
      const body = jobPatch(form, was);
      if (!Object.keys(body).length) return close();
      return save.mutate(
        { body, names: [] },
        {
          onSuccess: ({ job: saved }) => {
            if (body.outOfService && !saved.outOfService) say(heldAlready(unitName(unitOf(saved))), true);
            close();
          },
        },
      );
    }
    if (!unit || (isDone && reads.stop())) return;
    const { outOfService, defectIds, category, description, ...rest } = form;
    save.mutate(
      {
        names: fileNames(files),
        body: {
          ...unitBody(unit),
          category,
          description: description.trim(),
          vendor: text(rest.vendor),
          workOrderRef: text(rest.workOrderRef),
          notes: text(rest.notes),
          annualInspection: annual,
          ...(start.service ? { serviceId: start.service.id } : {}),
          ...(defectIds.length ? { defectIds } : {}),
          ...(isDone
            ? { complete: doneBody(done, annual) }
            : { outOfService, ...(rest.scheduledFor ? { scheduledFor: rest.scheduledFor } : {}) }),
        },
      },
      {
        onSuccess: ({ job: made, wrong }) => {
          const held = !isDone && outOfService && !made.outOfService;
          say(
            `${form.description.trim()} for ${unitName(unit)} is ${isDone ? "recorded as done" : "added"}.${held ? ` ${heldAlready(unitName(unit))}` : ""}${wrong}`,
            held || !!wrong,
          );
          close();
          if (wrong) go(`/maintenance/jobs/${made.id}`);
        },
      },
    );
  };
  return (
    <Sheet
      title={job ? `Change ${job.description}` : unit ? `Work on ${unitName(unit)}` : "Add work"}
      submit={job ? "Save" : !isDone ? "Add it" : reads.told ? "Record it without" : "Record it"}
      busy={save.isPending}
      problem={save.error?.message ?? reads.problem}
      close={close}
      onSubmit={send}
    >
      {!job && !start.unit && (
        <Pick
          label="Truck or trailer"
          of="units"
          find={findHolders(client, ["truck", "trailer"])}
          value={picked}
          onChange={(choice) => {
            setPicked(choice);
            set({ defectIds: [] });
          }}
        />
      )}
      {!job && (
        <fieldset>
          <legend>Has it been done?</legend>
          <label>
            <input type="radio" name="done" checked={!isDone} onChange={() => setIsDone(false)} /> Not yet
          </label>
          <label>
            <input type="radio" name="done" checked={isDone} onChange={() => setIsDone(true)} /> Yes
          </label>
        </fieldset>
      )}
      <label className="field">
        What is to be done
        <input
          required
          maxLength={500}
          value={form.description}
          onChange={(e) => set({ description: e.target.value })}
        />
      </label>
      <label className="field">
        Kind of work
        <select value={form.category} onChange={(e) => set({ category: e.target.value as Category })}>
          {Object.entries(CATEGORIES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {form.category === "inspection" && (
        <label>
          <input
            type="checkbox"
            checked={form.annualInspection}
            onChange={(e) => set({ annualInspection: e.target.checked })}
          />
          It is the annual inspection
        </label>
      )}
      {isDone ? (
        <DoneBoxes done={done} annual={annual} set={(change) => setDone((now) => ({ ...now, ...change }))} />
      ) : (
        !over && (
          <>
            <label className="field">
              Booked for, empty if it isn't yet
              <input
                type="date"
                value={form.scheduledFor}
                onChange={(e) => set({ scheduledFor: e.target.value })}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={form.outOfService}
                onChange={(e) => set({ outOfService: e.target.checked })}
              />
              Keep it out of service until this is done
            </label>
          </>
        )
      )}
      {job?.status === "completed" && (
        <div className="pair">
          <Readings readings={form} set={set} />
        </div>
      )}
      <div className="pair">
        <label className="field">
          Shop
          <input maxLength={200} value={form.vendor} onChange={(e) => set({ vendor: e.target.value })} />
        </label>
        <label className="field">
          Its work order number
          <input
            maxLength={100}
            value={form.workOrderRef}
            onChange={(e) => set({ workOrderRef: e.target.value })}
          />
        </label>
      </div>
      {unit && !over && (
        <DefectBoxes
          unit={unit}
          job={job?.id}
          chosen={form.defectIds}
          onChange={(defectIds) => set({ defectIds })}
        />
      )}
      <label className="field">
        Notes
        <textarea
          rows={2}
          maxLength={10_000}
          value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </label>
      {!job && may("documents.create") && (
        <ScanBox label="Its work order or report, if you have one" onChange={setFiles} />
      )}
    </Sheet>
  );
}

/** The defects of a unit that a job can put right: those still open, and those it has already. */
function DefectBoxes(props: {
  unit: Unit;
  job: string | undefined;
  chosen: string[];
  onChange: (ids: string[]) => void;
}) {
  const { unit, job, chosen, onChange } = props;
  const defects = (useDefects(unit).data ?? []).filter(
    (defect) => defect.status === "open" || (job !== undefined && defect.maintenanceId === job),
  );
  if (!defects.length) return null;
  return (
    <fieldset>
      <legend>Defects it puts right</legend>
      {defects.map((defect) => (
        <label key={defect.id}>
          <input
            type="checkbox"
            checked={chosen.includes(defect.id)}
            onChange={(e) =>
              onChange(e.target.checked ? [...chosen, defect.id] : chosen.filter((id) => id !== defect.id))
            }
          />
          {defect.description}
        </label>
      ))}
    </fieldset>
  );
}

function Complete({ job, close }: { job: Job; close: () => void }) {
  const { client } = useInstall().session;
  const may = useCan();
  const [done, setDone] = useState(NOT_DONE);
  const [files, setFiles] = useState<File[]>([]);
  const [guard] = useState(() => openedOn("job"));
  const reads = useUnread(useIntervals(unitOf(job).id, job.serviceId), done);
  const save = useMaintenanceSave(
    async ({ body }: { body: Body<"maintenance.complete">; names: string[] }, idempotencyKey) => {
      // The server leaves finished work as it is and says nothing of it.
      await guard(idempotencyKey, async () => !isOpenJob(await client.maintenance.get(job.id)));
      await client.maintenance.complete(job.id, body, { idempotencyKey });
      return fileScan(
        client,
        {
          type: job.category === "inspection" ? "inspection" : "other",
          links: [{ kind: "maintenance", id: job.id }],
        },
        files,
        idempotencyKey,
      );
    },
  );
  return (
    <Sheet
      title={`${job.description} is done`}
      submit={reads.told ? "Record it without" : "Record it"}
      busy={save.isPending}
      problem={save.error?.message ?? reads.problem}
      close={close}
      onSubmit={() =>
        !reads.stop() &&
        save.mutate(
          { body: doneBody(done, job.annualInspection), names: fileNames(files) },
          {
            onSuccess: (wrong) => {
              say(`${job.description} for ${unitName(unitOf(job))} is recorded as done.${wrong}`, !!wrong);
              close();
            },
          },
        )
      }
    >
      <p className="muted">
        {unitName(unitOf(job))}.
        {job.outOfService && " It goes back in service, unless somebody has kept it out for another reason."}
        {job.defectIds.length > 0 && " The defects this job repairs are closed with it."}
      </p>
      <DoneBoxes
        done={done}
        annual={job.annualInspection}
        set={(change) => setDone((now) => ({ ...now, ...change }))}
      />
      {may("documents.create") && (
        <ScanBox label="Its work order or report, if you have one" onChange={setFiles} />
      )}
    </Sheet>
  );
}
function CompleteById({ id, close }: { id: string; close: () => void }) {
  const query = useJob(id);
  return (
    <ReadingSheet query={query} what="Job" close={close}>
      {query.data && <Complete job={query.data} close={close} />}
    </ReadingSheet>
  );
}

/** A sheet that asks only why. */
function Why(props: {
  title: string;
  submit: string;
  label: string;
  dismiss?: string;
  children?: React.ReactNode;
  /** What it is about, and whether somebody else has seen to it since this was opened. */
  of: string;
  over: () => Promise<boolean>;
  oneLine?: boolean;
  save: (why: string, idempotencyKey: string) => Promise<unknown>;
  close: () => void;
}) {
  const [why, setWhy] = useState("");
  const [guard] = useState(() => openedOn(props.of));
  const save = useMaintenanceSave(async (asked: string, idempotencyKey) => {
    await guard(idempotencyKey, props.over);
    return props.save(asked, idempotencyKey);
  });
  return (
    <Sheet
      title={props.title}
      submit={props.submit}
      dismiss={props.dismiss ?? "Cancel"}
      busy={save.isPending}
      problem={save.error?.message}
      close={props.close}
      onSubmit={() => save.mutate(why.trim(), { onSuccess: props.close })}
    >
      {props.children}
      {props.oneLine ? (
        <label className="field">
          {props.label}
          <input required maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} />
        </label>
      ) : (
        <label className="field">
          {props.label}
          <textarea rows={3} required maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} />
        </label>
      )}
    </Sheet>
  );
}

function AddDocument({ job, close }: { job: Job; close: () => void }) {
  const { client } = useInstall().session;
  const [files, setFiles] = useState<File[]>([]);
  const [title, setTitle] = useState("");
  const save = useMaintenanceSave((_: string, idempotencyKey) =>
    client.documents.create(
      {
        metadata: {
          type: job.category === "inspection" ? "inspection" : "other",
          ...(title.trim() ? { title: title.trim() } : {}),
          links: [{ kind: "maintenance", id: job.id }],
        },
        pages: files,
      },
      { idempotencyKey },
    ),
  );
  return (
    <Sheet
      title={`Add a document to ${job.description}`}
      submit="Add"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => save.mutate([title, ...fileNames(files)].join("\n"), { onSuccess: close })}
    >
      <label className="field">
        What is it?
        <input
          maxLength={200}
          placeholder="Such as Work order"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <ScanBox label="PDF, or pictures of its pages in order" required onChange={setFiles} />
    </Sheet>
  );
}

/** Opens the form for new work, where this person may add any. */
export function AddWork(props: { start?: Start; label: string; quiet?: boolean; of?: string }) {
  const { start, label, quiet, of } = props;
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  if (!may("maintenance.create")) return null;
  return (
    <button
      type="button"
      className={`button${quiet ? " quiet" : ""}`}
      disabled={!online}
      onClick={() => show((close) => <JobForm {...(start ? { start } : {})} close={close} />)}
    >
      <Glyph>{label}</Glyph>
      {of && <span className="hidden"> for {of}</span>}
    </button>
  );
}

export function JobActions({ job }: { job: Job }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  const starting = useMaintenanceSave((startedAt: string, idempotencyKey) =>
    client.maintenance.update(job.id, { startedAt }, { idempotencyKey }),
  );
  const reopening = useMaintenanceSave((_: string, idempotencyKey) =>
    client.maintenance.reopen(job.id, { idempotencyKey }),
  );
  const open = job.status === "open" || job.status === "in_progress";
  const problem = starting.error ?? reopening.error;
  return (
    <div>
      <div className="actions">
        {open && may("maintenance.complete") && (
          <button
            type="button"
            className="button"
            disabled={!online}
            onClick={() => show((close) => <Complete job={job} close={close} />)}
          >
            <Glyph>Record it done</Glyph>
          </button>
        )}
        {job.status === "open" && may("maintenance.update") && (
          <button
            type="button"
            className="button quiet"
            disabled={!online || starting.isPending}
            onClick={() => starting.mutate(new Date().toISOString())}
          >
            <Glyph>Work has started</Glyph>
          </button>
        )}
        {may("maintenance.update") && (
          <button
            type="button"
            className="button quiet"
            disabled={!online}
            onClick={() => show((close) => <EditJob id={job.id} close={close} />)}
          >
            <Glyph>Edit</Glyph>
          </button>
        )}
        {may("documents.create") && may("maintenance.update") && (
          <button
            type="button"
            className="button quiet"
            disabled={!online}
            onClick={() => show((close) => <AddDocument job={job} close={close} />)}
          >
            <Glyph>Add a document</Glyph>
          </button>
        )}
        {open && may("maintenance.cancel") && (
          <button
            type="button"
            className="button quiet"
            disabled={!online}
            onClick={() =>
              show((close) => (
                <Why
                  title={`Cancel ${job.description}`}
                  submit="Cancel the job"
                  dismiss="Keep it"
                  label="Why?"
                  oneLine
                  of="job"
                  over={async () => !isOpenJob(await client.maintenance.get(job.id))}
                  save={(reason, idempotencyKey) =>
                    client.maintenance.cancel(job.id, { reason }, { idempotencyKey })
                  }
                  close={close}
                >
                  {job.defectIds.length > 0 && (
                    <p className="muted">The defects it was to repair are open again.</p>
                  )}
                </Why>
              ))
            }
          >
            <Glyph>Cancel it</Glyph>
          </button>
        )}
        {!open && may("maintenance.reopen") && (
          <button
            type="button"
            className="button quiet"
            disabled={!online || reopening.isPending}
            onClick={() => reopening.mutate(job.updatedAt)}
          >
            <Glyph>Open it again</Glyph>
          </button>
        )}
      </div>
      {problem && (
        <p className="problem" role="alert">
          {problem.message}
        </p>
      )}
    </div>
  );
}
function EditJob({ id, close }: { id: string; close: () => void }) {
  const query = useJob(id, true);
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <ReadingSheet query={fresh} what="Job" close={close}>
      {query.data && <JobForm job={query.data} close={close} />}
    </ReadingSheet>
  );
}

const LINE = 500;
/** A job for a defect. A job is named in one line, so a longer report goes whole into its notes. */
export function repair(defect: Pick<Defect, "id" | "category" | "description">, unit: Unit): Start {
  const line = defect.description.replace(/\s+/g, " ").trim();
  return {
    unit,
    defects: [defect.id],
    category: defect.category,
    description: line.length > LINE ? `${line.slice(0, LINE - 1).trimEnd()}…` : line,
    ...(line.length > LINE ? { notes: defect.description } : {}),
  };
}

function CloseDefect({ id, name }: { id: string; name: string }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  if (!may("maintenance.defects.close")) return null;
  return (
    <button
      type="button"
      className="button quiet"
      disabled={!online}
      onClick={() =>
        show((close) => (
          <Why
            title={`No repair for ${name}`}
            submit="Close the defect"
            label="Why does it need no repair?"
            of="defect"
            over={async () => (await client.maintenance.defects.get(id)).status !== "open"}
            save={(note, idempotencyKey) =>
              client.maintenance.defects.close(id, { note }, { idempotencyKey })
            }
            close={close}
          >
            <p className="muted">
              Federal rules ask you to keep who decided this and why, so both stay on record.
            </p>
          </Why>
        ))
      }
    >
      <Glyph>No repair needed</Glyph>
    </button>
  );
}

export function DefectActions({ defect }: { defect: Defect }) {
  if (defect.status !== "open") return null;
  return (
    <div className="actions">
      <AddWork start={repair(defect, unitOf(defect))} label="Plan a repair" />
      <CloseDefect id={defect.id} name={unitName(unitOf(defect))} />
    </div>
  );
}

/** Reports a defect for a driver who phoned it in. */
export function ReportDefect({ unit }: { unit?: Unit }) {
  const online = useOnline();
  const show = useSheets();
  if (!useHolds()("maintenance:write")) return null;
  return (
    <button
      type="button"
      className="button quiet"
      disabled={!online}
      onClick={() => show((close) => <Report {...(unit ? { unit } : {})} close={close} />)}
    >
      <Glyph>Report a defect</Glyph>
    </button>
  );
}
function Report({ unit: given, close }: { unit?: Unit; close: () => void }) {
  const { client } = useInstall().session;
  const [picked, setPicked] = useState<Choice>();
  const [form, setForm] = useState({ category: "repair" as Category, description: "", unsafe: false });
  const save = useMaintenanceSave((body: Body<"me.reportDefect">, idempotencyKey) =>
    client.me.reportDefect(body, { idempotencyKey }),
  );
  const chosen = picked && holderOf(picked);
  return (
    <Sheet
      title={given ? `A defect on ${unitName(given)}` : "Report a defect"}
      submit="Report it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const on = given
          ? unitBody(given)
          : chosen?.kind === "truck"
            ? { truckId: chosen.id }
            : { trailerId: chosen?.id ?? "" };
        save.mutate(
          { ...on, category: form.category, description: form.description.trim(), unsafe: form.unsafe },
          {
            onSuccess: (defect) => {
              const name = unitName(unitOf(defect));
              say(
                `The defect on ${name} is reported.${defect.outOfService ? ` ${name} is out of service.` : ""}`,
              );
              close();
            },
          },
        );
      }}
    >
      {!given && (
        <Pick
          label="Truck or trailer"
          of="units"
          find={findHolders(client, ["truck", "trailer"])}
          value={picked}
          onChange={setPicked}
        />
      )}
      <label className="field">
        What is wrong
        <textarea
          rows={3}
          required
          maxLength={2000}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
      </label>
      <label className="field">
        What it is about
        <select
          value={form.category}
          onChange={(e) => setForm({ ...form, category: e.target.value as Category })}
        >
          {Object.entries(CATEGORIES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={form.unsafe}
          onChange={(e) => setForm({ ...form, unsafe: e.target.checked })}
        />
        It is unsafe to drive. This takes it out of service now
      </label>
    </Sheet>
  );
}

/** What can be done from the list about something that needs somebody. */
export function ItemActions({ item }: { item: Item }) {
  const { facts, subject, operations } = item;
  const online = useOnline();
  const show = useSheets();
  if (item.kind === "defect_open") {
    const on = item.related.find(({ type }) => type === "truck" || type === "trailer");
    if (!on) return null;
    const unit: Unit = { kind: on.type === "trailer" ? "trailer" : "truck", id: on.id, number: on.label };
    const description = facts.description ?? "";
    const category = (facts.category ?? "repair") as Category;
    return (
      <div className="actions">
        {operations.includes("maintenance.create") && (
          <AddWork start={repair({ id: subject.id, category, description }, unit)} label="Plan a repair" />
        )}
        {operations.includes("maintenance.defects.close") && (
          <CloseDefect id={subject.id} name={unitName(unit)} />
        )}
      </div>
    );
  }
  const unit: Unit = {
    kind: subject.type === "trailer" ? "trailer" : "truck",
    id: subject.id,
    number: subject.label,
  };
  const job = facts.maintenanceId;
  if (job)
    return (
      <div className="actions">
        {operations.includes("maintenance.complete") && (
          <button
            type="button"
            className="button"
            disabled={!online}
            onClick={() => show((close) => <CompleteById id={job} close={close} />)}
          >
            <Glyph>Record it done</Glyph>
          </button>
        )}
        <Link className="button quiet" to={`/maintenance/jobs/${job}`}>
          <Glyph>See the job</Glyph>
        </Link>
      </div>
    );
  if (!operations.includes("maintenance.create") || !facts.serviceId) return null;
  const service = {
    id: facts.serviceId,
    name: facts.serviceName ?? "Service",
    category: (facts.category ?? "preventive_maintenance") as Category,
  };
  return (
    <div className="actions">
      <AddWork start={{ unit, service }} label="Book it" />
      <AddWork start={{ unit, service, done: true }} label="Record it done" quiet />
    </div>
  );
}

export const UnitLink = ({ unit }: { unit: Unit }) => <Link to={unitPath(unit)}>{unitName(unit)}</Link>;
