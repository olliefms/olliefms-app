import type { ReactNode } from "react";
import { ago, MINUTE } from "../time.js";
import { useNow } from "../trips/queries.js";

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
        <Old what={what} at={query.dataUpdatedAt} />
      )}
      {children}
    </>
  );
}

function Old({ what, at }: { what: string; at: number }) {
  return (
    <p className="old" role="status">
      {what} loaded {ago(at, useNow())}. Couldn't refresh.
    </p>
  );
}
