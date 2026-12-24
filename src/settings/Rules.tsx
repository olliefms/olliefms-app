import type { Body } from "@olliefms/sdk";
import { useState } from "react";
import { useInstall, useMe, useTitle } from "../app.js";
import { isOn } from "../features/model.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { isRange, type Rule, rulesOf, type Setting, valueSays } from "./model.js";
import { useRules, useSettingsSave } from "./queries.js";

type Row = { setting: Setting; rule: Rule | undefined };
type Group = { title: string; about?: string; rows: Row[] };

export function Rules() {
  const query = useRules();
  const me = useMe();
  useTitle("Fleet rules");
  return (
    <>
      <h1>Fleet rules</h1>
      <Reading query={query} what="Fleet rules">
        {rulesOf(query.data ?? [], (feature) => isOn(me, feature)).map((group) => (
          <section key={group.title} className="card">
            <h2>{group.title}</h2>
            {group.about && <p className="muted">{group.about}</p>}
            <dl className="facts rules">
              {group.rows.map(({ setting, rule }) => (
                <div key={setting.name}>
                  <dt>{rule?.label ?? setting.summary}</dt>
                  <dd>
                    {valueSays(rule, setting.effective)}
                    {setting.own !== null && (
                      <span className="muted">Custom. Default: {valueSays(rule, setting.server)}</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="actions">
              <Opens
                about={group.title.toLowerCase()}
                sheet={(close) => <RulesForm group={group} close={close} />}
              >
                Edit
              </Opens>
            </div>
          </section>
        ))}
      </Reading>
    </>
  );
}

function RulesForm({ group, close }: { group: Group; close: () => void }) {
  const { client } = useInstall().session;
  const [{ title, about, rows }] = useState(group);
  const [now, setNow] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map(({ setting }) => [setting.name, setting.own ?? ""])),
  );
  const save = useSettingsSave((body: Body<"settings.fleet.update">) => client.settings.fleet.update(body));
  return (
    <Sheet
      title={title}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        // Only what was changed here is sent, so what somebody else chose meanwhile stays.
        const changed = rows.flatMap(({ setting: { name, own } }) => {
          const value = now[name]?.trim() || null;
          return value === own ? [] : [[name, value]];
        });
        if (!changed.length) return close();
        save.mutate(Object.fromEntries(changed), {
          onSuccess: () => {
            say(`${title}: saved.`);
            close();
          },
        });
      }}
    >
      <p className="muted">{about} Blank uses the default.</p>
      {rows.map(({ setting, rule }) => (
        <Box
          key={setting.name}
          setting={setting}
          rule={rule}
          value={now[setting.name] ?? ""}
          set={(value) => setNow((all) => ({ ...all, [setting.name]: value }))}
        />
      ))}
    </Sheet>
  );
}

function Box({ setting, rule, value, set }: Row & { value: string; set: (value: string) => void }) {
  const label = rule?.label ?? setting.summary;
  const servers = valueSays(rule, setting.server);
  if (rule && rule.takes !== "days" && !isRange(rule.takes))
    return (
      <label className="field">
        {label}
        <select value={value} onChange={(e) => set(e.target.value)}>
          <option value="">Default: {servers}</option>
          {Object.entries(rule.takes).map(([word, says]) => (
            <option key={word} value={word}>
              {says}
            </option>
          ))}
        </select>
      </label>
    );
  const range = rule && rule.takes !== "days" && isRange(rule.takes) ? rule.takes : undefined;
  return (
    <label className="field">
      <span>
        {label}
        {rule?.unit && (
          <span className="muted">, {rule.takes === "days" ? "days with commas between" : rule.unit}</span>
        )}
      </span>
      <input
        {...(range
          ? { type: "number", inputMode: "numeric", min: range.from, max: range.to, step: 1 }
          : { maxLength: 200 })}
        placeholder={`Default: ${rule?.takes === "days" ? setting.server : Number(setting.server).toString() === setting.server ? setting.server : servers}`}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
