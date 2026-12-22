import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import { useInstall, useMe, useOnline } from "../app.js";
import { useSave } from "../save.js";
import { when } from "../time.js";
import { useCan } from "../trips/queries.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { type Choice, kindsOf } from "./model.js";
import { deviceName, type PushState, pushKey, pushState, thisDevice, turnOff, turnOn } from "./push.js";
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
      <Reading query={fresh} what="What you hear about">
        {fresh.data && <ChoicesForm was={fresh.data} />}
      </Reading>
      {may("webhooks.list") && (
        <section className="card">
          <h2>In another program</h2>
          <p>
            <Link to="/notifications/webhooks">Webhooks</Link> send what you hear about to a chat channel or
            to software of your own.
          </p>
        </section>
      )}
    </>
  );
}

const WORDS: Record<PushState, string> = {
  on: "This device shows your notifications, also while the app is closed.",
  off: "This device can show your notifications while the app is closed.",
  blocked:
    "This browser was told not to show notifications from this app. Allow them in the browser's settings for this site, then come back.",
  install:
    "On an iPhone or iPad, add the app to your Home Screen first: press Share, then Add to Home Screen. Open it from there, and turn them on here.",
  unable: "This browser can't show notifications while the app is closed.",
};

function Devices() {
  const { client } = useInstall().session;
  const me = useMe();
  const online = useOnline();
  const queries = useQueryClient();
  const key = useQuery({ queryKey: ["notices", "push", "key"], queryFn: () => pushKey(client) });
  const state = useQuery({ queryKey: ["notices", "push", "state"], queryFn: () => pushState(me.id) });
  const here = useQuery({ queryKey: ["notices", "push", "here"], queryFn: thisDevice });
  const devices = useQuery({
    queryKey: ["notices", "push", "devices"],
    enabled: !!key.data,
    queryFn: async () => (await client.push.list()).items,
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const change = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setProblem("");
    try {
      await what();
    } catch {
      setProblem(
        "That didn't work. The browser's push service, or the server, may be out of reach. Try again.",
      );
    }
    setBusy(false);
    queries.invalidateQueries({ queryKey: ["notices", "push"] });
  };
  const publicKey = key.data;
  return (
    <section className="card">
      <h2>While the app is closed</h2>
      <Reading query={key.data === undefined ? key : state} what="This device">
        {publicKey === null ? (
          <p>
            Not turned on for your server. Whoever runs it can do that: the app's self-hosting guide says how.
          </p>
        ) : (
          state.data && (
            <>
              <p>{WORDS[state.data]}</p>
              {problem && (
                <p className="problem" role="alert">
                  {problem}
                </p>
              )}
              {publicKey && state.data === "off" && (
                <button
                  type="button"
                  className="button"
                  disabled={busy || !online}
                  onClick={() => change(() => turnOn(client, me.id, publicKey))}
                >
                  <Glyph>Show them on this device</Glyph>
                </button>
              )}
              {state.data === "on" && (
                <button
                  type="button"
                  className="button quiet"
                  disabled={busy || !online}
                  onClick={() => change(() => turnOff(client))}
                >
                  <Glyph>Stop on this device</Glyph>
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
                    {device.endpoint === here.data && ", this one"}
                  </p>
                  <p className="muted">
                    Since {when(device.createdAt)}.{" "}
                    {device.lastSuccessAt
                      ? `Last reached ${when(device.lastSuccessAt)}.`
                      : "Nothing sent yet."}
                  </p>
                </div>
                <button
                  type="button"
                  className="button quiet"
                  disabled={busy || !online}
                  onClick={() =>
                    change(() =>
                      device.endpoint === here.data ? turnOff(client) : client.push.unsubscribe(device.id),
                    )
                  }
                >
                  <Glyph>Stop</Glyph>
                  <span className="hidden"> on {deviceName(device.userAgent)}</span>
                </button>
              </li>
            ))}
          </ul>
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
        save.mutate(changed, { onSuccess: () => say("Your choices are saved.") });
      }}
    >
      <h2>What you hear about</h2>
      <p className="muted">
        With a tick under In the app, it counts as unread until you look at it. Without one it still stands
        under All.
      </p>
      <table className="hears">
        <thead>
          <tr>
            <th scope="col">
              <span className="hidden">What happens</span>
            </th>
            <th scope="col">In the app</th>
            <th scope="col">On your devices</th>
            {!!hooks?.length && <th scope="col">By webhook</th>}
          </tr>
        </thead>
        {kindsOf(now).map(([group, kinds]) => (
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
