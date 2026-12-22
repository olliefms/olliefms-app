import type { Body, Result } from "@olliefms/sdk";
import { type ChangeEvent, useRef, useState } from "react";
import { Link } from "react-router";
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

type Brand = Result<"brand.get">;

export function Company() {
  const query = useCompany();
  useTitle("Company");
  return (
    <>
      <p>
        <Link to="/settings">Settings</Link>
      </p>
      <h1>Company</h1>
      <p className="lead">What your customers see on emails, invoices and tracking pages.</p>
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
    <section className="card">
      <h2>Name and replies</h2>
      <dl className="facts">
        <div>
          <dt>Name</dt>
          <dd>{brand.name}</dd>
        </div>
        <div>
          <dt>Replies to your emails go to</dt>
          <dd>{brand.replyTo ?? "The address they were sent from"}</dd>
        </div>
      </dl>
      <div className="actions">
        <Opens sheet={(close) => <NamesForm brand={brand} close={close} />}>Change</Opens>
      </div>
    </section>
  );
}

function NamesForm({ brand, close }: { brand: Brand; close: () => void }) {
  const { client } = useInstall().session;
  const boxes = useBoxes({ displayName: brand.displayName ?? "", replyTo: brand.replyTo ?? "" });
  const save = useSettingsSave((body: Body<"brand.update">) => client.brand.update(body));
  return (
    <Sheet
      title="Your company's name and replies"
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
            say("Your company's details are saved.");
            close();
          },
        });
      }}
    >
      {boxes.line("displayName", "Name your customers know you by", { most: 120 })}
      <p className="muted">Left empty, it is the name your company has on the server.</p>
      <label className="field">
        Send replies to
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
      onSuccess: () => say("Your logo is saved."),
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
        <p>There is none yet, so your name stands in its place.</p>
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
        aria-label="A picture of your logo"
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
          <Glyph>{save.isPending ? "Saving…" : brand.logo ? "Choose another" : "Choose a picture"}</Glyph>
        </button>
        {brand.logo && (
          <Opens
            sheet={(close) => (
              <Sure
                title="Remove your logo?"
                submit="Remove it"
                dismiss="Keep it"
                words="Emails, invoices and tracking pages show your company's name in its place."
                done="Your logo is removed."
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
      <p className="muted">PNG, JPEG or WebP. A big picture is made smaller here before it is sent.</p>
    </section>
  );
}
