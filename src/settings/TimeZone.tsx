import { useInstall } from "../app.js";
import { useTimeZone } from "../expenses/queries.js";
import { useTerminals } from "../fleet/queries.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { ZONES, zoneName } from "../ui/zones.js";
import { useSettingsSave } from "./queries.js";

const FROM = { company: "", terminal: " (main terminal's)", default: " (default)" };

/** The clock the company's days go by. */
export function CompanyTimeZone() {
  const query = useTimeZone();
  const terminals = useTerminals();
  const may = useCan();
  // A server from before it goes by the main terminal's.
  if (query.data === null)
    return (
      <p className="lead">
        {terminals.data?.length === 0
          ? "Fleet days use UTC until you add a terminal."
          : "The main terminal's time zone sets the fleet's day."}
      </p>
    );
  const { data } = query;
  return (
    <Reading query={query} what="Time zone">
      {data && (
        <section className="card">
          <div className="split">
            <p>
              <span className="muted">Company time zone</span>{" "}
              <strong>
                {zoneName(data.effectiveTimeZone)}
                {FROM[data.source]}
              </strong>
            </p>
            {may("settings.timeZone.put") && (
              <span className="actions">
                <Opens
                  about=" company time zone"
                  sheet={(close) => <ZoneForm own={data.timeZone} close={close} />}
                >
                  Edit
                </Opens>
              </span>
            )}
          </div>
        </section>
      )}
    </Reading>
  );
}

function ZoneForm({ own, close }: { own: string | null; close: () => void }) {
  const { client } = useInstall().session;
  const terminals = useTerminals().data;
  const home = terminals?.find(({ isDefault }) => isDefault);
  const boxes = useBoxes({ timeZone: own ?? "" });
  const zones = Object.fromEntries(ZONES) as Record<string, string>;
  if (own && !zones[own]) zones[own] = zoneName(own);
  const save = useSettingsSave((timeZone: string | null, idempotencyKey) =>
    client.settings.timeZone.put({ timeZone }, { idempotencyKey }),
  );
  return (
    <Sheet
      title="Company time zone"
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        if (!boxes.changed("timeZone")) return close();
        save.mutate(boxes.typed("timeZone") || null, {
          onSuccess: () => {
            say("Company time zone saved.");
            close();
          },
        });
      }}
    >
      {boxes.choice("timeZone", "Time zone", {
        "": home
          ? `Main terminal's: ${zoneName(home.timezone)}`
          : terminals
            ? "Default: UTC"
            : "Main terminal's",
        ...zones,
      })}
      <p className="muted">Change it between quarters: work near midnight moves to another day.</p>
    </Sheet>
  );
}
