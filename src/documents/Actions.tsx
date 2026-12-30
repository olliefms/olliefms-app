import type { Body, OllieClient } from "@olliefms/sdk";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useInstall, useMe } from "../app.js";
import { everyLease, useLeased } from "../compliance/carriers.js";
import { type DocumentType, paper } from "../loads/model.js";
import { openedOn, useSaveAbout } from "../save.js";
import { dayFull, dayOf } from "../time.js";
import { useCan, useHolds, useNow } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { fileNames, ScanBox } from "../ui/Documents.js";
import { type Choice, Pick } from "../ui/Pick.js";
import { say } from "../ui/Said.js";
import { Refusal, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { findHolders, holderOf } from "../ui/units.js";
import {
  type About,
  type Audience,
  type Document,
  inBooks,
  isLink,
  isLoose,
  isMoney,
  isRecentlyOwn,
  kindSays,
  type Link,
  onTrips,
  tagsOf,
  titleOf,
  typesFor,
} from "./model.js";

/** Papers show on the records they are about, and a customer's own say whether a load can be billed. */
export const READS = [
  "documents",
  "loads",
  "trips",
  "maintenance",
  "compliance",
  "expenses",
  "customers",
  "tips",
  "attention",
  "history",
];

type Change = Body<"documents.update">;

/** The records a document can be linked to here, and what this person needs to find one. */
const LINKS = {
  load: "loads.list",
  trip: "trips.list",
  driver: "drivers.list",
  truck: "trucks.list",
  trailer: "trailers.list",
  customer: "customers.list",
  lease: "leases.list",
} as const;
const AUDIENCES = {
  driver: "drivers.list",
  terminal: "terminals.list",
  truck: "trucks.list",
  trailer: "trailers.list",
} as const;
type Kind = keyof typeof LINKS | keyof typeof AUDIENCES;

/** Finds records of one kind by part of their name. */
const finder =
  (client: OllieClient, kind: Kind) =>
  async (q: string, signal: AbortSignal): Promise<Choice[]> => {
    const ask = { limit: 10, ...(q ? { q } : {}) };
    if (kind === "load")
      return (await client.loads.list({ ...ask, order: "newest" }, { signal })).items.map((load) => ({
        id: load.id,
        label: load.loadNumber,
        more: load.customer?.name ?? "",
      }));
    if (kind === "trip")
      return (await client.trips.list({ ...ask, order: "newest" }, { signal })).items.map((trip) => ({
        id: trip.id,
        label: trip.tripNumber,
        more: trip.truck ? `Truck ${trip.truck.unitNumber}` : "",
      }));
    if (kind === "customer")
      return (await client.customers.list(ask, { signal })).items.map(({ id, name }) => ({
        id,
        label: name,
      }));
    if (kind === "lease")
      return (await everyLease(client, signal))
        .map(({ id, carrier, number, startsOn }) => ({
          id,
          label: `${carrier.name}, ${number ?? `from ${dayFull(startsOn, dayOf(Date.now()))}`}`,
        }))
        .filter(({ label }) => label.toLowerCase().includes(q.toLowerCase()));
    if (kind === "terminal")
      return (await client.terminals.list({ limit: 200 }, { signal })).items
        .filter(({ name }) => name.toLowerCase().includes(q.toLowerCase()))
        .map(({ id, name }) => ({ id, label: name }));
    return (await findHolders(client, [kind])(q, signal)).map((choice) => ({
      ...choice,
      id: holderOf(choice).id,
    }));
  };

/** A record, by its kind and then its name. */
function RecordBox(props: {
  kinds: Partial<Record<Kind, string>>;
  /** Drivers see what is linked to their trips, whatever else it is, except papers about money. */
  seen?: boolean;
  /** Stands first, for leaving it out or for something that has no name to find. */
  first?: [value: string, words: string];
  label: string;
  kind: string;
  value: Choice | undefined;
  onChange: (kind: string, value: Choice | undefined) => void;
}) {
  const { kinds, seen, first, label, kind, value, onChange } = props;
  const { client } = useInstall().session;
  return (
    <>
      <div className="pair">
        <label className="field">
          {label}
          <select value={kind} onChange={(e) => onChange(e.target.value, undefined)}>
            {first && <option value={first[0]}>{first[1]}</option>}
            {Object.keys(kinds).map((one) => (
              <option key={one} value={one}>
                {kindSays(one)}
              </option>
            ))}
          </select>
        </label>
        {kind in kinds && (
          <Pick
            key={kind}
            label={kindSays(kind)}
            of={`document ${kind}`}
            find={finder(client, kind as Kind)}
            value={value}
            onChange={(choice) => onChange(kind, choice)}
          />
        )}
      </div>
      {seen && (kind === "load" || kind === "trip") && (
        <p className="muted">Its drivers can see the document.</p>
      )}
      {seen && kind === "truck" && <p className="muted">Its tablet can show the document.</p>}
    </>
  );
}

/** Those of these kinds that this person can look up. */
function useFindable<K extends string>(all: Record<K, Parameters<ReturnType<typeof useCan>>[0]>) {
  const may = useCan();
  const leased = useLeased();
  return Object.fromEntries(
    (Object.entries(all) as [K, Parameters<typeof may>[0]][]).filter(
      ([kind, operation]) => may(operation) && (kind !== "lease" || leased),
    ),
  ) as Partial<Record<K, string>>;
}

export function NewDocument({ close }: { close: () => void }) {
  const { client } = useInstall().session;
  const go = useNavigate();
  const types = typesFor(useHolds()("rates:read"), useLeased());
  const kinds = useFindable(LINKS);
  const boxes = useBoxes({ type: "", title: "", expiresOn: "" });
  const [files, setFiles] = useState<File[]>([]);
  const [{ kind, record }, setLink] = useState<{ kind: string; record?: Choice | undefined }>({ kind: "" });
  const metadata = {
    type: boxes.typed("type") as DocumentType,
    ...(boxes.typed("title") ? { title: boxes.typed("title") } : {}),
    ...(boxes.typed("expiresOn") ? { expiresOn: boxes.typed("expiresOn") } : {}),
    ...(record ? { links: [{ kind, id: record.id } as Link] } : {}),
  };
  // The key goes by what can be compared: a file by itself says nothing.
  const save = useSaveAbout(READS, (_: unknown[], idempotencyKey) =>
    client.documents.create({ metadata, pages: files }, { idempotencyKey }),
  );
  return (
    <Sheet
      title="New document"
      submit="Add"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate([metadata, ...fileNames(files)], {
          onSuccess: (added) => {
            say(`${titleOf(added)} added.`);
            close();
            go(`/documents/${added.id}`);
          },
        })
      }
    >
      <ScanBox label="PDF or page images" required onChange={setFiles} />
      <div className="pair">
        {boxes.choice("type", "Document type", Object.fromEntries(types), "Select")}
        {boxes.day("expiresOn", "Expires, optional")}
      </div>
      {boxes.line("title", "Title, optional")}
      <RecordBox
        kinds={kinds}
        seen={!isMoney(metadata.type)}
        first={["", "Nothing yet"]}
        label="Link to"
        kind={kind}
        value={record}
        onChange={(kind, record) => setLink({ kind, record })}
      />
    </Sheet>
  );
}

