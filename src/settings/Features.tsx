import type { Body } from "@olliefms/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { useInstall, useTitle } from "../app.js";
import { FEATURE_WORDS, featureSays, pastPage } from "../features/model.js";
import { along, type Feature, leftIn, listOf, thenSays, whyNot } from "../features/switching.js";
import { useSave } from "../save.js";
import { dayFull, dayOf } from "../time.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";

const KEY = ["settings", "features"];

export function Features() {
  const { client } = useInstall().session;
  const query = useQuery({
    queryKey: KEY,
    refetchOnMount: "always",
    queryFn: async () => (await client.settings.features.get()).features,
  });
  useTitle("Features");
  const features = query.data ?? [];
  const today = dayOf(Date.now());
  return (
    <>
      <h1>Features</h1>
      <p className="muted">Turn off what your company doesn't use. Nothing is deleted.</p>
      <Reading query={query} what="Features">
        <section className="card list" aria-label="Features">
          <ul>
            {features.map((feature) => {
              const { name, on, offSince, summary } = feature;
              const label = featureSays(name);
              return (
                <li key={name} className="load acts">
                  <span>
                    <strong>{label}</strong>
                    {/* Only one that is newer than the app needs the server's explanation. */}
                    {!FEATURE_WORDS[name] && <span className="muted">{summary}</span>}
                  </span>
                  <span>
                    <span className={on ? undefined : "muted"}>
                      {on
                        ? "On"
                        : `Off${offSince ? ` since ${dayFull(dayOf(Date.parse(offSince)), today)}` : ""}`}
                    </span>
                    <span className="muted">{leftIn([feature]).join(", ")}</span>
                    {!on && pastPage(name) && (
                      <Link to={pastPage(name) ?? ""} state={{ past: true }}>
                        Past records
                        <span className="hidden"> of {label}</span>
                      </Link>
                    )}
                  </span>
                  <span className="actions">
                    <Opens
                      about={label}
                      sheet={(close) => <Switch features={features} feature={feature} close={close} />}
                    >
                      {on ? "Turn off" : "Turn on"}
                    </Opens>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      </Reading>
    </>
  );
}

function Switch(props: { features: Feature[]; feature: Feature; close: () => void }) {
  const { client } = useInstall().session;
  const queries = useQueryClient();
  // As it was when opened: read again meanwhile, it could ask for something else than it says.
  const [{ feature, others }] = useState(() => ({
    feature: props.feature,
    others: along(props.features, props.feature),
  }));
  const { close } = props;
  const all = [feature, ...others];
  const names = others.map(({ name }) => featureSays(name));
  const label = featureSays(feature.name);
  const left = leftIn(all);
  const again = () => queries.invalidateQueries({ queryKey: KEY });
  const save = useSave(
    (body: Body<"settings.features.update">) => client.settings.features.update(body),
    ({ features }) => {
      queries.setQueryData(KEY, features);
      // The menu goes by who is signed in, and every list can now hold more or less.
      queries.invalidateQueries({ predicate: ({ queryKey }) => queryKey !== KEY });
    },
  );
  const off = feature.on;
  return (
    <Sheet
      title={`Turn ${off ? "off" : "on"} ${label}?`}
      submit={off ? "Turn off" : "Turn on"}
      dismiss="Cancel"
      busy={save.isPending}
      {...(save.error ? { problem: whyNot(save.error, all) } : {})}
      close={close}
      onSubmit={() =>
        save.mutate(Object.fromEntries(all.map(({ name }) => [name, !off])), {
          onSuccess: () => {
            say(`${listOf([label, ...names])}: turned ${off ? "off" : "on"}.`);
            close();
          },
          onError: again,
        })
      }
    >
      {names.length > 0 && (
        <p>
          Also turns {off ? "off" : "on"} {listOf(names)}, which{" "}
          {off ? (names.length > 1 ? "need it" : "needs it") : "it needs"}.
        </p>
      )}
      {off ? (
        <>
          {left.length > 0 && <p className="old">Unfinished: {left.join(", ")}. Reminders stop.</p>}
          {thenSays(all).map((words) => (
            <p key={words}>{words}</p>
          ))}
          <p className="muted">Hidden for everyone. Past records stay readable.</p>
        </>
      ) : (
        <p>Its past records and reminders return.</p>
      )}
    </Sheet>
  );
}
