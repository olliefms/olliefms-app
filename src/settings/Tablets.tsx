import { OllieApiError } from "@olliefms/sdk";
import { useState } from "react";
import { useInstall, useTitle } from "../app.js";
import { useNames } from "../expenses/queries.js";
import { refused } from "../save.js";
import { when } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { useBoxes } from "../ui/boxes.js";
import { Once } from "../ui/Once.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens, useSheets } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { findHolders, holderOf } from "../ui/units.js";
import type { Device } from "./model.js";
import { READS, useDevices, useSettingsSave } from "./queries.js";

const STATUS = { active: "", disabled: "Off", revoked: "Retired" };
const secretOf = (device: Device, secret: string): [string, string][] => [
  ["Tablet ID", device.id],
  ["Secret", secret],
];
const SECRET = "Enter these on the tablet. The secret won't be shown again.";

export function Tablets() {
  const may = useCan();
  const query = useDevices();
  const names = useNames();
  const { params, set } = useAsked();
  const all = params.get("retired") === "true";
  useTitle("Truck tablets");
  const name = (device: Device) => names.get(device.truckId) ?? "Truck unavailable";
  const rows = (query.data ?? [])
    .filter(({ status }) => all || status !== "revoked")
    .sort((a, b) => name(a).localeCompare(name(b), "en", { numeric: true }));
  return (
    <>
      <header className="top">
        <h1>Truck tablets</h1>
        {may("devices.enrol") && may("trucks.list") && (
          <Opens main sheet={(close) => <AddTablet close={close} />}>
            Add tablet
          </Opens>
        )}
      </header>
      <search className="filters">
        <label className="field">
          Show
          <select value={all ? "true" : ""} onChange={(e) => set("retired", e.target.value)}>
            <option value="">In use</option>
            <option value="true">Include retired</option>
          </select>
        </label>
      </search>
      <Reading query={query} what="Tablets">
        <section className="card list" aria-label="Tablets">
          <ul>
            {rows.map((device) => (
              <li key={device.id} className="load acts">
                <span>
                  <strong>{device.name}</strong>
                  <span className="muted">{name(device)}</span>
                </span>
                <span className="muted">
                  {device.lastUnlockAt ? `Last unlocked ${when(device.lastUnlockAt)}` : "Not set up"}
                </span>
                <span className="late">{STATUS[device.status]}</span>
                {device.status !== "revoked" && may("devices.revoke") && <Acts device={device} />}
              </li>
            ))}
          </ul>
          {!rows.length && (
            <p className="muted" role="status">
              No tablets.
            </p>
          )}
        </section>
      </Reading>
    </>
  );
}

function Acts({ device }: { device: Device }) {
  const { client } = useInstall().session;
  return (
    <span className="actions">
      <Opens about={`for ${device.name}`} sheet={(close) => <NewSecret device={device} close={close} />}>
        New secret
      </Opens>
      <Opens
        about={device.name}
        sheet={(close) => (
          <Sure
            title={`Retire ${device.name}?`}
            submit="Retire"
            dismiss="Cancel"
            words={`It stops working immediately. This can't be undone.`}
            done={`${device.name} is retired.`}
            change={(idempotencyKey) => client.devices.revoke(device.id, { idempotencyKey })}
            reads={READS}
            close={close}
          />
        )}
      >
        Retire
      </Opens>
    </span>
  );
}

function AddTablet({ close }: { close: () => void }) {
  const { client } = useInstall().session;
  const show = useSheets();
  const [truck, setTruck] = useState<Choice>();
  const boxes = useBoxes({ name: "" });
  // The answer holds a secret, so the server keeps no copy to give again.
  const save = useSettingsSave((body: { truckId: string; name: string }) => client.devices.enrol(body));
  return (
    <Sheet
      title="Add tablet"
      submit="Add"
      busy={save.isPending}
      problem={
        save.error && refused(save.error)
          ? save.error instanceof OllieApiError && save.error.code === "insufficient_scope"
            ? "You don't have enough access to add a tablet. Ask an owner or fleet manager."
            : save.error.message
          : save.error
            ? `${save.error.message} Check the list first: if it was added, create a new secret for it.`
            : undefined
      }
      close={close}
      onSubmit={() =>
        truck &&
        save.mutate(
          { truckId: holderOf(truck).id, name: boxes.typed("name") },
          {
            onSuccess: ({ device, secret }) => {
              say(`${device.name} added.`);
              close();
              show((shut) => (
                <Once
                  title={`Set up ${device.name}`}
                  items={secretOf(device, secret)}
                  words={SECRET}
                  close={shut}
                />
              ));
            },
          },
        )
      }
    >
      <Pick
        label="Truck"
        of="trucks"
        find={findHolders(client, ["truck"])}
        value={truck}
        onChange={setTruck}
      />
      {boxes.line("name", "Name", { required: true, most: 80 })}
    </Sheet>
  );
}

function NewSecret({ device, close }: { device: Device; close: () => void }) {
  const { client } = useInstall().session;
  const show = useSheets();
  const save = useSettingsSave((_: null) => client.devices.rotateSecret(device.id));
  return (
    <Sheet
      title={`New secret for ${device.name}?`}
      submit="Create"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: ({ secret }) => {
            close();
            show((shut) => (
              <Once
                title={`Set up ${device.name}`}
                items={secretOf(device, secret)}
                words={SECRET}
                close={shut}
              />
            ));
          },
        })
      }
    >
      <p>The tablet stops working until the new secret is entered.</p>
    </Sheet>
  );
}