function Edit({ document, close }: { document: Document; close: () => void }) {
  const { client } = useInstall().session;
  const types = typesFor(useHolds()("rates:read"), useLeased());
  // What drivers are shown can't become a paper about money.
  const allowed = types.filter(([type]) => !document.audience.length || !isMoney(type));
  // A type newer than the app stays what it is.
  if (!allowed.some(([type]) => type === document.type)) allowed.push([document.type, paper(document.type)]);
  const boxes = useBoxes({
    type: document.type,
    title: document.title ?? "",
    expiresOn: document.expiresOn ?? "",
    tags: document.tags.join(", "),
    notes: document.notes ?? "",
  });
  const [still] = useState(() => openedOn("document"));
  const save = useSaveAbout(READS, async (body: Change, idempotencyKey) => {
    await still(
      idempotencyKey,
      async () => (await client.documents.get(document.id)).updatedAt !== document.updatedAt,
    );
    return client.documents.update(document.id, body, { idempotencyKey });
  });
  const text = (name: "title" | "expiresOn" | "notes") =>
    boxes.changed(name) ? { [name]: boxes.typed(name) || null } : {};
  return (
    <Sheet
      title={`Edit ${titleOf(document)}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const body: Change = {
          ...(boxes.changed("type") ? { type: boxes.typed("type") as DocumentType } : {}),
          ...text("title"),
          ...text("expiresOn"),
          ...(boxes.changed("tags") ? { tags: tagsOf(boxes.typed("tags")) } : {}),
          ...text("notes"),
        };
        if (!Object.keys(body).length) return close();
        save.mutate(body, {
          onSuccess: (saved) => {
            say(`${titleOf(saved)} saved.`);
            close();
          },
        });
      }}
    >
      {boxes.line("title", "Title, optional")}
      <div className="pair">
        {boxes.choice("type", "Document type", Object.fromEntries(allowed))}
        {boxes.day("expiresOn", "Expires, optional")}
      </div>
      {boxes.line("tags", "Tags, separated by commas", { most: 1000 })}
      <label className="field">
        Notes, optional
        <textarea
          rows={3}
          maxLength={4000}
          value={boxes.now.notes}
          onChange={(e) => boxes.set("notes", e.target.value)}
        />
      </label>
    </Sheet>
  );
}

const sameLink = (one: Pick<About, "kind" | "id">, other: Pick<About, "kind" | "id">) =>
  one.kind === other.kind && one.id === other.id;
const sameAudience = (one: Audience, other: Audience) =>
  one.kind === other.kind && ("id" in one ? one.id : "") === ("id" in other ? other.id : "");
/** Without the names, which the server gives and an older one would refuse to take back. */
const bare = (one: Audience): Audience =>
  one.kind === "allDrivers" ? { kind: one.kind } : { kind: one.kind, id: one.id };

/**
 * Changes one entry of a document's list, which the server only takes whole: so it goes by the list as it is
 * now, or it would undo what others changed meanwhile.
 */
async function relink(client: OllieClient, id: string, change: (now: Document) => Change) {
  const now = await client.documents.get(id);
  return client.documents.update(id, change(now));
}

function LinkRecord({ document, close }: { document: Document; close: () => void }) {
  const { client } = useInstall().session;
  const kinds = useFindable(LINKS);
  const [{ kind, record }, setLink] = useState<{ kind: string; record?: Choice | undefined }>({
    kind: Object.keys(kinds)[0] ?? "",
  });
  const save = useSaveAbout(READS, (link: Link) =>
    relink(client, document.id, ({ links }) => ({
      links: [...links.filter((one) => !sameLink(one, link)), link],
    })),
  );
  return (
    <Sheet
      title={`Link ${titleOf(document)}`}
      submit="Link"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        record &&
        save.mutate({ kind, id: record.id } as Link, {
          onSuccess: () => {
            say(`Linked to ${record.label}.`);
            close();
          },
        })
      }
    >
      <RecordBox
        kinds={kinds}
        seen={!isMoney(document.type)}
        label="Link to"
        kind={kind}
        value={record}
        onChange={(kind, record) => setLink({ kind, record })}
      />
    </Sheet>
  );
}

function Share({ document, close }: { document: Document; close: () => void }) {
  const { client } = useInstall().session;
  const kinds = useFindable(AUDIENCES);
  const [{ kind, record }, setWho] = useState<{ kind: string; record?: Choice | undefined }>({
    kind: "allDrivers",
  });
  const save = useSaveAbout(READS, (who: Audience) =>
    relink(client, document.id, ({ audience }) => ({
      audience: [...audience.filter((one) => !sameAudience(one, who)), who].map(bare),
    })),
  );
  return (
    <Sheet
      title={`Share ${titleOf(document)}`}
      submit="Share"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const all = kind === "allDrivers";
        if (!all && !record) return;
        save.mutate((all ? { kind } : { kind, id: record?.id }) as Audience, {
          onSuccess: () => {
            say(`Shared with ${all ? "all drivers" : record?.label}.`);
            close();
          },
        });
      }}
    >
      <RecordBox
        kinds={kinds}
        first={["allDrivers", "All drivers"]}
        label="Share with"
        kind={kind}
        value={record}
        onChange={(kind, record) => setWho({ kind, record })}
      />
      {kind === "terminal" && <p className="muted">Drivers based there see it.</p>}
      {(kind === "truck" || kind === "trailer") && (
        <p className="muted">Whoever drives it at the time sees it.</p>
      )}
    </Sheet>
  );
}

/** What this person may do with a document. An archived one is only for reading. */
export function useMay(document: Document) {
  // Somebody who may only change their own is turned down for nearly all of them.
  return useHolds()("blobs:write") && !document.archivedAt;
}

export function Actions({ document }: { document: Document }) {
  const { client } = useInstall().session;
  const may = useCan();
  const any = useHolds()("blobs:delete");
  const me = useMe().id;
  const now = useNow();
  if (!useMay(document)) return null;
  const title = titleOf(document);
  return (
    <>
      <Opens sheet={(close) => <Edit document={document} close={close} />}>Edit</Opens>
      {may("documents.archive") && (
        <Opens
          sheet={(close) =>
            any || isRecentlyOwn(document, me, now) ? (
              <Sure
                title={`Archive ${title}?`}
                submit="Archive"
                dismiss="Cancel"
                words={`${isLoose(document) ? "" : "Records that use it lose it, and may miss a required document. "}${document.audience.length || onTrips(document) || inBooks(document) ? "Drivers no longer see it. " : ""}It can't be restored.`}
                done={`${title} archived.`}
                change={() => client.documents.archive(document.id)}
                reads={READS}
                close={close}
              />
            ) : (
              <Refusal title={`Archive ${title}`} close={close}>
                <p>
                  Your access only allows archiving your own documents, within a day of adding them. An owner
                  or fleet manager can archive this one.
                </p>
              </Refusal>
            )
          }
        >
          Archive
        </Opens>
      )}
    </>
  );
}

