import { useBonusPrograms } from "./queries.js";

/**
 * Pay period bonuses nobody decided yet go by how things are now: another schedule, fleet or plan changes
 * what they come to. Shown only where a program is paid that way.
 */
export function OpenBonuses() {
  const programs = useBonusPrograms().data ?? [];
  if (!programs.some(({ period, status }) => period === "pay_period" && status !== "upcoming")) return null;
  return <p className="old">Approve pay period bonuses first: open ones are worked out again.</p>;
}
