import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import { useInstall, useMe, useOnline } from "../app.js";
import { isOn } from "../features/model.js";
import { plain } from "../problem.js";
import { useSave } from "../save.js";
import { when } from "../time.js";
import { useCan } from "../trips/queries.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { type Choice, kindsOf } from "./model.js";
import { deviceName, dropPush, type PushState, pushHint, pushKey, pushProblem, turnOn } from "./push.js";
import { useKeptPush } from "./queries.js";
import { useHooks } from "./Webhooks.js";

export function Choices() {
  const { client } = useInstall().session;
  const may = useCan();
  const query = useQuery({
    queryKey: ["notices", "choices"],
    refetchOnMount: "always",
    queryFn: async () => (await client.notifications.settings()).items,
  });
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <>
      {may("push.subscribe") && may("push.list") && <Devices />}
      <Reading query={fresh} what="Notification preferences">
        {fresh.data && <ChoicesForm was={fresh.data} />}
      </Reading>
      {may("webhooks.list") && (
        <section className="card">
          <h2>Webhooks</h2>
          <p>
            <Link to="/notifications/webhooks">Webhooks</Link> send notifications to a chat channel or other
            software.
          </p>
        </section>
      )}
    </>
  );
}

const WORDS: Record<PushState, string> = {
  on: "On for this device.",
  open: "On while the app is open in a tab. This browser can't reach its push service.",
  off: "Show notifications when the app is closed.",
  blocked: "Blocked by the browser. Allow notifications for this site in its settings.",
  install: "On iPhone or iPad, first use Share > Add to Home Screen and open the app from there.",
  unable: "Not supported by this browser.",
};