export const LinkButton = ({ document }: { document: Document }) => (
  <Opens sheet={(close) => <LinkRecord document={document} close={close} />}>Link record</Opens>
);

export const ShareButton = ({ document }: { document: Document }) => (
  <Opens
    sheet={(close) =>
      isMoney(document.type) ? (
        <Refusal title="Share with drivers" close={close}>
          <p>
            {document.type === "lease_agreement"
              ? "Drivers see a lease agreement only in their permit book, once its lease is set to show it."
              : `${paper(document.type)}: drivers never see documents of this type.`}
          </p>
        </Refusal>
      ) : (
        <Share document={document} close={close} />
      )
    }
  >
    Share with drivers
  </Opens>
);

/** Takes one record off a document's links. */
export function Unlink({ document, from, name }: { document: Document; from: About; name: string }) {
  const { client } = useInstall().session;
  if (!isLink(document, from)) return null;
  return (
    <Opens
      about={`link to ${name}`}
      sheet={(close) => (
        <Sure
          title={`Remove link to ${name}?`}
          submit="Remove"
          dismiss="Cancel"
          words="The document stays on file, with its other links."
          done={`No longer linked to ${name}.`}
          change={() =>
            relink(client, document.id, ({ links }) => ({
              links: links.filter((one) => !sameLink(one, from)),
            }))
          }
          reads={READS}
          close={close}
        />
      )}
    >
      Remove
    </Opens>
  );
}

/** Stops showing a document to some of the drivers. */
export function Unshare({ document, who, name }: { document: Document; who: Audience; name: string }) {
  const { client } = useInstall().session;
  return (
    <Opens
      about={`sharing with ${name}`}
      sheet={(close) => (
        <Sure
          title={`Stop sharing with ${name}?`}
          submit="Stop sharing"
          dismiss="Cancel"
          words="Drivers may still see it through a trip it's linked to."
          done={`No longer shared with ${name}.`}
          change={() =>
            relink(client, document.id, ({ audience }) => ({
              audience: audience.filter((one) => !sameAudience(one, who)).map(bare),
            }))
          }
          reads={READS}
          close={close}
        />
      )}
    >
      Remove
    </Opens>
  );
}
