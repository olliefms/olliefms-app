import { OllieApiError } from "@olliefms/sdk";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useOnline, useTitle } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { plain } from "../problem.js";
import { openedOn } from "../save.js";
import { dayOf, when } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { DAY, DayBox } from "../ui/DayBox.js";
import { NamedDocuments } from "../ui/Documents.js";
import { download } from "../ui/download.js";
import { Glyph } from "../ui/Glyph.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { Reading } from "../ui/Reading.js";
import { Clocks } from "../ui/Recorded.js";
import { rowId, useRows } from "../ui/rows.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { findHolders, holderOf } from "../ui/units.js";
import { DefectActions, UnitLink } from "./Actions.js";
import {
  answered,
  type Checklist,
  cameLate,
  checklistPatch,
  covers,
  found,
  type ItemRow,
  KINDS,
  MOST_ITEMS,
  overtaken,
  type Report,
  type ReportUnit,
  rowsOf,
  uncertified,
  waitsOn,
} from "./inspections.js";
import { CATEGORIES, type Category, miles, type UnitKind } from "./model.js";
import { useDefect, useEvery, useMaintenanceSave } from "./queries.js";

const Back = () => (
  <p>
    <Link to="/maintenance/inspections">Inspections</Link>
  </p>
);

const NAMED = ["maintenance", "inspections", "named"];
/** The name of the truck, trailer or driver the list is asked for, which the address gives only the id of. */
function useNamed(of: string) {
  const { client } = useInstall().session;
  const [kind, id = ""] = of.split(":");
  return useQuery({
    queryKey: [...NAMED, of],
    enabled: !!id,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () =>
      kind === "driver"
        ? (await client.drivers.get(id)).name
        : kind === "truck"
          ? `Truck ${(await client.trucks.get(id)).unitNumber}`
          : `Trailer ${(await client.trailers.get(id)).unitNumber}`,
  });
}

