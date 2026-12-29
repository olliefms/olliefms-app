import { useFleetClock } from "../expenses/queries.js";
import { addDays } from "../time.js";
import { useBonusPrograms } from "./queries.js";

/** So far back the server lists undecided pay periods. */
const LOOKS_BACK = 100;

/**
 * Pay period bonuses nobody decided yet go by how things are now: another schedule, fleet or plan changes
 * what they come to, and gives drivers who `move` earlier periods they weren't there for. Shown only where a
 * program is paid that way.
 */
export function OpenBonuses({ move = false }: { move?: boolean }) {
  const programs = useBonusPrograms().data ?? [];
  const { today } = useFleetClock();
  const open = programs.some(
    ({ period, status, endsOn }) =>
      period === "pay_period" &&
      status !== "upcoming" &&
      (status === "running" || !endsOn || endsOn >= addDays(today, -LOOKS_BACK)),
  );
  if (!open) return null;
  return (
    <p className="old">
      Approve pay period bonuses first: open ones are worked out again.
      {move && " Afterwards, decline any from before the move."}
    </p>
  );
}
