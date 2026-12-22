import type { Body } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { money } from "../loads/model.js";
import { openedOn } from "../save.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { COUNTRIES } from "../ui/countries.js";
import { Reading } from "../ui/Reading.js";
import { expected, type Factor, feeFromAdvance, SENDS } from "./model.js";
import { useFactor, useFactoringSave } from "./queries.js";

type Patch = Body<"factors.update">;

export const factorDraft = (f?: Factor): Record<string, string> => ({
  name: f?.name ?? "",
  payee: f?.remitTo.name ?? "",
  line1: f?.remitTo.line1 ?? "",
  line2: f?.remitTo.line2 ?? "",
  city: f?.remitTo.city ?? "",
  state: f?.remitTo.state ?? "",
  postalCode: f?.remitTo.postalCode ?? "",
  country: f?.remitTo.country ?? "US",
  email: f?.email ?? "",
  phone: f?.phone ?? "",
  portalUrl: f?.portalUrl ?? "",
  module: f?.module ?? "",
  sends: f?.sends ?? "factor_sends",
  advanceRate: f?.advanceRate.toString() ?? "",
  feePercent: f?.feePercent.toString() ?? "",
  reservePercent: f?.reservePercent.toString() ?? "",
  recourseDays: f?.recourseDays?.toString() ?? "",
  isDefault: f?.isDefault ? "yes" : "",
  notes: f?.notes ?? "",
});
const ADDRESS = ["payee", "line1", "line2", "city", "state", "postalCode", "country"];
const TEXTS = ["email", "phone", "portalUrl", "module", "notes"];
const PERCENTS = ["advanceRate", "feePercent", "reservePercent"];

/** Only what changed, as the server takes it. An address goes whole. */
export function factorPatch(now: Record<string, string>, was: Record<string, string>): Patch {
  const typed = (name: string) => (now[name] ?? "").trim();
  const changed = (name: string) => typed(name) !== (was[name] ?? "").trim();
  const each = (names: string[], value: (name: string) => unknown) =>
    Object.fromEntries(names.filter(changed).map((name) => [name, value(name)]));
  return {
    ...each(["name", "sends"], typed),
    ...(ADDRESS.some(changed)
      ? {
          remitTo: {
            name: typed("payee") || null,
            line1: typed("line1"),
            line2: typed("line2") || null,
            city: typed("city"),
            state: typed("state"),
            postalCode: typed("postalCode") || null,
            country: typed("country"),
          },
        }
      : {}),
    ...each(TEXTS, (name) => typed(name) || null),
    ...each(PERCENTS, (name) => Number(typed(name))),
    ...each(["recourseDays"], (name) => (typed(name) ? Number(typed(name)) : null)),
    ...each(["isDefault"], (name) => typed(name) === "yes"),
  };
}

export function EditFactor() {
  const { id = "" } = useParams();
  const query = useFactor(id, true);
  return (
    <Reading query={query} what="Factor">
      {query.data && query.isFetchedAfterMount && <FactorForm key={id} factor={query.data} />}
    </Reading>
  );
}

