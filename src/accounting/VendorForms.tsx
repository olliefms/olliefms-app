import type { Body } from "@olliefms/sdk";
import { useState } from "react";
import { useInstall } from "../app.js";
import { useFleetClock } from "../expenses/queries.js";
import { openedOn } from "../save.js";
import { useBoxes } from "../ui/boxes.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { BOXES, type Vendor } from "./model.js";
import { AccountBox } from "./parts.js";
import { useBooksSave, useVendor } from "./queries.js";

const LINES = ["name", "accountNumber", "email", "phone", "remitTo", "notes", "w9ReceivedOn"] as const;

export function VendorForm(props: { vendor?: Vendor; close: () => void; after?: (vendor: Vendor) => void }) {
  const { close, after } = props;
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const [given] = useState(props.vendor);
  const boxes = useBoxes({
    ...Object.fromEntries(LINES.map((name) => [name, given?.[name] ?? ""])),
    termsDays: String(given?.termsDays ?? 30),
    account: given?.defaultAccountId ?? "",
    form1099: given?.form1099 ?? "",
  });
  const { typed, changed, now, set } = boxes;
  const [guard] = useState(() => openedOn("vendor"));
  const save = useBooksSave(async (body: Body<"accounting.updateVendor">, idempotencyKey) => {
    if (!given)
      return client.accounting.createVendor(body as Body<"accounting.createVendor">, { idempotencyKey });
    await guard(
      idempotencyKey,
      async () => (await client.accounting.getVendor(given.id)).updatedAt !== given.updatedAt,
    );
    return client.accounting.updateVendor(given.id, body, { idempotencyKey });
  });
  const send = () => {
    const told = (name: string) => (given ? changed(name) : !!typed(name));
    const body: Record<string, unknown> = Object.fromEntries(
      LINES.filter(told).map((name) => [name, typed(name) || null]),
    );
    if (told("termsDays")) body.termsDays = Number(typed("termsDays"));
    if (told("account")) body.defaultAccountId = typed("account") || null;
    if (told("form1099")) body.form1099 = typed("form1099") || null;
    if (!Object.keys(body).length) return close();
    save.mutate(body, {
      onSuccess: (vendor) => {
        say(given ? `${vendor.name} is changed.` : `${vendor.name} is added.`);
        close();
        after?.(vendor);
      },
    });
  };
  return (
    <Sheet
      title={given ? `Change ${given.name}` : "Add a vendor"}
      submit={given ? "Save changes" : "Add the vendor"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={send}
    >
      {boxes.line("name", "Name", { required: true })}
      <AccountBox
        label="What its bills are usually for"
        none="Choose on each bill"
        types={["expense", "asset", "liability"]}
        value={now.account ?? ""}
        onChange={(id) => set("account", id)}
      />
      <label className="field">
        Days until a bill is due
        <input
          type="number"
          required
          min={0}
          max={365}
          step={1}
          value={now.termsDays}
          onChange={(e) => set("termsDays", e.target.value)}
        />
      </label>
      {boxes.line("accountNumber", "Your account number with them", { most: 100 })}
      <label className="field">
        Email
        <input
          type="email"
          maxLength={254}
          value={now.email}
          onChange={(e) => set("email", e.target.value)}
        />
      </label>
      {boxes.line("phone", "Phone", { most: 50 })}
      <label className="field">
        Where payments go
        <textarea
          rows={2}
          maxLength={500}
          value={now.remitTo}
          onChange={(e) => set("remitTo", e.target.value)}
        />
      </label>
      {boxes.choice("form1099", "Form 1099", { "": "None: a corporation, freight or goods", ...BOXES })}
      {typed("form1099") && boxes.day("w9ReceivedOn", "Their W-9 arrived on", { max: today })}
      {boxes.line("notes", "Notes", { most: 2000 })}
    </Sheet>
  );
}

export function ChangeVendor({ id, close }: { id: string; close: () => void }) {
  const query = useVendor(id, true);
  const data = query.isFetchedAfterMount ? query.data : undefined;
  return (
    <ReadingSheet query={{ ...query, data }} what="Vendor" close={close}>
      <VendorForm {...(data ? { vendor: data } : {})} close={close} />
    </ReadingSheet>
  );
}