function Devices() {
  const { client } = useInstall().session;
  const me = useMe();
  const online = useOnline();
  const queries = useQueryClient();
  const key = useQuery({ queryKey: ["notices", "push", "key"], queryFn: () => pushKey(client) });
  const state = useKeptPush(me);
  const now = state.data?.state;
  // Read again once the device was put right.
  const at = state.dataUpdatedAt;
  const here = state.data?.here;
  const devices = useQuery({
    queryKey: ["notices", "push", "devices", at],
    enabled: !!key.data && !state.isPending,
    placeholderData: keepPreviousData,
    queryFn: async () => (await client.push.list()).items,
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const change = async (what: () => Promise<unknown>, said: (e: unknown) => string = plain) => {
    setBusy(true);
    setProblem("");
    try {
      await what();
    } catch (e) {
      setProblem(said(e));
    }
    setBusy(false);
    queries.invalidateQueries({ queryKey: ["push"] });
  };
  const publicKey = key.data;
  return (
    <section className="card">
      <h2>Push notifications</h2>
      <Reading query={key.data === undefined ? key : state} what="This device">
        {publicKey === null && now !== "open" ? (
          <p>Not enabled on your server. See the self-hosting guide.</p>
        ) : (
          now && (
            <>
              <p>{WORDS[now]}</p>
              {now === "open" && pushHint() && <p className="muted">{pushHint()}</p>}
              {problem && (
                <p className="problem" role="alert">
                  {problem}
                </p>
              )}
              {publicKey && now === "off" && (
                <button
                  type="button"
                  className="button"
                  disabled={busy || !online}
                  onClick={() => change(() => turnOn(client, me.id, publicKey), pushProblem)}
                >
                  <Glyph>Turn on for this device</Glyph>
                </button>
              )}
              {(now === "on" || now === "open") && (
                <button
                  type="button"
                  className="button quiet"
                  disabled={busy || !online}
                  onClick={() => change(() => dropPush(client))}
                >
                  <Glyph>Turn off on this device</Glyph>
                </button>
              )}
            </>
          )
        )}
      </Reading>
      {!!devices.data?.length && (
        <>
          <h3>Your devices</h3>
          <ul className="plain">
            {devices.data.map((device) => (
              <li key={device.id} className="notice-row">
                <div>
                  <p>
                    {deviceName(device.userAgent)}
                    {device.endpoint === here && ", this one"}
                  </p>
                  <p className="muted">
                    Since {when(device.createdAt)}.{" "}
                    {device.lastSuccessAt ? `Last reached ${when(device.lastSuccessAt)}.` : "Nothing sent."}
                  </p>
                </div>
                <button
                  type="button"
                  className="button quiet"
                  disabled={busy || !online}
                  onClick={() =>
                    change(() =>
                      device.endpoint === here ? dropPush(client) : client.push.unsubscribe(device.id),
                    )
                  }
                >
                  <Glyph>Stop</Glyph>
                  <span className="hidden"> on {deviceName(device.userAgent)}</span>
                </button>
              </li>
            ))}
          </ul>
          {devices.data.some(({ endpoint }) => endpoint !== here) && (
            <p className="muted">Another device you stop starts again when you open the app there.</p>
          )}
        </>
      )}
    </section>
  );
}

type Channel = "inApp" | "push" | "webhook";
const CHANNELS: Record<Channel, string> = {
  inApp: "in the app",
  push: "on your devices",
  webhook: "by webhook",
};

function ChoicesForm({ was: first }: { was: Choice[] }) {
  const may = useCan();
  const me = useMe();
  const hooks = useHooks().data;
  // What arrives meanwhile reads these again. Only what is changed here may count as changed.
  const [was, setWas] = useState(first);
  const { client } = useInstall().session;
  const online = useOnline();
  const queries = useQueryClient();
  const [now, setNow] = useState(first);
  const changed = now.flatMap(({ type, inApp, push, webhook }) => {
    const before = was.find((choice) => choice.type === type);
    const change = {
      ...(inApp !== before?.inApp ? { inApp } : {}),
      ...(push !== before?.push ? { push } : {}),
      ...(webhook !== before?.webhook ? { webhook } : {}),
    };
    return Object.keys(change).length ? [{ type, ...change }] : [];
  });
  const save = useSave(
    (items: typeof changed) => client.notifications.updateSettings({ items }),
    ({ items }) => {
      setWas(items);
      setNow(items);
      queries.setQueryData(["notices", "choices"], items);
    },
  );
  const box = (type: string, channel: Channel, label: string) => (
    <input
      type="checkbox"
      aria-label={`${label}, ${CHANNELS[channel]}`}
      checked={now.find((choice) => choice.type === type)?.[channel] ?? false}
      onChange={(e) =>
        setNow(
          now.map((choice) => (choice.type === type ? { ...choice, [channel]: e.target.checked } : choice)),
        )
      }
    />
  );
  return (
    <form
      className="card"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        save.mutate(changed, { onSuccess: () => say("Preferences saved.") });
      }}
    >
      <h2>Notification preferences</h2>
      <p className="muted">In app: counts as unread. When off, still listed under All.</p>
      <table className="hears">
        <thead>
          <tr>
            <th scope="col">
              <span className="hidden">Event</span>
            </th>
            <th scope="col">In app</th>
            <th scope="col">Push</th>
            {!!hooks?.length && <th scope="col">Webhook</th>}
          </tr>
        </thead>
        {kindsOf(now, (feature) => isOn(me, feature)).map(([group, kinds]) => (
          <tbody key={group}>
            <tr>
              <th scope="rowgroup" colSpan={hooks?.length ? 4 : 3}>
                {group}
              </th>
            </tr>
            {kinds.map(({ type, label, choice }) => (
              <tr key={type}>
                <th scope="row">{label}</th>
                <td>{box(type, "inApp", label)}</td>
                <td>{box(type, "push", label)}</td>
                {!!hooks?.length && <td>{choice.webhookOffered && box(type, "webhook", label)}</td>}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      {save.error && (
        <p className="problem" role="alert">
          {save.error.message}
        </p>
      )}
      <div className="actions">
        <button
          type="submit"
          className="button"
          disabled={!online || save.isPending || !changed.length || !may("notifications.updateSettings")}
        >
          {save.isPending ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
