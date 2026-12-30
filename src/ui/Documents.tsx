import { OllieApiError, type OllieClient, type Result } from "@olliefms/sdk";
import { useQueries } from "@tanstack/react-query";
import { Link } from "react-router";
import { useInstall, useMe } from "../app.js";
import { FileButtons } from "../files/FileButtons.js";
import { named } from "../files/save.js";
import { paper } from "../loads/model.js";
import { plain } from "../problem.js";
import { refused } from "../save.js";
import { sectionsFor } from "../sections.js";
import { useCan } from "../trips/queries.js";
import { Recorded } from "./Recorded.js";

type Document = Result<"documents.get">;

/** A paper's pages, to look at or save. */
export const pagesOf = (client: OllieClient, document: Document, name: string) =>
  named(
    name,
    document.pages.map(
      ({ number }) =>
        () =>
          client.documents.pageContent(document.id, number),
    ),
  );

/** Papers on file. */
export function DocumentList(props: {
  documents: { document: Document; note?: string }[];
  pending?: boolean;
  /** Within a card, under a smaller heading. */
  within?: boolean;
  /** On a form: a link to the paper's page would close it, and lose what was typed. */
  onForm?: boolean;
  error?: Error | null | undefined;
}) {
  const { documents, pending = false, error, within = false, onForm = false } = props;
  const { client } = useInstall().session;
  const mayRead = useCan()("documents.pageContent");
  // To what else it is linked to, and to put that right.
  const opens = sectionsFor(useMe()).some(({ id }) => id === "documents") && !onForm;
  if (within && !documents.length && !error) return null;
  const Heading = within ? "h3" : "h2";
  return (
    <section className={within ? "papers list" : "card list"}>
      <Heading>Documents</Heading>
      {!documents.length && <p className="muted">{pending ? "Loading…" : error ? "" : "None."}</p>}
      {error && (
        <p className="problem" role="alert">
          Some documents couldn't be loaded. {error.message}
        </p>
      )}
      <ul>
        {documents.map(({ document, note }) => (
          <li key={document.id}>
            <strong>
              {opens ? (
                <Link to={`/documents/${document.id}`}>{document.title ?? paper(document.type)}</Link>
              ) : (
                (document.title ?? paper(document.type))
              )}
            </strong>
            <p className="muted">
              {document.title && `${paper(document.type)}. `}Added <Recorded at={document.createdAt} />
              {note && `. ${note}`}
            </p>
            {document.pages.length > 0 && mayRead && (
              <div className="actions">
                <span className="files">
                  <FileButtons
                    title={document.title ?? paper(document.type)}
                    about={`of ${document.title ?? paper(document.type)}`}
                    parts={pagesOf(client, document, document.title ?? paper(document.type))}
                  />
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Papers read one by one, those archived since left out. */
export function useNamed(ids: string[]) {
  const { client } = useInstall().session;
  const allowed = useCan()("documents.get");
  const read = useQueries({
    queries: ids.map((id) => ({
      queryKey: ["documents", "one", id],
      enabled: allowed,
      queryFn: () => client.documents.get(id),
    })),
    combine: (results) => ({
      documents: results.flatMap(({ data }) => (data && !data.archivedAt ? [data] : [])),
      pending: results.some((r) => r.isPending),
      error: results.find((r) => r.error && !r.data)?.error,
    }),
  });
  return { ...read, allowed };
}
/** The papers a record names one by one. */
export function NamedDocuments({ ids, onForm = false }: { ids: string[]; onForm?: boolean }) {
  const { documents, pending, error, allowed } = useNamed(ids);
  return allowed ? (
    <DocumentList
      documents={documents.map((document) => ({ document }))}
      pending={pending}
      error={error}
      onForm={onForm}
    />
  ) : null;
}

/** Chooses a paper's pages: one PDF, or pictures. */
export function ScanBox(props: { label: string; required?: boolean; onChange: (files: File[]) => void }) {
  return (
    <label className="field">
      {props.label}
      <input
        type="file"
        required={props.required}
        multiple
        accept="application/pdf,image/*"
        onChange={(e) => props.onChange([...(e.target.files ?? [])])}
      />
    </label>
  );
}

type Metadata = Parameters<OllieClient["documents"]["create"]>[0]["metadata"];

/** Files can't be compared as they are, and a request's key goes by what was asked. */
export const fileNames = (files: File[]) => files.map((f) => `${f.name} ${f.size} ${f.lastModified}`);

/**
 * Files a paper about a record that is saved already. What went wrong is told, not thrown: the
 * change it came with stands.
 */
export async function fileScan(client: OllieClient, metadata: Metadata, pages: File[], key: string) {
  if (!pages.length) return "";
  try {
    await client.documents.create({ metadata, pages }, { idempotencyKey: `${key}-scan` });
    return "";
  } catch (e) {
    // Too many at once is an answer too: nothing was saved.
    const busy = e instanceof OllieApiError && e.status === 429;
    if (e instanceof Error && !busy && !refused(e))
      return " Connection lost during upload. Check for the document before trying again.";
    return ` The document wasn't saved. Add it again. ${plain(e, "")}`;
  }
}
