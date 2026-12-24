import { useId, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useInstall } from "../app.js";
import { useSaveAbout } from "../save.js";
import { number, useBoxes } from "../ui/boxes.js";
import { Sheet } from "../ui/Sheet.js";
import { joinsOf, type Options, type Run, type State, v2Names } from "./model.js";
import { KEY, useReport } from "./queries.js";

const PAY = {
  "": "Decide after the report",
  none: "None still owed",
  from: "Still owed from a day on",
  all: "All still owed",
};

/** What a trial run goes by. It starts from what the last one did. */
export function TrialForm({ state, last, close }: { state: State; last?: Run; close: () => void }) {
  const { client } = useInstall().session;
  const go = useNavigate();
  const was = last?.options;
  const day = was?.payFrom && !["all", "none"].includes(was.payFrom) ? was.payFrom : "";
  const boxes = useBoxes({
    pay: day ? "from" : (was?.payFrom ?? ""),
    day,
    terms: was?.termsDays ? String(was.termsDays) : "",
  });
  const [joins, setJoins] = useState(() => (was?.customerMap ?? []).map((join, key) => ({ ...join, key })));
  const [replace, setReplace] = useState(true);
  const [discard, setDiscard] = useState(false);
  // The names v2 has, from the last run that got as far as a report.
  const told = state.runs.find(({ status }) => status === "succeeded");
  const report = useReport(told?.id).data;
  const names = useMemo(() => (told && report ? v2Names(told, report) : []), [told, report]);
  const known = useId();
  const here = useId();
  const save = useSaveAbout([KEY], (body: Options, idempotencyKey) =>
    client.v2Import.try(body, { idempotencyKey }),
  );
  const put = (key: number, change: { from?: string; to?: string }) =>
    setJoins(joins.map((join) => (join.key === key ? { ...join, ...change } : join)));
  const pay = boxes.typed("pay");
  return (
    <Sheet
      title="Start a trial run"
      submit="Start"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            payFrom: pay === "from" ? boxes.typed("day") : pay || null,
            termsDays: number(boxes.typed("terms")),
            customerMap: joinsOf(joins),
            replace: state.imported && replace,
            discardChanges: state.imported && replace && discard,
          },
          {
            onSuccess: ({ id }) => {
              close();
              go(`/settings/import/${id}`);
            },
          },
        )
      }
    >
      <div className="pair">
        {boxes.choice("pay", "Driver pay v2 never marked as paid", PAY)}
        {pay === "from" && boxes.day("day", "First day still owed", { required: true })}
      </div>
      <label className="field">
        Payment terms for imported invoices (days)
        <input
          type="number"
          min={0}
          max={365}
          step={1}
          placeholder="0"
          value={boxes.now.terms ?? ""}
          onChange={(e) => boxes.set("terms", e.target.value)}
        />
      </label>
      <fieldset>
        <legend>Customers to join or rename</legend>
        <datalist id={known}>
          {names.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <datalist id={here}>
          {report?.customers.map(({ name }) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        {joins.map(({ key, from, to }, i) => (
          <div key={key} className="join">
            <label className="field">
              Name in v2
              <input
                required={!!to.trim()}
                maxLength={500}
                list={known}
                value={from}
                onChange={(e) => put(key, { from: e.target.value })}
              />
            </label>
            <label className="field">
              Name to use
              <input
                required={!!from.trim()}
                maxLength={200}
                list={here}
                value={to}
                onChange={(e) => put(key, { to: e.target.value })}
              />
            </label>
            <button
              type="button"
              className="button quiet"
              onClick={() => setJoins(joins.filter((join) => join.key !== key))}
            >
              Remove<span className="hidden"> customer {i + 1}</span>
            </button>
          </div>
        ))}
        <button
          type="button"
          className="button quiet"
          onClick={() =>
            setJoins([...joins, { from: "", to: "", key: Math.max(-1, ...joins.map(({ key }) => key)) + 1 }])
          }
        >
          Add customer
        </button>
      </fieldset>
      {state.imported && (
        <>
          <label className="tick">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            Replace the earlier import
          </label>
          {replace && (
            <label className="tick">
              <input type="checkbox" checked={discard} onChange={(e) => setDiscard(e.target.checked)} />
              Discard changes made since
            </label>
          )}
        </>
      )}
    </Sheet>
  );
}
