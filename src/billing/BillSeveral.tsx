import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useInstall, useOnline, useTitle } from "../app.js";
import { type Load, loadRoute, money } from "../loads/model.js";
import { dayFull, dayOf } from "../time.js";
import { Glyph } from "../ui/Glyph.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { Reading } from "../ui/Reading.js";
import { useSheets } from "../ui/Sheets.js";
import { BillLoads, unbilled } from "./Actions.js";
import { cents } from "./model.js";

/** What the server lets on an invoice at once. */
const MOST = 100;
/** More loads than this aren't looked through. */
const READ = 1000;

const billable = (load: Load) => unbilled(load).reduce((sum, line) => sum + cents(line.amount), 0) / 100;

/** Whether a load has earned what it bills: delivered, nothing to deliver, or cancelled for a fee. */
export const isEarned = (load: Load) =>
  load.status === "cancelled"
    ? load.cancellation?.reason === "tonu" &&
      unbilled(load).some((line) => line.type === "tonu") &&
      !unbilled(load).some((line) => line.type === "linehaul" || line.type === "fuel_surcharge")
    : load.kind === "administrative" || !!load.deliveredAt;

function useToBill(customerId: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["loads", "to-bill", customerId],
    enabled: !!customerId,
    queryFn: async ({ signal }) => {
      const loads: Load[] = [];
      let read = 0;
      for await (const load of client.loads.listAll(
        { customerId, status: ["open", "cancelled"], order: "newest", limit: 200 },
        { signal },
      )) {
        if (++read > READ) break;
        if (isEarned(load) && billable(load) > 0) loads.push(load);
      }
      return { loads: loads.reverse(), more: read > READ };
    },
  });
}

/** Several loads of one customer on one invoice, as some customers ask for by the week. */
export function BillSeveral() {
  const { client } = useInstall().session;
  const [params] = useSearchParams();
  const online = useOnline();
  const show = useSheets();
  const today = dayOf(Date.now());
  const id = params.get("customer");
  const [customer, setCustomer] = useState<Choice | undefined>(
    id ? { id, label: params.get("name") ?? "" } : undefined,
  );
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const query = useToBill(customer?.id ?? "");
  const loads = query.data?.loads ?? [];
  // All of them to start with, unless there are more than fit on one.
  const all = loads.length <= MOST;
  const chosen = loads.filter((load) => (all ? !left.has(load.id) : ticked.has(load.id)));
  const set = (load: Load, on: boolean) => {
    const [was, put] = all ? [left, setLeft] : [ticked, setTicked];
    const next = new Set(was);
    if (on === all) next.delete(load.id);
    else next.add(load.id);
    put(next);
  };
  useTitle("Bill several loads");
  return (
    <>
      <p>
        <Link to="/billing">Billing</Link>
      </p>
      <h1>Bill several loads together</h1>
      <div className="form">
        <section className="card">
          <Pick
            label="Customer"
            of="customers"
            value={customer}
            onChange={(choice) => {
              setCustomer(choice);
              setLeft(new Set());
              setTicked(new Set());
            }}
            find={async (q, signal) =>
              (await client.customers.list({ limit: 20, ...(q ? { q } : {}) }, { signal })).items.map(
                (c) => ({
                  id: c.id,
                  label: c.name,
                }),
              )
            }
          />
        </section>
        {customer && (
          <Reading query={query} what="Loads">
            <fieldset className="card">
              <legend>What to bill</legend>
              {query.data?.more && (
                <p className="old">
                  Only the newest {READ.toLocaleString("en-US")} loads were looked through.
                </p>
              )}
              {!loads.length && (
                <p className="muted">
                  {customer.label} has no loads ready to bill. A load is ready once it is delivered and has a
                  rate.
                </p>
              )}
              {loads.map((load) => (
                <label key={load.id}>
                  <input
                    type="checkbox"
                    checked={chosen.includes(load)}
                    onChange={(e) => set(load, e.target.checked)}
                  />
                  <span>
                    <strong>{load.loadNumber}</strong>, {money(billable(load))}
                    <span className="muted">
                      {load.kind !== "administrative" && `. ${loadRoute(load)}`}
                      {load.status === "cancelled"
                        ? ". Cancelled, with a fee"
                        : load.deliveredAt &&
                          `. Delivered ${dayFull(dayOf(Date.parse(load.deliveredAt)), today)}`}
                    </span>
                  </span>
                </label>
              ))}
              <p className="muted" role="status">
                {chosen.length > MOST
                  ? `One invoice takes at most ${MOST} loads.`
                  : chosen.length > 0 &&
                    `${chosen.length} load${chosen.length === 1 ? "" : "s"}, ${money(chosen.reduce((sum, load) => sum + cents(billable(load)), 0) / 100)}.`}
              </p>
            </fieldset>
          </Reading>
        )}
        <div className="actions">
          <button
            type="button"
            className="button"
            disabled={!online || !chosen.length || chosen.length > MOST}
            onClick={() => show((close) => <BillLoads ids={chosen.map((load) => load.id)} close={close} />)}
          >
            <Glyph>Make one invoice</Glyph>
          </button>
        </div>
      </div>
    </>
  );
}