export function FactorForm({ factor }: { factor?: Factor }) {
  const { client } = useInstall().session;
  const may = useCan();
  const go = useNavigate();
  const online = useOnline();
  const { was, now, set, typed, line, dollars, choice } = useBoxes(factorDraft(factor));
  const [guard] = useState(() => openedOn("factor"));
  const modules = useQuery({
    queryKey: ["modules", "list"],
    enabled: may("modules.list"),
    queryFn: async () => (await client.modules.list()).items,
  }).data;
  const title = factor ? `Edit ${factor.name}` : "New factor";
  useTitle(title);
  const save = useFactoringSave(async (body: Patch, idempotencyKey) => {
    if (!factor) return client.factors.create(body as Body<"factors.create">, { idempotencyKey });
    await guard(idempotencyKey, async () =>
      Object.keys(factorPatch(factorDraft(await client.factors.get(factor.id)), was)).some(
        (name) => name in body,
      ),
    );
    return client.factors.update(factor.id, body, { idempotencyKey });
  });
  const back = factor ? `/billing/factoring/factors/${factor.id}` : "/billing/factoring";
  const send = (e: FormEvent) => {
    e.preventDefault();
    const body = factorPatch(now, factor ? was : {});
    if (factor && !Object.keys(body).length) return go(back);
    save.mutate(body, { onSuccess: (saved) => go(`/billing/factoring/factors/${saved.id}`) });
  };
  const box = (name: string, label: string, more: React.ComponentProps<"input">) => (
    <label className="field">
      {label}
      <input value={now[name]} onChange={(e) => set(name, e.target.value)} maxLength={200} {...more} />
    </label>
  );
  const connected = Object.fromEntries(
    (modules ?? []).filter((module) => module.enabled).map((module) => [module.name, module.title]),
  );
  const terms = {
    advanceRate: Number(typed("advanceRate")),
    feePercent: Number(typed("feePercent")),
    reservePercent: Number(typed("reservePercent")),
  };
  const before = feeFromAdvance(terms);
  return (
    <>
      <h1>{title}</h1>
      <form className="form" onSubmit={send}>
        <fieldset className="card">
          <legend>Factor</legend>
          {line("name", "Name", { required: true })}
          <label>
            <input
              type="checkbox"
              checked={typed("isDefault") === "yes"}
              onChange={(e) => set("isDefault", e.target.checked ? "yes" : "")}
            />
            The usual one, for customers that name no other
          </label>
        </fieldset>
        <fieldset className="card">
          <legend>Its terms</legend>
          <div className="pair">
            {dollars("advanceRate", "Advances, %", { required: true, zero: true, most: 100 })}
            {dollars("feePercent", "Its fee, %", { required: true, zero: true, most: 100 })}
            {dollars("reservePercent", "Holds in reserve, %", { required: true, zero: true, most: 100 })}
            {box("recourseDays", "Can charge back after, days, empty for never", {
              type: "number",
              min: 1,
              max: 365,
            })}
          </div>
          <p className="muted" role="status">
            {PERCENTS.every(typed) &&
              `For an invoice of $1,000.00 it pays you ${money(expected(terms, [1000]))} at first${before ? ", because its fee comes out of the advance" : ""}.`}
          </p>
        </fieldset>
        <fieldset className="card">
          <legend>Where customers pay it</legend>
          <p className="muted">Printed on every invoice it buys.</p>
          {line("payee", "Pay to, if not its name")}
          {line("line1", "Address", { required: true })}
          {line("line2", "Second line")}
          <div className="pair">
            {line("city", "City", { required: true, most: 100 })}
            {line("state", "State or province, such as TX", { required: true, most: 50 })}
            {line("postalCode", "Postal code", { most: 20 })}
            {choice("country", "Country", {
              ...Object.fromEntries(COUNTRIES),
              ...(COUNTRIES.some(([code]) => code === typed("country"))
                ? {}
                : { [typed("country")]: typed("country") }),
            })}
          </div>
        </fieldset>
        <fieldset className="card">
          <legend>How you work with it</legend>
          <div className="pair">
            {box("email", "Email schedules to", { type: "email", maxLength: 254 })}
            {box("phone", "Phone", { type: "tel", maxLength: 40 })}
          </div>
          {box("portalUrl", "Its site, if you upload there", {
            type: "url",
            pattern: "https://.*",
            title: "An address that starts with https://",
            maxLength: 500,
            placeholder: "https://",
          })}
          {choice("sends", "Who sends its invoices to customers", SENDS)}
          {(Object.keys(connected).length > 0 || typed("module")) &&
            choice("module", "Connected by", {
              "": "Nothing, sent by hand",
              ...(typed("module") ? { [typed("module")]: typed("module") } : {}),
              ...connected,
            })}
          <label className="field">
            Notes
            <textarea
              rows={3}
              maxLength={2000}
              value={now.notes}
              onChange={(e) => set("notes", e.target.value)}
            />
          </label>
        </fieldset>
        {save.error && (
          <p className="problem" role="alert">
            {save.error.message}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={save.isPending || !online}>
            {save.isPending ? "Saving…" : factor ? "Save changes" : "Add the factor"}
          </button>
          <button type="button" className="button quiet" onClick={() => go(back)}>
            Cancel
          </button>
        </div>
      </form>
    </>
  );
}