export function Inspections() {
  const { client } = useInstall().session;
  const may = useCan();
  const { params, set } = useAsked();
  const asked = params.get("kind") ?? "";
  const kind = asked in KINDS ? (asked as Report["kind"]) : undefined;
  const show = params.get("defects");
  const withDefects = show === "true";
  const waiting = show === "waiting";
  const day = (name: string) => {
    const typed = params.get(name) ?? "";
    return DAY.test(typed) ? typed : "";
  };
  const [from, to] = [day("from"), day("to")];
  const of = /^(truck|trailer|driver):[\w-]+$/.test(params.get("of") ?? "") ? (params.get("of") ?? "") : "";
  const named = useNamed(of);
  const queries = useQueryClient();
  const { zone } = useFleetClock();
  const holder = of ? holderOf({ id: of, label: "" }) : undefined;
  const query = useInfiniteQuery({
    queryKey: ["maintenance", "inspections", "list", kind, show, from, to, of],
    initialPageParam: "",
    refetchInterval: useEvery(),
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam, signal }) =>
      client.maintenance.inspections.list(
        {
          limit: 50,
          ...(kind ? { kind } : {}),
          ...(withDefects ? { withDefects: "true" as const } : {}),
          ...(waiting ? { awaitsReview: "true" as const } : {}),
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
          ...(holder ? { [`${holder.kind}Id`]: holder.id } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
  const reports = query.data?.pages.flatMap((page) => page.items) ?? [];
  const kinds = (["truck", "trailer", "driver"] as const).filter((kind) => may(`${kind}s.list`));
  const missing = named.error instanceof OllieApiError && named.error.status === 404;
  // Somebody can have come by a link to a truck they may not look up.
  const label = named.data ?? (missing ? "Not found" : named.error ? `Selected ${holder?.kind}` : "");
  const value: Choice | undefined = of ? { id: of, label } : undefined;
  return (
    <>
      <search className="filters">
        {(kinds.length > 0 || of) && (
          <Pick
            label="Truck, trailer or driver"
            of="inspected"
            optional
            find={findHolders(client, kinds)}
            value={value}
            onChange={(choice) => {
              if (choice) queries.setQueryData([...NAMED, choice.id], choice.label);
              if (choice || of) set("of", choice?.id ?? "");
            }}
          />
        )}
        <label className="field">
          Type
          <select value={kind ?? ""} onChange={(e) => set("kind", e.target.value)}>
            <option value="">Any</option>
            {Object.entries(KINDS).map(([value, words]) => (
              <option key={value} value={value}>
                {words}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Show
          <select
            value={withDefects || waiting ? (show ?? "") : ""}
            onChange={(e) => set("defects", e.target.value)}
          >
            <option value="">All</option>
            <option value="true">With defects</option>
            <option value="waiting">Awaiting review</option>
          </select>
        </label>
        <DayBox label="From" value={from} max={to} onChange={(day) => set("from", day)} />
        <DayBox label="To" value={to} min={from} onChange={(day) => set("to", day)} />
      </search>
      <Reading query={query} what="Inspections">
        <section className="card list loads">
          <ul>
            {reports.map((report) => {
              const { title, tone } = found(report.units);
              return (
                <li key={report.id} className="load">
                  <span>
                    <Link to={`/maintenance/inspections/${report.id}`}>
                      <strong>{covers(report)}</strong>
                    </Link>
                    <span className="muted">
                      {KINDS[report.kind]}, {report.signature.driverName}
                    </span>
                  </span>
                  <span className={`say tone-${tone}`}>{title}</span>
                  <span className="muted">{when(report.inspectedAt, zone)}</span>
                  <span className="amount">{waitsOn(report.units)}</span>
                </li>
              );
            })}
          </ul>
          {!reports.length && (
            <p className="muted" role="status">
              No inspection reports found.
            </p>
          )}
        </section>
        {query.hasNextPage && (
          <button
            type="button"
            className="button quiet"
            disabled={query.isFetchingNextPage}
            onClick={() => query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? "Loading…" : "Show more"}
          </button>
        )}
      </Reading>
    </>
  );
}

const useReport = (id: string) => {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["maintenance", "inspections", "one", id],
    refetchInterval: useEvery(),
    queryFn: () => client.maintenance.inspections.get(id),
  });
};

export function InspectionPage() {
  const { id = "" } = useParams();
  const query = useReport(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <Back />
      <Reading query={query} what="Inspection report">
        {query.data && <Detail key={id} report={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ report }: { report: Report }) {
  const { client } = useInstall().session;
  const online = useOnline();
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const { signature } = report;
  const name = `${KINDS[report.kind]} inspection`;
  const { title, tone } = found(report.units);
  const left = uncertified(report.units);
  const { zone } = useFleetClock();
  useTitle(`${name}, ${covers(report)}`);
  const pdf = async () => {
    setProblem("");
    setBusy(true);
    try {
      await download(
        client.maintenance.inspections.pdf(report.id),
        `${name} ${covers(report)} ${dayOf(report.inspectedAt, zone)}.pdf`,
      );
    } catch (e) {
      setProblem(plain(e, "Download failed."));
    }
    setBusy(false);
  };
  const at = when(signature.at, zone);
  return (
    <Clocks zones={[zone]}>
      <header className="top">
        <div>
          <h1>
            {name}, {covers(report)}
          </h1>
          <p className={`say tone-${tone}`}>
            {title}
            {left > 0 && `. ${left} to certify`}
          </p>
        </div>
        <div className="actions">
          <button type="button" className="button quiet" disabled={!online || busy} onClick={pdf}>
            <Glyph>Download</Glyph>
          </button>
        </div>
      </header>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <div className="trip">
        <div>
          {report.units.map((unit) => (
            <UnitCard key={unit.unitId} unit={unit} only={report.units.length === 1} zone={zone} />
          ))}
        </div>
        <section className="card">
          <h2>Signed</h2>
          <dl className="facts">
            <dt>Driver</dt>
            <dd>{signature.driverName}</dd>
            {signature.name !== signature.driverName && (
              <>
                <dt>Signature</dt>
                <dd>{signature.name}</dd>
              </>
            )}
            <dt>Signed</dt>
            <dd>
              {at}
              {signature.viaTablet && ", on the truck's tablet"}
            </dd>
            {cameLate(report) && (
              <>
                <dt>Received</dt>
                <dd>{when(report.receivedAt, zone)}</dd>
              </>
            )}
            {report.startedAt && (
              <>
                <dt>Started</dt>
                <dd>{when(report.startedAt, zone)}</dd>
              </>
            )}
            {!report.units.some((unit) => unit.unitId === report.truckId) && (
              <>
                <dt>Driving</dt>
                <dd>
                  <UnitLink unit={{ kind: "truck", id: report.truckId, number: report.truckUnitNumber }} />
                </dd>
              </>
            )}
            {report.odometer !== null && (
              <>
                <dt>Odometer</dt>
                <dd>{miles(report.odometer)}</dd>
              </>
            )}
          </dl>
          {report.notes && <p className="notes">{report.notes}</p>}
          <p className="muted">{signature.statement}</p>
        </section>
      </div>
    </Clocks>
  );
}

function UnitCard({ unit, only, zone }: { unit: ReportUnit; only: boolean; zone: string }) {
  const { title, tone } = found([unit]);
  const documents = [...new Set(unit.defects.flatMap((defect) => defect.documentIds))];
  return (
    <>
      <section className="card list">
        <h2>
          <UnitLink unit={{ kind: unit.kind, id: unit.unitId, number: unit.unitNumber }} />
        </h2>
        {!only && <p className={`say tone-${tone}`}>{title}</p>}
        {unit.defects.length > 0 && (
          <ul>
            {unit.defects.map((defect) => (
              <DefectRow key={defect.defectId} defect={defect} zone={zone} />
            ))}
          </ul>
        )}
        {answered(unit).map(([name, items]) => (
          <p key={name}>
            <strong>{name}:</strong> {items.join(", ")}
          </p>
        ))}
        {unit.reviews.map((review) => (
          <p key={`${review.driverId} ${review.at}`}>
            <strong>Reviewed:</strong> {review.name}, {when(review.at, zone)}
            {review.viaTablet && ", on the truck's tablet"}
            {!review.certified && ", before every defect was certified"}
          </p>
        ))}
        {unit.awaitsReview && !uncertified([unit]) && (
          <p className="muted">Defects certified. Waiting for a driver to review the report.</p>
        )}
      </section>
      {documents.length > 0 && <NamedDocuments ids={documents} />}
    </>
  );
}

function DefectRow({ defect, zone }: { defect: ReportUnit["defects"][number]; zone: string }) {
  const { certification: done } = defect;
  // The report says how the defect stands, and the buttons need the defect itself.
  const record = useDefect(defect.defectId).data;
  return (
    <li>
      <Link to={`/maintenance/defects/${defect.defectId}`}>
        <strong>{defect.description}</strong>
      </Link>
      <p className="muted">
        {[
          defect.itemLabel ?? CATEGORIES[defect.category],
          defect.unsafe && "unsafe to drive",
          defect.seenAgain && "reported before",
        ]
          .filter(Boolean)
          .join(", ")}
        .
      </p>
      {defect.note && defect.note !== defect.description && <p className="notes">{defect.note}</p>}
      {done ? (
        <p className="muted">
          Certified {done.resolution === "repaired" ? "repaired" : "as needing no repair"}
          {done.byName && ` by ${done.byName}`}, {when(done.at, zone)}.{done.vendor && ` ${done.vendor}.`}
          {done.note && ` ${done.note}`}
        </p>
      ) : (
        <>
          <p className="late">
            Not certified{defect.status === "scheduled" && ", repair planned"}.{" "}
            {record?.maintenanceId && <Link to={`/maintenance/jobs/${record.maintenanceId}`}>View job</Link>}
          </p>
          {record && <DefectActions defect={record} />}
        </>
      )}
    </li>
  );
}

const LATEST = 3;
/**
 * The reports that list a defect, by kind and day. Drivers can name an old one twice a day, so only the first
 * and the latest are read until somebody asks for the rest.
 */
export function ReportLinks({ ids }: { ids: string[] }) {
  const { client } = useInstall().session;
  const { zone } = useFleetClock();
  const [all, setAll] = useState(false);
  const shown = all || ids.length <= LATEST + 2 ? ids : [...ids.slice(0, 1), ...ids.slice(-LATEST)];
  const reports = useQueries({
    queries: shown.map((id) => ({
      queryKey: ["maintenance", "inspections", "one", id],
      queryFn: () => client.maintenance.inspections.get(id),
    })),
  });
  return (
    <>
      <ul className="plain">
        {shown.map((id, i) => {
          const report = reports[i]?.data;
          return (
            <li key={id}>
              <Link to={`/maintenance/inspections/${id}`}>
                {report ? `${KINDS[report.kind]}, ${when(report.inspectedAt, zone)}` : "Inspection report"}
              </Link>
            </li>
          );
        })}
      </ul>
      {shown.length < ids.length && (
        <button type="button" className="button quiet" onClick={() => setAll(true)}>
          Show all {ids.length}
        </button>
      )}
    </>
  );
}

const ON: Record<UnitKind, string> = { truck: "Trucks", trailer: "Trailers" };

/** What drivers go through at an inspection, and which reports they are asked for. */
export function ChecklistPage() {
  const { client } = useInstall().session;
  const may = useCan();
  const query = useQuery({
    queryKey: ["maintenance", "inspections", "checklist"],
    queryFn: () => client.maintenance.inspections.getChecklist(),
  });
  useTitle("Inspection checklist");
  const list = query.data;
  return (
    <>
      <Back />
      <header className="top">
        <h1>Inspection checklist</h1>
        {list && may("maintenance.inspections.updateChecklist") && (
          <div className="actions">
            <Opens sheet={(close) => <ChecklistForm list={list} close={close} />}>Edit</Opens>
          </div>
        )}
      </header>
      <Reading query={query} what="Inspection checklist">
        {list && (
          <>
            <section className="card">
              <h2>Ask drivers every day</h2>
              <dl className="facts">
                <dt>Pre-trip report</dt>
                <dd>{list.askPreTrip ? "Yes" : "No"}</dd>
                <dt>Post-trip report</dt>
                <dd>{list.askPostTrip ? "Yes" : "No"}</dd>
              </dl>
            </section>
            <div className="trip">
              {(["truck", "trailer"] as const).map((kind) => (
                <section key={kind} className="card">
                  <h2>{ON[kind]}</h2>
                  <p>
                    <strong>Standard:</strong> {list.standard[kind].map(({ label }) => label).join(", ")}
                  </p>
                  <p>
                    <strong>Your items:</strong> {list[kind].map(({ label }) => label).join(", ") || "None"}
                  </p>
                </section>
              ))}
            </div>
          </>
        )}
      </Reading>
    </>
  );
}

function ChecklistForm({ list: given, close }: { list: Checklist; close: () => void }) {
  const { client } = useInstall().session;
  // What it was when the sheet opened, so that only what was changed here is sent.
  const [list] = useState(given);
  const [ask, setAsk] = useState({ askPreTrip: list.askPreTrip, askPostTrip: list.askPostTrip });
  const truck = useRows<ItemRow>(() => rowsOf(list.truck), "add-truck-item");
  const trailer = useRows<ItemRow>(() => rowsOf(list.trailer), "add-trailer-item");
  const [guard] = useState(() => openedOn("checklist"));
  const save = useMaintenanceSave(
    async (body: Parameters<typeof client.maintenance.inspections.updateChecklist>[0], idempotencyKey) => {
      // A list takes the place of the one before, with whatever somebody else added to it.
      await guard(idempotencyKey, async () =>
        overtaken(body, list, await client.maintenance.inspections.getChecklist()),
      );
      return client.maintenance.inspections.updateChecklist(body, { idempotencyKey });
    },
  );
  return (
    <Sheet
      title="Inspection checklist"
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const body = checklistPatch(list, { ...ask, truck: truck.rows, trailer: trailer.rows });
        if (!Object.keys(body).length) return close();
        save.mutate(body, {
          onSuccess: () => {
            say("Inspection checklist saved.");
            close();
          },
        });
      }}
    >
      <fieldset>
        <legend>Ask drivers every day</legend>
        {(
          [
            ["askPreTrip", "Pre-trip report"],
            ["askPostTrip", "Post-trip report"],
          ] as const
        ).map(([name, label]) => (
          <label key={name}>
            <input
              type="checkbox"
              checked={ask[name]}
              onChange={(e) => setAsk((was) => ({ ...was, [name]: e.target.checked }))}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <Items kind="truck" list={truck} />
      <Items kind="trailer" list={trailer} />
    </Sheet>
  );
}

function Items({ kind, list }: { kind: UnitKind; list: ReturnType<typeof useRows<ItemRow>> }) {
  return (
    <fieldset>
      <legend>Your {kind} items</legend>
      {list.rows.map((row, i) => (
        <div key={row.key} className="own-item">
          <label className="field">
            Item
            <input
              id={rowId(row.key)}
              required
              maxLength={120}
              value={row.label}
              onChange={(e) => list.set(row.key, { label: e.target.value })}
            />
          </label>
          <label className="field">
            Defect type
            <select
              value={row.category}
              onChange={(e) => list.set(row.key, { category: e.target.value as Category })}
            >
              {Object.entries(CATEGORIES).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button quiet"
            aria-label={`Remove ${row.label || `item ${i + 1}`}`}
            onClick={() => list.remove(row.key)}
          >
            Remove
          </button>
        </div>
      ))}
      {list.rows.length < MOST_ITEMS && (
        <button
          type="button"
          className="button quiet"
          id={`add-${kind}-item`}
          onClick={() => list.addHere({ key: crypto.randomUUID(), label: "", category: "other" })}
        >
          Add {kind} item
        </button>
      )}
    </fieldset>
  );
}
export const unitReports = (kind: UnitKind, id: string) => `/maintenance/inspections?of=${kind}:${id}`;
