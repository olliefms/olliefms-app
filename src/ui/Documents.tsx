import type { OllieClient, Result } from "@olliefms/sdk";
import { useQueries } from "@tanstack/react-query";
import { useState } from "react";
import { useInstall } from "../app.js";
import { paper } from "../loads/model.js";
import { plain } from "../problem.js";
import { refused } from "../save.js";
import { useCan } from "../trips/queries.js";
import { Glyph } from "./Glyph.js";
import { Recorded } from "./Recorded.js";

type Document = Result<"documents.get">;

/** Opens a page of a paper in a tab of its own, and says what went wrong if it can't. */
export function useOpenPage() {
  const { client } = useInstall().session;
  const [problem, setProblem] = useState("");
  const open = async (id: string, page: number) => {
    setProblem("");
    // Opened before the link is asked for: afterwards the browser takes it for a pop-up.
    const tab = window.open("", "_blank");
    try {
      const { url } = await client.documents.pageLink(id, page);
      if (tab) {
        tab.opener = null;
        tab.location.replace(url);
      } else window.location.assign(url);
    } catch (e) {
      tab?.close();
      setProblem(plain(e, "Couldn't open it."));
    }
  };
  return { open, problem };
}

/** Papers on file, each page opening in a tab of its own. */
export function DocumentList(props: {
  documents: { document: Document; note?: string }[];
  pending?: boolean;
  /** Within a card, under a smaller heading. */
  within?: boolean;
  error?: Error | null | undefined;
}) {
  const { documents, pending = false, error, within = false } = props;
  const { open, problem } = useOpenPage();
  if (within && !documents.length && !error) return null;
  const Heading = within ? "h3" : "h2";
  return (
    <section className={within ? "papers list" : "card list"}>
      <Heading>Documents</Heading>
      {!documents.length && <p className="muted">{pending ? "Loading…" : error ? "" : "None."}</p>}
      {(error || problem) && (
        <p className="problem" role="alert">
          {problem || `Some documents couldn't be loaded. ${error?.message}`}
        </p>
      )}
      <ul>
        {documents.map(({ document, note }) => (
          <li key={document.id}>
            <strong>{document.title ?? paper(document.type)}</strong>
            <p className="muted">
              {document.title && `${paper(document.type)}. `}Added <Recorded at={document.createdAt} />
              {note && `. ${note}`}
            </p>
            <div className="actions">
              {document.pages.map((page) => (
                <button
                  key={page.number}
                  type="button"
                  className="button quiet"
                  onClick={() => open(document.id, page.number)}
                >
                  <Glyph>{document.pages.length === 1 ? "Open" : `Page ${page.number}`}</Glyph>
                  <span className="hidden"> of {document.title ?? paper(document.type)}, in a new tab</span>
                </button>
              ))}
            </div>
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
export function NamedDocuments({ ids }: { ids: string[] }) {
  const { documents, pending, error, allowed } = useNamed(ids);
  return allowed ? (
    <DocumentList documents={documents.map((document) => ({ document }))} pending={pending} error={error} />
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
    if (e instanceof Error && !refused(e))
      return " Connection lost during upload. Check whether the document was added before trying again.";
    return ` The document wasn't saved. Add it again. ${plain(e, "")}`;
  }
}
