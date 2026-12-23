import type { Result } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { Recorded } from "../ui/Recorded.js";
import { useCan } from "./queries.js";

type Call = Result<"checkCalls.list">["items"][number];

const CALL: Record<Call["status"], string> = {
  en_route: "En route",
  at_stop: "At the stop",
  delayed: "Delayed",
  issue: "Issue",
  other: "Check call",
};

/** Every check call of a trip, the newest first. */
export function useCheckCalls(tripId: string) {
  const { client } = useInstall().session;
  const allowed = useCan()("checkCalls.list");
  const query = useQuery({
    queryKey: ["check-calls", tripId],
    enabled: allowed,
    queryFn: async ({ signal }) => {
      const all: Call[] = [];
      for await (const call of client.checkCalls.listAll({ tripId, limit: 200 }, { signal })) all.push(call);
      return all.reverse(); // the server gives the oldest first
    },
  });
  return { allowed, query };
}

export function CallList({ calls, now }: { calls: Call[]; now: number }) {
  return (
    <ul className="plain calls">
      {calls.map((call) => (
        <li key={call.id}>
          <strong>{CALL[call.status]}</strong>{" "}
          <span className="muted">
            <Recorded at={call.recordedAt} now={now} />
            {call.delayReason && `, ${call.delayReason.replaceAll("_", " ")}`}
            {call.location && `, ${call.location}`}
          </span>
          {call.notes && <p className="notes">{call.notes}</p>}
        </li>
      ))}
    </ul>
  );
}
