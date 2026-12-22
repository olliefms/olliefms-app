import type { ReactNode } from "react";
import { MINUTE, when } from "../time.js";

interface Read {
  data: unknown;
  error: Error | null;
  dataUpdatedAt: number;
  refetch: () => unknown;
}

/** What a page shows while it reads, when it can't, and when what it has is old. */
export function Reading({ query, what, children }: { query: Read; what: string; children: ReactNode }) {
  if (query.data === undefined)
    return query.error ? (
      <div className="problem" role="alert">
        <p>
          {what} can't be shown. {query.error.message}
        </p>
        <button type="button" className="button quiet" onClick={() => query.refetch()}>
          Try again
        </button>
      </div>
    ) : (
      <p className="muted" role="status">
        Reading {what.toLowerCase()}…
      </p>
    );
  return (
    <>
      {query.error && Date.now() - query.dataUpdatedAt > MINUTE && (
        <p className="old" role="status">
          {what} as of {when(query.dataUpdatedAt)}. Newer ones can't be read right now.
        </p>
      )}
      {children}
    </>
  );
}
