import type { Body, Result } from "@olliefms/sdk";
import { type ChangeEvent, useRef, useState } from "react";
import { useInstall, useOnline, useTitle } from "../app.js";
import { useBoxes } from "../ui/boxes.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { smaller } from "./logo.js";
import { READS, useCompany, useSettingsSave } from "./queries.js";

const COLOR = "#?[0-9a-fA-F]{6}";
const isColor = (typed: string) => new RegExp(`^${COLOR}$`).test(typed);
/** With the # that people leave out. */
const colorOf = (typed: string) => (typed && !typed.startsWith("#") ? `#${typed}` : typed).toLowerCase();

type Brand = Result<"brand.get">;

export function Company() {
  const query = useCompany();
  useTitle("Company");
  return (
    <>
      <h1>Company</h1>
      <Reading query={query} what="Your company">
        {query.data && (
          <>
            <Names brand={query.data} />
            <Logo brand={query.data} />
          </>
        )}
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
        <div>
          <dt>Main color</dt>
          <dd>
            {brand.mainColor ? (
              <>
                <span className="swatch" style={{ background: brand.mainColor }} /> {brand.mainColor}
              </>
            ) : (
              "Not set"
            )}
          </dd>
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
    mainColor: brand.mainColor ?? "",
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
        if (boxes.changed("mainColor")) body.mainColor = colorOf(boxes.typed("mainColor")) || null;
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
      <div className="field">
        <label htmlFor="main-color">Main color</label>
        <span className="color">
          <input
            type="color"
            aria-label="Pick main color"
            value={isColor(boxes.typed("mainColor")) ? colorOf(boxes.typed("mainColor")) : "#808080"}
            onChange={(e) => boxes.set("mainColor", e.target.value)}
          />
          <input
            id="main-color"
            pattern={`\\s*${COLOR}\\s*`}
            title="A color such as #1f5fbf"
            placeholder="#1f5fbf"
            autoComplete="off"
            spellCheck={false}
            aria-describedby="main-color-use"
            value={boxes.now.mainColor ?? ""}
            onChange={(e) => boxes.set("mainColor", e.target.value)}
          />
        </span>
      </div>
      <p className="muted" id="main-color-use">
        Used on truck tablets.
      </p>
    </Sheet>
  );
}

function Logo({ brand }: { brand: Brand }) {
  const { config, session } = useInstall();
  const { client } = session;
  const online = useOnline();
  const file = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");
  const save = useSettingsSave(async (picture: File) => client.brand.logoSet(await smaller(picture)));
  const chosen = (e: ChangeEvent<HTMLInputElement>) => {
    const picture = e.target.files?.[0];
    // The same file chosen again counts as another try.
    e.target.value = "";
    if (!picture) return;
    setProblem("");
    save.mutate(picture, {
      onSuccess: () => say("Logo saved."),
      onError: (error) => setProblem(error.message),
    });
  };
  return (
    <section className="card">
      <h2>Logo</h2>
      {brand.logo ? (
        // On white, as on an invoice and in an email.
        <p className="logo">
          <img src={new URL(brand.logo.url, config.server).href} alt={`${brand.name}'s logo`} />
        </p>
      ) : (
        <p>No logo</p>
      )}
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <input
        ref={file}
        type="file"
        className="hidden"
        aria-label="Your logo"
        tabIndex={-1}
        accept="image/png,image/jpeg,image/webp"
        onChange={chosen}
      />
      <div className="actions">
        <button
          type="button"
          className="button quiet"
          disabled={!online || save.isPending}
          onClick={() => file.current?.click()}
        >
          <Glyph>{save.isPending ? "Saving…" : brand.logo ? "Replace" : "Upload logo"}</Glyph>
        </button>
        {brand.logo && (
          <Opens
            sheet={(close) => (
              <Sure
                title="Remove your logo?"
                submit="Remove"
                dismiss="Cancel"
                words="Your company name is shown instead."
                done="Logo removed."
                change={() => client.brand.logoRemove()}
                reads={READS}
                close={close}
              />
            )}
          >
            Remove
          </Opens>
        )}
      </div>
      <p className="muted">PNG, JPEG or WebP.</p>
    </section>
  );
}
