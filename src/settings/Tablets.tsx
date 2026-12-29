import { useMemo, useState } from "react";
import { useInstall, useMe, useTitle } from "../app.js";
import { useNames } from "../expenses/queries.js";
import { useCan, useNow } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import type { Device } from "./model.js";
import { AddTablet, PairAgain } from "./PairTablet.js";
import { READS, useDevices, useSettingsSave, useTabletSettings } from "./queries.js";
import {
  FEATURES,
  followCompany,
  healthSays,
  isNumbers,
  LOCATION,
  type OwnTabletSettings,
  ownSays,
  STATUS,
  TABLET_ROWS,
  type TabletPatch,
  type TabletRow,
  type TabletSettings,
  tabletBoxes,
  tabletHas,
  tabletPatch,
  tabletSays,
} from "./tablets.js";

export function Tablets() {
  const may = useCan();
  const query = useDevices();
  const names = useNames();
  const settings = useTabletSettings();
  const now = useNow();
  const { params, set } = useAsked();
  const all = params.get("retired") === "true";
  useTitle("Truck tablets");
  const owns = useMemo(
    () => new Map(settings.data?.trucks.map(({ truckId, own }) => [truckId, own])),
    [settings.data],
  );
  const name = (device: Device) => names.get(device.truckId) ?? "Truck unavailable";
  const rows = (query.data ?? [])
    .filter(({ status }) => all || status !== "revoked")
    .sort((a, b) => name(a).localeCompare(name(b), "en", { numeric: true }));
  return (
    <>
      <header className="top">
        <h1>Truck tablets</h1>
        {may("devices.createPairingCode") && may("trucks.list") && (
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
                <span className="muted">{healthSays(device, now)}</span>
                <span className="late">{STATUS[device.status]}</span>
                {device.status !== "revoked" && may("devices.revoke") && (
                  <span className="actions">
                    {settings.data && may("trucks.updateTabletSettings") && (
                      <Opens
                        about={`for ${name(device)}`}
                        sheet={(close) => (
                          <TruckForm
                            truckId={device.truckId}
                            truck={name(device)}
                            own={owns.get(device.truckId) ?? {}}
                            company={settings.data.settings}
                            close={close}
                          />
                        )}
                      >
                        Edit features
                      </Opens>
                    )}
                    <Acts device={device} />
                  </span>
                )}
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
      <Reading query={settings} what="Features">
        {settings.data && <Features {...settings.data} />}
      </Reading>
    </>
  );
}

function Acts({ device }: { device: Device }) {
  const { client } = useInstall().session;
  return (
    <>
      {device.status === "active" && (
        <Opens about={device.name} sheet={(close) => <PairAgain device={device} close={close} />}>
          Pair again
        </Opens>
      )}
      <Opens
        about={device.name}
        sheet={(close) => (
          <Sure
            title={`Retire ${device.name}?`}
            submit="Retire"
            dismiss="Cancel"
            words="It stops working immediately. This can't be undone."
            done={`${device.name} is retired.`}
            change={(idempotencyKey) => client.devices.revoke(device.id, { idempotencyKey })}
            reads={READS}
            close={close}
          />
        )}
      >
        Retire
      </Opens>
    </>
  );
}

function Features(props: {
  settings: TabletSettings;
  own: OwnTabletSettings;
  defaults: TabletSettings;
  trucks: { truckId: string; unitNumber: string; own: OwnTabletSettings }[];
}) {
  const { settings, own, defaults, trucks } = props;
  const me = useMe();
  const { client } = useInstall().session;
  const may = useCan();
  // How often off the charger means something only where that is less often.
  const location = LOCATION.filter(
    ({ name }) => name !== "locationOffChargerSeconds" || settings.locationOffCharger === "less",
  );
  return (
    <>
      <section className="card">
        <header className="top">
          <h2>Company features</h2>
          <Opens
            about="for the company"
            sheet={(close) => <CompanyForm own={own} above={defaults} close={close} />}
          >
            Edit features
          </Opens>
        </header>
        <dl className="facts across">
          {FEATURES.filter(([name]) => tabletHas(me, name)).map(([name, label]) => (
            <div key={name}>
              <dt>{label}</dt>
              <dd className={settings[name] ? undefined : "muted"}>{settings[name] ? "On" : "Off"}</dd>
            </div>
          ))}
        </dl>
        <h3>Location</h3>
        <dl className="facts across">
          {location.map((row) => (
            <div key={row.name}>
              <dt>{row.label}</dt>
              <dd>{tabletSays(row, settings[row.name])}</dd>
            </div>
          ))}
        </dl>
      </section>
      {trucks.length > 0 && (
        <section className="card list" aria-labelledby="own-features">
          <h2 id="own-features">Trucks with their own features</h2>
          <p className="muted">Company changes to these don't reach them.</p>
          <ul>
            {trucks.map(({ truckId, unitNumber, own: mine }) => (
              <li key={truckId} className="load acts">
                <strong>Truck {unitNumber}</strong>
                <span>{ownSays(mine, me)}</span>
                {may("trucks.updateTabletSettings") && (
                  <span className="actions">
                    <Opens
                      about={`for Truck ${unitNumber}`}
                      sheet={(close) => (
                        <TruckForm
                          truckId={truckId}
                          truck={`Truck ${unitNumber}`}
                          own={mine}
                          company={settings}
                          close={close}
                        />
                      )}
                    >
                      Edit features
                    </Opens>
                    <Opens
                      about={`for Truck ${unitNumber}`}
                      sheet={(close) => (
                        <Sure
                          title={`Reset Truck ${unitNumber} to company features?`}
                          submit="Reset"
                          dismiss="Cancel"
                          words={`It loses: ${ownSays(mine, me)}.`}
                          done={`Truck ${unitNumber} follows the company.`}
                          change={() => client.trucks.updateTabletSettings(truckId, followCompany(mine))}
                          reads={READS}
                          close={close}
                        />
                      )}
                    >
                      Reset to company
                    </Opens>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function CompanyForm(props: { own: OwnTabletSettings; above: TabletSettings; close: () => void }) {
  const { client } = useInstall().session;
  return (
    <FeaturesForm
      {...props}
      title="Company tablet features"
      from="Default"
      save={(patch) => client.settings.truckTablets.update(patch)}
    />
  );
}

function TruckForm(props: {
  truckId: string;
  truck: string;
  own: OwnTabletSettings;
  company: TabletSettings;
  close: () => void;
}) {
  const { client } = useInstall().session;
  const { truckId, truck, own, company, close } = props;
  return (
    <FeaturesForm
      own={own}
      above={company}
      close={close}
      title={`${truck} tablet features`}
      from="Company"
      save={(patch) => client.trucks.updateTabletSettings(truckId, patch)}
    />
  );
}

function FeaturesForm(props: {
  title: string;
  /** What an empty box goes by, and its values. */
  from: string;
  above: TabletSettings;
  own: OwnTabletSettings;
  save: (patch: TabletPatch) => Promise<unknown>;
  close: () => void;
}) {
  const { title, from, above, close } = props;
  const me = useMe();
  const [before] = useState(() => tabletBoxes(props.own));
  const [now, setNow] = useState(before);
  const save = useSettingsSave(props.save);
  const less = (now.locationOffCharger || above.locationOffCharger) === "less";
  return (
    <Sheet
      title={title}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const patch = tabletPatch(before, now);
        if (!Object.keys(patch).length) return close();
        save.mutate(patch, {
          onSuccess: () => {
            say(`${title}: saved.`);
            close();
          },
        });
      }}
    >
      <div className="pair">
        {TABLET_ROWS.filter(
          ({ name }) => tabletHas(me, name) && (less || name !== "locationOffChargerSeconds"),
        ).map((row) => (
          <Box
            key={row.name}
            row={row}
            blank={`${from}: ${tabletSays(row, above[row.name])}`}
            value={now[row.name] ?? ""}
            set={(value) => setNow((all) => ({ ...all, [row.name]: value }))}
          />
        ))}
      </div>
    </Sheet>
  );
}

function Box(props: { row: TabletRow; blank: string; value: string; set: (value: string) => void }) {
  const { row, blank, value, set } = props;
  const { label, takes } = row;
  return isNumbers(takes) ? (
    <label className="field">
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={takes.from}
        max={takes.to}
        step={1}
        placeholder={blank}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  ) : (
    <label className="field">
      {label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">{blank}</option>
        {Object.entries(takes).map(([word, says]) => (
          <option key={word} value={word}>
            {says}
          </option>
        ))}
      </select>
    </label>
  );
}
