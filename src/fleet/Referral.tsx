import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useInstall } from "../app.js";
import { none } from "../pay/queries.js";
import { useSaveAbout } from "../save.js";
import { useCan } from "../trips/queries.js";
import { Pick } from "../ui/Pick.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { findHolders, holderOf } from "../ui/units.js";
import type { Driver } from "./model.js";

type Person = { id: string; name: string } | null;

function Edit({ driver, was: given, close }: { driver: Driver; was: Person; close: () => void }) {
  const [was] = useState(given);
  const { client } = useInstall().session;
  const [by, setBy] = useState(was ? { id: `driver:${was.id}`, label: was.name } : undefined);
  const save = useSaveAbout(["drivers", "pay"], (referredBy: string | null, idempotencyKey) =>
    client.drivers.referral.put(driver.id, { referredBy }, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Who referred ${driver.name}?`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(by ? holderOf(by).id : null, {
          onSuccess: () => {
            say("Referral saved.");
            close();
          },
        })
      }
    >
      <Pick
        label="Referred by"
        of="drivers"
        optional
        find={findHolders(client, ["driver"])}
        value={by}
        onChange={setBy}
      />
      <p className="muted">Referral bonuses go to this driver.</p>
    </Sheet>
  );
}

/** Who referred a driver, for referral bonuses. Nothing on a server from before them. */
export function Referral({ driver }: { driver: Driver }) {
  const { client } = useInstall().session;
  const may = useCan();
  const allowed = may("drivers.referral.get");
  const { data } = useQuery({
    queryKey: ["drivers", "referral", driver.id],
    enabled: allowed,
    queryFn: () => client.drivers.referral.get(driver.id).catch(none),
  });
  if (!data) return null;
  const { referredBy } = data;
  const edits = may("drivers.referral.put");
  if (!referredBy && !edits) return null;
  return (
    <div>
      <dt>Referred by</dt>
      <dd>
        {referredBy?.name ?? "Nobody"}{" "}
        {edits && (
          <Opens sheet={(close) => <Edit driver={driver} was={referredBy} close={close} />}>
            Edit referral
          </Opens>
        )}
      </dd>
    </div>
  );
}
