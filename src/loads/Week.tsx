import { Link } from "react-router";
import { addDays, dayName, dayOf, midnight } from "../time.js";
import { useNow } from "../trips/queries.js";
import { Reading } from "../ui/Reading.js";
import { useWeek, WeekNav } from "../ui/week.js";
import { type Load, startOf } from "./model.js";
import { useLoadsBetween } from "./queries.js";
import { LoadRows } from "./Rows.js";

/** The day a load starts, on the clock where it starts. */
const startDay = (load: Load): string | undefined => {
  const at = startOf(load);
  return at === undefined ? undefined : dayOf(at, load.stops?.[0]?.timezone);
};

/** Loads by the day they start, a week at a time. */
export function Week() {
  const now = useNow();
  const { first, today, days } = useWeek(now);
  // A day each side, because midnight comes at other times where some loads start.
  const query = useLoadsBetween(midnight(addDays(first, -1)), midnight(addDays(first, 8)), [
    "open",
    "invoiced",
  ]);
  const loads = [...(query.data?.loads ?? [])].sort((a, b) => (startOf(a) ?? 0) - (startOf(b) ?? 0));
  const started = midnight(first);
  const running = loads.filter(
    (load) =>
      (startDay(load) ?? first) < first && !(load.deliveredAt && Date.parse(load.deliveredAt) < started),
  );
  return (
    <>
      <WeekNav path="/loads/week" first={first} today={today} />
      <Reading query={query} what="Loads">
        {query.data?.more && (
          <p className="old">There are more loads in this week than this page can show.</p>
        )}
        {days.map((day) => (
          <LoadRows
            key={day}
            title={day === today ? `Today, ${dayName(day)}` : dayName(day)}
            loads={loads.filter((load) => startDay(load) === day)}
            now={now}
            empty="No load starts on this day."
          />
        ))}
        <LoadRows title="Started before this week" loads={running} now={now} />
        <LoadRows
          title="On a trip this week, with no time booked"
          loads={loads.filter((load) => startDay(load) === undefined)}
          now={now}
        />
        <p className="muted">
          Cancelled loads are left out. <Link to="/loads/all">All loads</Link> has them.
        </p>
      </Reading>
    </>
  );
}
