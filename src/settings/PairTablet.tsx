import type { Body, Result } from "@olliefms/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { encode } from "uqr";
import { useInstall } from "../app.js";
import { clock } from "../time.js";
import { useBoxes } from "../ui/boxes.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { Sheet, useDialog } from "../ui/Sheet.js";
import { useSheets } from "../ui/Sheets.js";
import { findHolders, holderOf } from "../ui/units.js";
import type { Device } from "./model.js";
import { READS, useSettingsSave } from "./queries.js";
import { qrPath } from "./tablets.js";

type Made = Result<"devices.createPairingCode">;
const POLL_MS = 3_000;

const usePairing = () => {
  const { client } = useInstall().session;
  // The answer holds a code that is shown once, so the server takes no key to repeat it by. Asked twice, the
  // first code stops working.
  return useSettingsSave((body: Body<"devices.createPairingCode">) => client.devices.createPairingCode(body));
};

export function AddTablet({ close }: { close: () => void }) {
  const { client } = useInstall().session;
  const show = useSheets();
  const [truck, setTruck] = useState<Choice>();
  const boxes = useBoxes({ name: "" });
  const save = usePairing();
  return (
    <Sheet
      title="Add tablet"
      submit="Get pairing code"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        truck &&
        save.mutate(
          { truckId: holderOf(truck).id, name: boxes.typed("name") },
          {
            onSuccess: (made) => {
              close();
              show((shut) => <PairingCode made={made} close={shut} />);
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
      {boxes.line("name", "Tablet name", { required: true, most: 80 })}
    </Sheet>
  );
}

export function PairAgain({ device, close }: { device: Device; close: () => void }) {
  const show = useSheets();
  const save = usePairing();
  return (
    <Sheet
      title={`Pair ${device.name} again?`}
      submit="Get pairing code"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          { deviceId: device.id },
          {
            onSuccess: (made) => {
              close();
              show((shut) => <PairingCode made={made} close={shut} />);
            },
          },
        )
      }
    >
      <p>
        For a new or reset tablet. The one in use stops working when the code is used. If it was lost or
        stolen, retire it instead.
      </p>
    </Sheet>
  );
}

/** The code to scan or type on the tablet, which is told once, and whether a tablet has used it yet. */
function PairingCode({ made, close }: { made: Made; close: () => void }) {
  const { client } = useInstall().session;
  const cache = useQueryClient();
  const show = useSheets();
  const { dialog, title } = useDialog();
  const { id, name, expiresAt } = made.pairing;
  const query = useQuery({
    queryKey: ["pairing", id],
    initialData: made.pairing,
    queryFn: ({ signal }) => client.devices.getPairingCode(id, { signal }),
    refetchInterval: ({ state }) => (state.data?.status === "waiting" ? POLL_MS : false),
  });
  const { status, truckId, deviceId } = query.data;
  useEffect(() => {
    if (status === "used") for (const key of READS) cache.invalidateQueries({ queryKey: [key] });
  }, [status, cache]);
  const cancel = useSettingsSave((_: null) => client.devices.cancelPairingCode(id));
  const again = usePairing();
  const server = serverOf(made.link);
  const over = status === "expired" || status === "cancelled";
  return (
    <dialog ref={dialog} className="sheet narrow" aria-labelledby={title} onClose={close}>
      <h2 id={title}>Pair {name}</h2>
      {status === "waiting" && (
        <div className="pairing">
          <p>Scan with OllieFMS Cab on the tablet.</p>
          <Qr link={made.link} />
        </div>
      )}
      <p role="status" className={status === "waiting" && !query.isError ? "pairing-wait" : undefined}>
        {status === "waiting" && !query.isError && "Waiting for the tablet…"}
        {status === "used" && `${name} is paired.`}
        {status === "expired" && "This code expired."}
        {status === "cancelled" && "This code no longer works."}
      </p>
      {status === "waiting" && (
        <div className="by-hand">
          <p className="muted">Or type it in. Works once, until {clock(expiresAt)}.</p>
          <dl>
            <dt>Code</dt>
            <dd className="code">{made.code}</dd>
            {server && (
              <>
                <dt>Server</dt>
                <dd>{server}</dd>
              </>
            )}
          </dl>
        </div>
      )}
      {(query.error || cancel.error || again.error) && (
        <p className="problem" role="alert">
          {(cancel.error ?? again.error ?? query.error)?.message}
        </p>
      )}
      <div className="actions">
        {over && (
          <button
            type="button"
            className="button"
            disabled={again.isPending}
            onClick={() =>
              again.mutate(deviceId ? { deviceId } : { truckId, name }, {
                onSuccess: (next) => {
                  close();
                  show((shut) => <PairingCode made={next} close={shut} />);
                },
              })
            }
          >
            New code
          </button>
        )}
        {status === "waiting" && (
          <button
            type="button"
            className="button quiet"
            disabled={cancel.isPending}
            onClick={() =>
              cancel.mutate(null, {
                onSuccess: (now) => {
                  // A tablet may have used it first, which cancelling doesn't undo.
                  if (now.status === "used") cache.setQueryData(["pairing", id], now);
                  else close();
                },
              })
            }
          >
            Cancel code
          </button>
        )}
        <button type="button" className={`button${status === "used" ? "" : " quiet"}`} onClick={close}>
          {status === "used" ? "Done" : "Close"}
        </button>
      </div>
    </dialog>
  );
}

/** The server's address as the tablet will be told it, which can differ from the one this browser uses. */
function serverOf(link: string): string | undefined {
  try {
    return new URL(link).searchParams.get("server") ?? undefined;
  } catch {
    return undefined;
  }
}

function Qr({ link }: { link: string }) {
  const { path, size } = useMemo(() => {
    const { data, size } = encode(link, { ecc: "M", border: 4 });
    return { path: qrPath(data), size };
  }, [link]);
  return (
    <svg className="qr" role="img" aria-label="QR code to scan on the tablet" viewBox={`0 0 ${size} ${size}`}>
      <path d={path} />
    </svg>
  );
}
