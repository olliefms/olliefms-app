import { can } from "@olliefms/sdk";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useInstall } from "./app.js";
import type { Me } from "./auth/session.js";

// The server allows a person a handful of open streams, so one tab holds one and tells the rest.

interface Change {
  id: number;
  kind: string;
  entity: string;
  trip?: string;
}

/** What to read again after a change, by the kind of record it was to. */
const READS: Record<string, string[]> = {
  trip: ["trips"],
  load: ["trips"],
  check_call: ["trips", "check-calls"],
  driver_hours: ["hours"],
  driver: ["trips", "drivers"],
  truck: ["trips", "trucks"],
};

/** Gathers changes, so that a busy minute costs one read and not one for each change. */
export function gather(queries: Pick<QueryClient, "invalidateQueries">, soon = 500, atMostEvery = 5_000) {
  let waiting: ReturnType<typeof setTimeout> | undefined;
  let last = 0;
  const keys = new Map<string, string[]>();
  const flush = () => {
    waiting = undefined;
    last = Date.now();
    for (const queryKey of keys.values()) queries.invalidateQueries({ queryKey });
    keys.clear();
  };
  return {
    add(change: Change) {
      const reads = (READS[change.kind] ?? []).map((key) => [key]);
      // A plan is worked out on request, so only the trips that changed are planned again.
      if (change.kind === "trip") reads.push(["plans", change.entity]);
      if (change.trip) reads.push(["plans", change.trip]);
      if (change.kind === "driver_hours") reads.push(["plans"]);
      for (const key of reads) keys.set(key.join("/"), key);
      if (keys.size && waiting === undefined)
        waiting = setTimeout(flush, Math.max(soon, last + atMostEvery - Date.now()));
    },
    stop: () => clearTimeout(waiting),
  };
}

/** Keeps what is on screen up to date with what others change, for whoever may read the journal. */
export function useLive(me: Me) {
  const { session, config } = useInstall();
  const queries = useQueryClient();
  const allowed = can(me, "events.stream");
  useEffect(() => {
    if (!allowed) return;
    const name = `olliefms.live:${config.clientId}@${config.server}:${me.id}`;
    const stopped = new AbortController();
    const channel = new BroadcastChannel(name);
    const gathered = gather(queries);
    let last: number | undefined;
    const take = (change: Change) => {
      last = change.id;
      gathered.add(change);
    };
    channel.onmessage = (e: MessageEvent<Change>) => take(e.data);
    const hold = async () => {
      const events = session.client.events.stream(
        {},
        { signal: stopped.signal, ...(last === undefined ? {} : { lastEventId: last }) },
      );
      for await (const event of events) {
        const trip = event.payload.tripId;
        const change: Change = {
          id: event.id,
          kind: event.entityKind,
          entity: event.entityId,
          ...(typeof trip === "string" ? { trip } : {}),
        };
        take(change);
        channel.postMessage(change);
      }
    };
    // Whichever tab holds the lock listens; when it closes, the next one takes over from the last change.
    // A stream the server refuses ends here: the pages still read again on their own timers.
    (navigator.locks ? navigator.locks.request(name, { signal: stopped.signal }, hold) : hold()).catch(
      () => {},
    );
    return () => {
      stopped.abort();
      gathered.stop();
      channel.close();
    };
  }, [allowed, session, config, me.id, queries]);
}
