import { OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { Link, Route, Routes, useParams } from "react-router";
import { NotFound, useInstall, useMe, useTitle } from "../app.js";
import { useLeased } from "../compliance/carriers.js";
import { FileButtons } from "../files/FileButtons.js";
import { History } from "../history/History.js";
import { paper } from "../loads/model.js";
import { sectionsWithPast } from "../sections.js";
import { dayFull, dayOf } from "../time.js";
import { useCan, useHolds, useNow } from "../trips/queries.js";
import { useAsked } from "../ui/asked.js";
import { pagesOf } from "../ui/Documents.js";
import { Fact, FactGroup, FactGroups } from "../ui/Facts.js";
import { Notes } from "../ui/Notes.js";
import { Paged, usePages } from "../ui/Pages.js";
import { Reading } from "../ui/Reading.js";
import { Recorded } from "../ui/Recorded.js";
import { Opens } from "../ui/Sheets.js";
import { type Column, Flag, listed, Table } from "../ui/Table.js";
import { Actions, LinkButton, NewDocument, ShareButton, Unlink, Unshare, useMay } from "./Actions.js";
import {
  type About,
  aboutOf,
  type Document,
  inBooks,
  isLoose,
  onTrips,
  pathOf,
  recordSays,
  titleOf,
  typesFor,
} from "./model.js";

/** A record leads to its page where this person has one. */
function Named({ record }: { record: About }) {
  const me = useMe();
  const words = recordSays(record);
  const path = pathOf(record);
  const theirs = path && sectionsWithPast(me).some(({ id }) => path.startsWith(`/${id}/`));
  return theirs ? <Link to={path}>{words}</Link> : words;
}

/** As many records as a row names before it only counts them. */
const NAMED = 3;

function useColumns(): Column<Document>[] {
  const { client } = useInstall().session;
  const mayRead = useCan()("documents.pageContent");
  const today = dayOf(useNow());
  return [
    {
      name: "Document",
      sort: "title",
      cell: (document) => (
        <>
          <Link to={`/documents/${document.id}`}>{titleOf(document)}</Link>
          {document.expired && !document.archivedAt && <Flag>Expired</Flag>}
        </>
      ),
    },
    { name: "Type", sort: "type", cell: ({ type }) => paper(type) },
    {
      name: "Linked to",
      cell: (document) => {
        const about = aboutOf(document);
        const more = Math.max(0, about.length - NAMED) + (document.aboutHidden ?? 0);
        if (isLoose(document)) return <span className="muted">Nothing</span>;
        if (!about.length) return more > 0 && "Other records";
        return (
          <>
            {listed(about.slice(0, NAMED).map((one) => <Named key={`${one.kind} ${one.id}`} record={one} />))}
            {more > 0 && ` +${more}`}
          </>
        );
      },
    },
    { name: "Shared with", cell: ({ audience }) => audience.map(recordSays).join(", ") },
    { name: "Expires", sort: "expiresOn", cell: ({ expiresOn }) => expiresOn && dayFull(expiresOn, today) },
    {
      name: "Added",
      sort: "createdAt",
      cell: ({ createdAt, uploadedByName }) => (
        <>
          <Recorded at={createdAt} />
          {uploadedByName && <span className="muted"> {uploadedByName}</span>}
        </>
      ),
    },
    {
      name: "File",
      acts: true,
      cell: (document) =>
        mayRead && document.pages.length > 0 && <Files client={client} document={document} />,
    },
  ];
}

function Files({ client, document }: { client: Parameters<typeof pagesOf>[0]; document: Document }) {
  const title = titleOf(document);
  return (
    <span className="files">
      <FileButtons title={title} about={`of ${title}`} parts={pagesOf(client, document, title)} />
    </span>
  );
}

function List() {
  const { client } = useInstall().session;
  const holds = useHolds();
  const types = typesFor(holds("rates:read"), useLeased());
  const { params, q, set, box } = useAsked();
  const show = params.get("show") ?? "";
  const type = params.get("type") ?? "";
  useTitle("Documents");
  const documents = usePages<Document>({
    queryKey: ["documents", "all", show, type, q],
    sorts: ["title", "type", "expiresOn", "createdAt"],
    usual: "-createdAt",
    read: (paging, options) =>
      client.documents.list(
        {
          ...(show === "archived" ? { archived: "true" } : {}),
          ...(show === "unlinked" ? { linked: "false" } : {}),
          ...(show === "shared" ? { shared: "true" } : {}),
          ...(type ? { type } : {}),
          ...(q ? { q } : {}),
          ...paging,
        } as Parameters<typeof client.documents.list>[0],
        options,
      ),
  });
  const columns = useColumns();
  // A server that can't sort these can't tell which are linked either, and would answer with all of them.
  const tells = documents.sorting !== undefined;
  const older = !tells && documents.query.data !== undefined;
  const refused = older && (show === "unlinked" || show === "shared");
  return (
    <>
      <header className="top">
        <h1>Documents</h1>
        {holds("blobs:write") && (
          <div className="actions">
            <Opens main sheet={(close) => <NewDocument close={close} />}>
              New document
            </Opens>
          </div>
        )}
      </header>
      <search className="filters">
        <label className="field">
          Search
          <input
            type="search"
            maxLength={200}
            placeholder={older ? "Title" : "Title, file, notes or tag"}
            {...box}
          />
        </label>
        <label className="field">
          Type
          <select value={type} onChange={(e) => set("type", e.target.value)}>
            <option value="">All</option>
            {types.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Show
          <select value={show} onChange={(e) => set("show", e.target.value)}>
            <option value="">Active</option>
            {(!older || show === "unlinked") && <option value="unlinked">Not linked</option>}
            {(!older || show === "shared") && <option value="shared">Shared with drivers</option>}
            <option value="archived">Archived</option>
          </select>
        </label>
      </search>
      {refused ? (
        <p className="problem" role="alert">
          The server is too old for this list. Update it first.
        </p>
      ) : (
        <Paged list={documents} what="Documents">
          <Table
            title="Documents"
            columns={columns}
            rows={documents.rows}
            sorting={documents.sorting}
            empty="No documents found."
          />
        </Paged>
      )}
    </>
  );
}

function Page() {
  const { client } = useInstall().session;
  const { id = "" } = useParams();
  const query = useQuery({
    queryKey: ["documents", "one", id],
    queryFn: (): Promise<Document> => client.documents.get(id),
  });
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/documents">Documents</Link>
      </p>
      <Reading query={query} what="Document">
        {query.data && <Detail document={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ document }: { document: Document }) {
  const { client } = useInstall().session;
  const mayRead = useCan()("documents.pageContent");
  const mayChange = useMay(document);
  const now = useNow();
  const title = titleOf(document);
  const { audience, aboutHidden = 0, pages } = document;
  const about = aboutOf(document);
  useTitle(title);
  return (
    <>
      <header className="top">
        <h1>{title}</h1>
        <div className="actions">
          {mayRead && pages.length > 0 && (
            <FileButtons title={title} parts={pagesOf(client, document, title)} />
          )}
          <Actions document={document} />
        </div>
      </header>
      {document.archivedAt && (
        <p className="old">
          Archived <Recorded at={document.archivedAt} />
        </p>
      )}
      <div className="trip">
        <div>
          <section className="card list">
            <h2>Linked to</h2>
            {!about.length && !aboutHidden && (
              <p className="muted">
                {isLoose(document) ? "Nothing" : "No links. A bill or payment may use it."}
              </p>
            )}
            <ul>
              {about.map((one) => (
                <li key={`${one.kind} ${one.id}`} className="split">
                  <span>
                    <Named record={one} />
                  </span>
                  {mayChange && <Unlink document={document} from={one} name={recordSays(one)} />}
                </li>
              ))}
            </ul>
            {aboutHidden > 0 && (
              <p className="muted">
                {aboutHidden} {about.length ? "more" : ""} you don't have access to
              </p>
            )}
            {mayChange && (
              <div className="actions">
                <LinkButton document={document} />
              </div>
            )}
          </section>
          <section className="card list">
            <h2>Shared with drivers</h2>
            {!audience.length && (
              <p className="muted">
                {onTrips(document)
                  ? "Only drivers on its trips"
                  : inBooks(document)
                    ? "Only drivers of trucks on its lease"
                    : "Not shared"}
              </p>
            )}
            <ul>
              {audience.map((one) => (
                <li key={`${one.kind} ${"id" in one ? one.id : ""}`} className="split">
                  <span>{recordSays(one)}</span>
                  {mayChange && <Unshare document={document} who={one} name={recordSays(one)} />}
                </li>
              ))}
            </ul>
            {mayChange && (
              <div className="actions">
                <ShareButton document={document} />
              </div>
            )}
          </section>
          <History kind="document" id={document.id} />
        </div>
        <div>
          <section className="card">
            <h2>Details</h2>
            <FactGroups>
              <FactGroup>
                <Fact name="Type">{paper(document.type)}</Fact>
                <Fact name="Expires">
                  {document.expiresOn && (
                    <>
                      {dayFull(document.expiresOn, dayOf(now))}
                      {document.expired && " "}
                      {document.expired && <Flag>Expired</Flag>}
                    </>
                  )}
                </Fact>
                <Fact name="Tags">{document.tags.join(", ")}</Fact>
                <Fact name="Pages">{pages.length}</Fact>
                <Fact name="Added">
                  <Recorded at={document.createdAt} />
                  {document.uploadedByName && ` by ${document.uploadedByName}`}
                </Fact>
              </FactGroup>
            </FactGroups>
            {document.notes && <Notes title="Notes" words={document.notes} />}
          </section>
        </div>
      </div>
    </>
  );
}

export function DocumentsSection() {
  return (
    <Routes>
      <Route index element={<List />} />
      <Route path=":id" element={<Page />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
