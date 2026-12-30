import type { Body } from "@olliefms/sdk";
import { type FormEvent, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { openedOn } from "../save.js";
import { useCan } from "../trips/queries.js";
import { fileNames, fileScan, ScanBox } from "../ui/Documents.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { findHolders } from "../ui/units.js";
import { type PolicyPaper, PolicyPapers } from "./Actions.js";
import { findCarriers, isLive, useLeases } from "./carriers.js";
import {
  COVERAGES,
  type ComplianceRecord,
  HOLDERS,
  type HolderKind,
  KINDS,
  type RecordKind,
  type RecordType,
} from "./model.js";
import { useComplianceSave, useRecord, useTypes } from "./queries.js";

type Create = Body<"compliance.records.create">;
type Patch = Body<"compliance.records.update">;

interface CoverageDraft {
  type: keyof typeof COVERAGES;
  limit: string;
  aggregate: string;
  deductible: string;
}
const numeral = (value: number | null | undefined) =>
  value === null || value === undefined ? "" : String(value);
const amount = (typed: string) => (typed === "" ? null : Number(typed));

const draftOf = (record?: ComplianceRecord) => {
  const insured = record?.insurance;
  return {
    name: record?.name ?? "",
    number: record?.number ?? "",
    issuer: record?.issuer ?? "",
    jurisdictions: record?.jurisdictions.join(", ") ?? "",
    validFrom: record?.validFrom ?? "",
    expiresOn: record?.expiresOn ?? "",
    carryInCab: record?.carryInCab ?? false,
    enforcement: record?.enforcement ?? ("warn" as const),
    notes: record?.notes ?? "",
    namedInsured: insured?.namedInsured ?? "",
    agentName: insured?.agentName ?? "",
    agentEmail: insured?.agentEmail ?? "",
    agentPhone: insured?.agentPhone ?? "",
    premium: numeral(insured?.premium),
    fmcsaFiling:
      insured?.fmcsaFiling === undefined || insured.fmcsaFiling === null
        ? ""
        : insured.fmcsaFiling
          ? "yes"
          : "no",
    schedulesUnits: insured?.schedulesUnits ?? false,
    schedulesDrivers: insured?.schedulesDrivers ?? false,
    coverages: (insured?.coverages ?? []).map(
      ({ type, limit, aggregate, deductible }): CoverageDraft => ({
        type,
        limit: numeral(limit),
        aggregate: numeral(aggregate),
        deductible: numeral(deductible),
      }),
    ),
  };
};
export type RecordDraft = ReturnType<typeof draftOf>;

/** The kind and id a choice stands for. */
const holderOf = (choice: Choice): { kind: HolderKind; id: string } => {
  const [kind, id = ""] = choice.id.split(":");
  return { kind: kind as HolderKind, id };
};

const states = (typed: string) =>
  typed
    .toUpperCase()
    .split(/[\s,;]+/)
    .filter(Boolean);

/** What a form says, in the server's words. Insurance has fields of its own, refused on anything else. */
function fieldsOf(form: RecordDraft, kind: RecordKind) {
  const text = (typed: string) => typed.trim() || null;
  return {
    name: text(form.name),
    number: text(form.number),
    issuer: text(form.issuer),
    jurisdictions: states(form.jurisdictions),
    validFrom: form.validFrom || null,
    expiresOn: form.expiresOn || null,
    carryInCab: form.carryInCab,
    enforcement: form.enforcement,
    notes: text(form.notes),
    ...(kind === "insurance"
      ? {
          namedInsured: text(form.namedInsured),
          agentName: text(form.agentName),
          agentEmail: text(form.agentEmail),
          agentPhone: text(form.agentPhone),
          premium: amount(form.premium),
          fmcsaFiling: form.fmcsaFiling === "" ? null : form.fmcsaFiling === "yes",
          schedulesUnits: form.schedulesUnits,
          schedulesDrivers: form.schedulesDrivers,
          coverages: form.coverages.map(({ type, limit, aggregate, deductible }) => ({
            type,
            limit: amount(limit),
            aggregate: amount(aggregate),
            deductible: amount(deductible),
          })),
        }
      : {}),
  };
}

/** Only what was changed. */
export function recordPatch(form: RecordDraft, was: RecordDraft, kind: RecordKind): Patch {
  const before: Record<string, unknown> = fieldsOf(was, kind);
  return Object.fromEntries(
    Object.entries(fieldsOf(form, kind)).filter(
      ([name, value]) => JSON.stringify(value) !== JSON.stringify(before[name]),
    ),
  );
}

export function EditRecord() {
  const { id = "" } = useParams();
  const query = useRecord(id, true);
  return (
    <Reading query={query} what="Record">
      {query.data && query.isFetchedAfterMount && <Form key={id} record={query.data} types={[]} />}
    </Reading>
  );
}
export function NewRecord() {
  const types = useTypes();
  return (
    <Reading query={types} what="Kinds of record">
      {types.data && <Form types={types.data} />}
    </Reading>
  );
}

function Form({ record: given, types }: { record?: ComplianceRecord; types: RecordType[] }) {
  // As it was when opened: what others change meanwhile must not be written over.
  const [record] = useState(given);
  const { client } = useInstall().session;
  const go = useNavigate();
  const online = useOnline();
  const may = useCan();
  const [params] = useSearchParams();
  const [was] = useState(() => draftOf(record));
  const [form, setForm] = useState(was);
  const set = (change: Partial<RecordDraft>) => setForm((now) => ({ ...now, ...change }));
  const [kind, setKind] = useState<RecordKind>(record?.kind ?? "permit");
  const [type, setType] = useState(record?.type ?? "");
  // Asked for from the page of a driver, truck, trailer or carrier.
  const [asked] = useState(() => {
    const id = params.get("holder") ?? "";
    const label = params.get("name") ?? "";
    return /^(driver|truck|trailer|carrier):[0-9a-f-]{36}$/.test(id) && label ? { id, label } : undefined;
  });
  const [picked, setPicked] = useState<Choice | undefined>(asked);
  const [holds, setHolds] = useState<HolderKind | "">(asked ? holderOf(asked).kind : "");
  const [files, setFiles] = useState<File[]>([]);
  const [paper, setPaper] = useState<PolicyPaper>("certificate_of_insurance");
  const def = types.find((t) => t.kind === kind && t.type === type);
  // Another carrier's papers count only for trucks leased to it.
  const leased = !!useLeases().data?.some(isLive) || asked?.id.startsWith("carrier:");
  const holders = (def?.holders ?? []).filter((one) => one !== "carrier" || leased);
  const holder = holders.length === 1 ? holders[0] : holds;
  const title = record ? `Edit ${record.label}` : "Add record";
  useTitle(title);
  const [guard] = useState(() => openedOn("record"));
  const save = useComplianceSave(
    async ({ body }: { body: Create | Patch; names: string[] }, idempotencyKey) => {
      if (record) {
        await guard(idempotencyKey, async () => {
          const theirs = recordPatch(
            draftOf(await client.compliance.records.get(record.id)),
            was,
            record.kind,
          );
          return Object.keys(theirs).some((name) => name in body);
        });
        const saved = await client.compliance.records.update(record.id, body as Patch, { idempotencyKey });
        return { saved, wrong: "" };
      }
      const saved = await client.compliance.records.create(body as Create, { idempotencyKey });
      const links = [{ kind: "complianceRecord" as const, id: saved.id }];
      const scan = kind === "insurance" ? paper : "permit";
      return { saved, wrong: await fileScan(client, { type: scan, links }, files, idempotencyKey) };
    },
  );
  const back = record ? `/compliance/records/${record.id}` : "/compliance";
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (record) {
      const body = recordPatch(form, was, record.kind);
      if (!Object.keys(body).length) return go(back);
      return save.mutate({ body, names: [] }, { onSuccess: () => go(back) });
    }
    if (!def || !holder || (holder !== "company" && !picked)) return;
    const { id } = picked ? holderOf(picked) : { id: "" };
    save.mutate(
      {
        names: [paper, ...fileNames(files)],
        body: {
          kind,
          type: def.type as Create["type"],
          ...(holder === "company" ? {} : { [`${holder}Id`]: id }),
          // Nothing goes along that the form no longer shows.
          ...fieldsOf(
            {
              ...form,
              name: def.type === "other" ? form.name : "",
              schedulesUnits: form.schedulesUnits && holder === "company",
              schedulesDrivers: form.schedulesDrivers && holder === "company",
            },
            kind,
          ),
        },
      },
      {
        onSuccess: ({ saved, wrong }) => {
          if (wrong) say(`${saved.label} is on record.${wrong}`, true);
          go(`/compliance/records/${saved.id}`);
        },
      },
    );
  };
  const box = (
    name: "number" | "issuer" | "namedInsured" | "agentName" | "agentEmail" | "agentPhone" | "name",
    label: string,
    more: React.ComponentProps<"input"> = {},
  ) => (
    <label className="field">
      {label}
      <input maxLength={200} value={form[name]} onChange={(e) => set({ [name]: e.target.value })} {...more} />
    </label>
  );
  const check = (name: "carryInCab" | "schedulesUnits" | "schedulesDrivers", label: string) => (
    <label>
      <input type="checkbox" checked={form[name]} onChange={(e) => set({ [name]: e.target.checked })} />
      {label}
    </label>
  );
  const insurance = kind === "insurance";
  return (
    <>
      <h1>{title}</h1>
      <form className="form" onSubmit={send}>
        {!record && (
          <fieldset className="card">
            <legend>Type</legend>
            <div className="pair">
              <label className="field">
                Kind
                <select
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value as RecordKind);
                    setType("");
                  }}
                >
                  {Object.entries(KINDS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Type
                <select
                  required
                  value={type}
                  onChange={(e) => {
                    const chosen = types.find((t) => t.kind === kind && t.type === e.target.value);
                    setType(e.target.value);
                    if (!chosen) return;
                    // What is usual for its kind, to be changed below.
                    set({ carryInCab: chosen.carryInCab, enforcement: chosen.enforcement });
                    if (holds && !chosen.holders.includes(holds)) setHolds("");
                    if (picked && !chosen.holders.includes(holderOf(picked).kind)) setPicked(undefined);
                  }}
                >
                  <option value="">Choose one</option>
                  {types
                    .filter((t) => t.kind === kind)
                    .map((t) => (
                      <option key={t.type} value={t.type}>
                        {t.type === "other" ? "Other" : t.label}
                      </option>
                    ))}
                </select>
              </label>
            </div>
            {type === "other" && box("name", "Name", { required: true })}
            {holders.length > 1 && (
              <label className="field">
                Holder
                <select
                  required
                  value={holds}
                  onChange={(e) => {
                    setHolds(e.target.value as HolderKind);
                    setPicked(undefined);
                  }}
                >
                  <option value="">Choose one</option>
                  {holders.map((value) => (
                    <option key={value} value={value}>
                      {HOLDERS[value]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {holder && holder !== "company" && (
              <Pick
                key={holder}
                label={HOLDERS[holder]}
                of={holder}
                find={holder === "carrier" ? findCarriers(client) : findHolders(client, [holder])}
                value={picked}
                onChange={setPicked}
              />
            )}
          </fieldset>
        )}
        <fieldset className="card">
          <legend>Details</legend>
          {record && box("name", "Custom name", { required: record.type === "other" })}
          <div className="pair">
            {box("number", insurance ? "Policy number" : "Number", { maxLength: 100 })}
            {box("issuer", insurance ? "Insurer" : "Issued by")}
            <label className="field">
              Effective
              <input
                type="date"
                value={form.validFrom}
                onChange={(e) => set({ validFrom: e.target.value })}
              />
            </label>
            <label className="field">
              Expires (blank if never)
              <input
                type="date"
                min={form.validFrom || undefined}
                max="2099-12-31"
                value={form.expiresOn}
                onChange={(e) => set({ expiresOn: e.target.value })}
              />
            </label>
          </div>
          <label className="field">
            States or provinces, such as KY, NM
            <input
              maxLength={400}
              pattern="[A-Za-z]{2,3}([\s,;]+[A-Za-z]{2,3})*[\s,;]*"
              title="Comma-separated codes"
              value={form.jurisdictions}
              onChange={(e) => set({ jurisdictions: e.target.value })}
            />
          </label>
          {check("carryInCab", "Kept in cab")}
          <label className="field">
            When expired
            <select
              value={form.enforcement}
              onChange={(e) => set({ enforcement: e.target.value as RecordDraft["enforcement"] })}
            >
              <option value="warn">Warn at dispatch</option>
              <option value="block">Block dispatch</option>
            </select>
          </label>
          <label className="field">
            Notes
            <textarea
              rows={3}
              maxLength={10_000}
              value={form.notes}
              onChange={(e) => set({ notes: e.target.value })}
            />
          </label>
        </fieldset>
        {insurance && (
          <>
            <fieldset className="card">
              <legend>Policy</legend>
              <div className="pair">
                {box("namedInsured", "Named insured")}
                <label className="field">
                  Premium for the term, $
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={form.premium}
                    onChange={(e) => set({ premium: e.target.value })}
                  />
                </label>
                {box("agentName", "Agent")}
                {box("agentEmail", "Agent's email", { type: "email", maxLength: 254 })}
                {box("agentPhone", "Agent's phone", { type: "tel", maxLength: 40 })}
                <label className="field">
                  FMCSA filing (BMC-91X)
                  <select value={form.fmcsaFiling} onChange={(e) => set({ fmcsaFiling: e.target.value })}>
                    <option value="">Unknown</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </label>
              </div>
              {/* Only the company's own policies keep a list. */}
              {(record?.holder.kind ?? holder) === "company" && (
                <>
                  {check("schedulesUnits", "Scheduled equipment only")}
                  {check("schedulesDrivers", "Scheduled drivers only")}
                </>
              )}
            </fieldset>
            <Covers coverages={form.coverages} onChange={(coverages) => set({ coverages })} />
          </>
        )}
        {!record && may("documents.create") && (
          <fieldset className="card">
            <legend>Document</legend>
            <ScanBox label="Document" onChange={setFiles} />
            {insurance && files.length > 0 && <PolicyPapers type={paper} onChange={setPaper} />}
          </fieldset>
        )}
        {save.error && (
          <p className="problem" role="alert">
            {save.error.message}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={save.isPending || !online}>
            {save.isPending ? "Saving…" : record ? "Save changes" : "Add record"}
          </button>
          <button type="button" className="button quiet" onClick={() => go(back)}>
            Cancel
          </button>
        </div>
      </form>
    </>
  );
}

function Covers(props: { coverages: CoverageDraft[]; onChange: (coverages: CoverageDraft[]) => void }) {
  const { coverages, onChange } = props;
  const add = useRef<HTMLSelectElement>(null);
  const free = (Object.keys(COVERAGES) as CoverageDraft["type"][]).filter(
    (type) => !coverages.some((c) => c.type === type),
  );
  const change = (type: string, more: Partial<CoverageDraft>) =>
    onChange(coverages.map((c) => (c.type === type ? { ...c, ...more } : c)));
  const box = (cover: CoverageDraft, name: "limit" | "aggregate" | "deductible", label: string) => (
    <label className="field">
      {label}
      <input
        type="number"
        min={0}
        step={0.01}
        value={cover[name]}
        onChange={(e) => change(cover.type, { [name]: e.target.value })}
      />
    </label>
  );
  return (
    <fieldset className="card">
      <legend>Coverages</legend>
      {coverages.map((cover) => (
        <fieldset key={cover.type}>
          <legend>{COVERAGES[cover.type]}</legend>
          <div className="three">
            {box(cover, "limit", "Limit, $")}
            {box(cover, "aggregate", "Aggregate, $")}
            {box(cover, "deductible", "Deductible, $")}
          </div>
          <button
            type="button"
            className="button quiet"
            onClick={() => {
              onChange(coverages.filter((c) => c.type !== cover.type));
              // The button that had the keyboard goes with the coverage, and what follows comes later.
              setTimeout(() => add.current?.focus());
            }}
          >
            Remove<span className="hidden"> {COVERAGES[cover.type]}</span>
          </button>
        </fieldset>
      ))}
      {free.length > 0 && (
        <label className="field">
          Add coverage
          <select
            ref={add}
            value=""
            onChange={(e) => {
              const type = e.target.value as CoverageDraft["type"];
              if (type) onChange([...coverages, { type, limit: "", aggregate: "", deductible: "" }]);
            }}
          >
            <option value="">Choose one</option>
            {free.map((type) => (
              <option key={type} value={type}>
                {COVERAGES[type]}
              </option>
            ))}
          </select>
        </label>
      )}
    </fieldset>
  );
}
