import { Link, useSearchParams } from "react-router";
import { addDays, dayOf } from "../time.js";

// Far-off years are typing mistakes, and the calendar ends somewhere.
const DAY_FORMAT = /^20\d{2}-\d{2}-\d{2}$/;

/** The seven days a week page shows: from the day in the address, else from today. */
export function useWeek(now: number) {
  const [params] = useSearchParams();
  const today = dayOf(now);
  const asked = params.get("from") ?? "";
  const first = DAY_FORMAT.test(asked) && !Number.isNaN(Date.parse(asked)) ? asked : today;
  return { today, first, days: Array.from({ length: 7 }, (_, i) => addDays(first, i)) };
}

export const WeekNav = ({ path, first, today }: { path: string; first: string; today: string }) => (
  <nav className="actions" aria-label="Which week">
    <Link className="button quiet" to={`${path}?from=${addDays(first, -7)}`}>
      Earlier
    </Link>
    {first !== today && (
      <Link className="button quiet" to={path}>
        Today
      </Link>
    )}
    <Link className="button quiet" to={`${path}?from=${addDays(first, 7)}`}>
      Later
    </Link>
  </nav>
);
