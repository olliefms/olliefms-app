import type { Body, Result } from "@olliefms/sdk";
import { useInstall, useTitle } from "../app.js";
import { useBoxes } from "../ui/boxes.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { useCompany, useSettingsSave } from "./queries.js";

type Brand = Result<"brand.get">;

export function Company() {
  const query = useCompany();
  useTitle("Company");
  return (
    <>
      <h1>Company</h1>
      <Reading query={query} what="Your company">
        {query.data && <Names brand={query.data} />}
      </Reading>
    </>
  );
}

function Names({ brand }: { brand: Brand }) {
  return (
    <section className="card" aria-labelledby="company-details">
      <h2 id="company-details">Company details</h2>
      <dl className="facts">
        <div>
          <dt>Name</dt>
          <dd>{brand.name}</dd>
        </div>
        <div>
          <dt>Reply-to</dt>
          <dd>{brand.replyTo ?? "Same as sender"}</dd>
        </div>
      </dl>
      <div className="actions">
        <Opens sheet={(close) => <NamesForm brand={brand} close={close} />}>Edit</Opens>
      </div>
    </section>
  );
}

function NamesForm({ brand, close }: { brand: Brand; close: () => void }) {
  const { client } = useInstall().session;
  const boxes = useBoxes({
    displayName: brand.displayName ?? "",
    replyTo: brand.replyTo ?? "",
  });
  const save = useSettingsSave((body: Body<"brand.update">) => client.brand.update(body));
  return (
    <Sheet
      title="Company details"
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const body: Body<"brand.update"> = {};
        if (boxes.changed("displayName")) body.displayName = boxes.typed("displayName") || null;
        if (boxes.changed("replyTo")) body.replyTo = boxes.typed("replyTo") || null;
        if (!Object.keys(body).length) return close();
        save.mutate(body, {
          onSuccess: () => {
            say("Company details saved.");
            close();
          },
        });
      }}
    >
      {boxes.line("displayName", "Display name", { most: 120 })}
      <p className="muted">Default: the name on your server.</p>
      <label className="field">
        Reply-to address
        <input
          type="email"
          maxLength={254}
          value={boxes.now.replyTo ?? ""}
          onChange={(e) => boxes.set("replyTo", e.target.value)}
        />
      </label>
    </Sheet>
  );
}
