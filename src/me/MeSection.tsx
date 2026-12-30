import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, Navigate, NavLink, Route, Routes, useNavigate } from "react-router";
import { NotFound, useInstall, useOnline, useTitle } from "../app.js";
import { addressSays } from "../compliance/carriers.js";
import { FileButtons } from "../files/FileButtons.js";
import { named } from "../files/save.js";
import { Boxes, withStarts } from "../fleet/FleetForm.js";
import { CLASSED, changes, type Draft, draftOf } from "../fleet/model.js";
import { AboutDriver, Reach, Until } from "../fleet/pages.js";
import { paper } from "../loads/model.js";
import { openedOn, useSaveAbout } from "../save.js";
import { dayFull, dayOf } from "../time.js";
import { useCan, useEvery, useNow } from "../trips/queries.js";
import { Fact, FactGroup, FactGroups } from "../ui/Facts.js";
import { Glyph } from "../ui/Glyph.js";
import { dial } from "../ui/phone.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { type BookItem, clashes, type OwnDriver, ownGroups, type PermitBook, shelves } from "./model.js";

// A driver's own papers and record. The server names these paths in a driver's reminders.

const VIEWS = { "permit-book": "Permit book", driver: "License and contact" };

export function MeSection() {
  const may = useCan();
  const book = may("me.permitBook");
  const record = may("drivers.getOwn");
  return (
    <Routes>
      <Route index element={<Navigate to={book ? "/me/permit-book" : "/me/driver"} replace />} />
      {book && <Route path="permit-book" element={<Book />} />}
      {record && <Route path="driver" element={<Mine />} />}
      {record && may("drivers.declare") && <Route path="driver/edit" element={<EditMine />} />}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function Views() {
  const may = useCan();
  if (!may("me.permitBook") || !may("drivers.getOwn")) return null;
  return (
    <nav className="views" aria-label="Views">
      {Object.entries(VIEWS).map(([to, label]) => (
        <NavLink key={to} to={`/me/${to}`}>
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

function Book() {
  useTitle("Permit book");
  const { client } = useInstall().session;
  const query = useQuery({
    queryKey: ["permit-book"],
    refetchInterval: useEvery(),
    queryFn: ({ signal }) => client.me.permitBook({ signal }),
  });
  const book = query.data;
  const units = book && [
    book.truck && `Truck ${book.truck.unitNumber}`,
    ...book.trailers.map(({ unitNumber }) => `Trailer ${unitNumber}`),
  ];
  return (
    <>
      <header className="top">
        <div>
          <h1 className="record">Permit book</h1>
          {units && <p className="muted">{units.filter(Boolean).join(", ") || "Not assigned to a truck"}</p>}
        </div>
        <div className="actions">
          <Views />
          {!!(book?.items.length || book?.lease) && (
            <FileButtons
              title="Permit book"
              kind="all"
              parts={[{ name: "Permit book", get: () => client.me.permitBookPdf() }]}
            />
          )}
        </div>
      </header>
      <Reading query={query} what="Permit book">
        {book && (
          <>
            {book.missing.length > 0 && (
              <section className="card">
                <h2>Not on file</h2>
                <ul className="plain">
                  {book.missing.map(({ kind, type, label, holder }) => (
                    <li key={`${kind} ${type}`}>
                      <strong>{label}</strong> <span className="muted">{holder.label}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {book.lease && <Leased lease={book.lease} />}
            {!book.items.length && !book.missing.length && !book.lease && (
              <p className="card">No permits, registrations or insurance on file.</p>
            )}
            {shelves(book).map(({ title, items }) => (
              <section key={`${title} ${items[0]?.id}`} className="card list loads">
                <h2>{title}</h2>
                <ul>
                  {items.map((item) => (
                    <Paper key={item.id} item={item} />
                  ))}
                </ul>
              </section>
            ))}
          </>
        )}
      </Reading>
    </>
  );
}

/** The carrier whose authority the truck runs under, with the paper that says so. */
function Leased({ lease }: { lease: NonNullable<PermitBook["lease"]> }) {
  const { client } = useInstall().session;
  const today = dayOf(useNow());
  const { carrier, documents } = lease;
  return (
    <section className="card">
      <h2>Leased to {carrier.legalName ?? carrier.name}</h2>
      <FactGroups>
        <FactGroup title="Carrier">
          <Fact name="MC number">{carrier.mcNumber}</Fact>
          <Fact name="DOT number">{carrier.dotNumber}</Fact>
          <Fact name="SCAC">{carrier.scac}</Fact>
          <Fact name="Address">{addressSays(carrier.address)}</Fact>
          <Fact name="Phone">{carrier.phone && <a href={dial(carrier.phone)}>{carrier.phone}</a>}</Fact>
        </FactGroup>
        <FactGroup title="Lease">
          <Fact name="Number">{lease.number}</Fact>
          <Fact name="Starts">{dayFull(lease.startsOn, today)}</Fact>
          <Fact name="Last day">{lease.endsOn && dayFull(lease.endsOn, today)}</Fact>
        </FactGroup>
      </FactGroups>
      {documents.length > 0 && (
        <ul className="plain">
          {documents.map(({ id, type, pages }) => (
            <li key={id} className="split">
              {paper(type)}
              <span className="actions pages">
                <FileButtons
                  title={paper(type)}
                  about={`of ${paper(type)}`}
                  parts={named(
                    paper(type),
                    Array.from({ length: pages }, (_, i) => () => client.me.permitBookPage(id, i + 1)),
                  )}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Paper({ item }: { item: BookItem }) {
  const { client } = useInstall().session;
  const today = dayOf(useNow());
  const { label, number, issuer, jurisdictions, validFrom, expiresOn } = item;
  // The next term is listed where nothing is in force, and is no good yet.
  const later = validFrom && validFrom > today ? validFrom : undefined;
  const pages = item.documents.flatMap(({ id, pages }) =>
    Array.from({ length: pages }, (_, i) => ({ id, page: i + 1 })),
  );
  return (
    <li className="load acts">
      <span>
        <strong>{label}</strong>
        <span className="muted">
          {[number, issuer, jurisdictions.join(", ")].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span>
        <span>
          {later ? (
            <span className="say tone-watch">Starts {dayFull(later, today)}</span>
          ) : expiresOn ? (
            <>
              Expires <Until on={expiresOn} today={today} />
            </>
          ) : (
            "No expiration"
          )}
        </span>
      </span>
      <span className="actions pages">
        {pages.length ? (
          <FileButtons
            title={[label, number].filter(Boolean).join(" ")}
            about={`of ${label}`}
            parts={named(
              [label, number].filter(Boolean).join(" "),
              pages.map(
                ({ id, page }) =>
                  () =>
                    client.me.permitBookPage(id, page),
              ),
            )}
          />
        ) : (
          <span className="muted">No document</span>
        )}
      </span>
    </li>
  );
}

const OWN = ["drivers", "own"];
const useMine = (fresh = false) => {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: OWN,
    refetchOnMount: fresh ? "always" : true,
    refetchInterval: useEvery(),
    queryFn: ({ signal }) => client.drivers.getOwn({ signal }),
  });
};

function Mine() {
  useTitle("License and contact");
  const may = useCan();
  const query = useMine();
  const driver = query.data;
  return (
    <>
      <header className="top">
        <div>
          <h1>{driver?.name ?? "License and contact"}</h1>
          {driver && <p className="muted">{CLASSED[driver.classification]}</p>}
        </div>
        <div className="actions">
          <Views />
          {may("drivers.declare") && !!driver?.editableFields.length && (
            <Link className="button" to="/me/driver/edit">
              <Glyph>Edit contact details</Glyph>
            </Link>
          )}
        </div>
      </header>
      <Reading query={query} what="Your record">
        {driver && (
          <>
            <section className="card">
              <h2>Contact</h2>
              <Reach driver={driver} />
            </section>
            <AboutDriver driver={driver} own />
          </>
        )}
      </Reading>
    </>
  );
}

function EditMine() {
  useTitle("Edit contact details");
  // Read afresh, so that the form starts from what is so now.
  const query = useMine(true);
  return (
    <Reading query={query} what="Your record">
      {query.data && (query.isFetchedAfterMount || query.error) && <MineForm driver={query.data} />}
    </Reading>
  );
}

function MineForm({ driver: given }: { driver: OwnDriver }) {
  const [driver] = useState(given);
  const { client } = useInstall().session;
  const online = useOnline();
  const go = useNavigate();
  const [groups] = useState(() => ownGroups(driver.editableFields));
  const boxes = groups.flatMap((group) => group.boxes);
  const [was] = useState(() => draftOf(boxes, driver));
  const [now, setNow] = useState<Draft>(() => withStarts(was));
  const [guard] = useState(() => openedOn("record"));
  const save = useSaveAbout(["drivers"], async (body: Record<string, unknown>, idempotencyKey) => {
    await guard(idempotencyKey, async () =>
      clashes(changes(boxes, draftOf(boxes, await client.drivers.getOwn()), was), body),
    );
    return client.drivers.declare(body, { idempotencyKey });
  });
  const send = (e: FormEvent) => {
    e.preventDefault();
    const body = changes(boxes, now, was);
    if (!Object.keys(body).length) return go("/me/driver");
    save.mutate(body, {
      onSuccess: () => {
        say("Contact details saved.");
        go("/me/driver");
      },
    });
  };
  return (
    <>
      <h1>Edit contact details</h1>
      <form className="form" onSubmit={send}>
        <Boxes
          groups={groups}
          now={now}
          set={(name, value) => setNow((all) => ({ ...all, [name]: value }))}
        />
        {save.error && (
          <p className="problem" role="alert">
            {save.error.message}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button" disabled={save.isPending || !online}>
            {save.isPending ? "Saving…" : "Save changes"}
          </button>
          <Link className="button quiet" to="/me/driver">
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}
