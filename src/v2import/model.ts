import type { Schema } from "@olliefms/sdk";
import type { Me } from "../auth/session.js";
import { can } from "../features/model.js";
import { dayFull } from "../time.js";

export type State = Schema<"V2ImportState">;
export type Run = Schema<"V2ImportRun">;
export type Options = Schema<"V2ImportOptions">;
export type Report = Schema<"V2ImportReport">;
type Issue = Report["issues"][number];

export const seesImport = (me: Me) => can(me, "v2Import.get");

/** An administrator whose sign-in is from before the import, on a server that has it. */
export const importNeedsSignIn = (me: Me, offered: readonly string[] | undefined) =>
  !seesImport(me) && can(me, "brand.update") && !!offered?.includes(`${me.scopePrefix}company:import`);

export const going = ({ status }: Pick<Run, "status">) => status === "queued" || status === "running";

export const runName = ({ kind }: Pick<Run, "kind">) => (kind === "trial" ? "Trial run" : "Import");
export const STATUS: Record<Run["status"], string> = {
  queued: "Waiting to start",
  running: "Running",
  succeeded: "Done",
  failed: "Failed",
};

/** Why a run failed, where the server's words are for its command line. */
const WHY: Record<string, string> = {
  "already-imported":
    "This company already has an import. Start a trial run with “Replace the earlier import” selected.",
  "pay-from-needed": "Choose which driver pay is still owed, then start another trial run.",
};
export function failureSays({ failure }: Pick<Run, "failure">): string {
  if (!failure) return "";
  if (failure.reason === "changed-since-import") {
    const what = /\(([^)]*)\)/.exec(failure.detail)?.[1];
    return `Imported records were changed since${what ? ` (${what})` : ""}. To import anyway, start a trial run with “Discard changes made since” selected.`;
  }
  const { detail } = failure;
  return WHY[failure.reason] ?? `${detail.charAt(0).toUpperCase()}${detail.slice(1).replace(/\.?$/, ".")}`;
}

export const paySays = (payFrom: string | null | undefined, today: string): string =>
  !payFrom
    ? "Not chosen"
    : payFrom === "none"
      ? "None still owed"
      : payFrom === "all"
        ? "All still owed"
        : `Still owed from ${dayFull(payFrom, today)}`;

/** Why a trial run that worked can't be imported as it is, as far as can be told before asking. */
export function blockedBy(run: Run, state: State): string | undefined {
  if (!run.options.payFrom && run.summary?.unsettled.count)
    return "First choose which driver pay is still owed, in another trial run.";
  if (state.runs.some(going)) return "Another run is in progress.";
  if (
    state.runs.some(
      ({ kind, status, createdAt }) =>
        kind === "import" && status === "succeeded" && createdAt > run.createdAt,
    )
  )
    return "Records were imported after this trial run. Start another one.";
  if (!state.upload) return "The export was deleted. Send it again.";
  if (!state.upload.complete) return "The export isn't complete. Send the rest.";
  if (state.upload.startedAt > run.createdAt)
    return "Another export was sent after this trial run. Start another one.";
  return undefined;
}

/** "Similar customers" */
export const codeSays = (code: string) => {
  const words = code.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The report's remarks of one kind, together by what they are about. */
export function remarks(issues: Issue[], severity: Issue["severity"]): [code: string, items: Issue[]][] {
  const groups = new Map<string, Issue[]>();
  for (const issue of issues)
    if (issue.severity === severity) {
      const group = groups.get(issue.code);
      if (group) group.push(issue);
      else groups.set(issue.code, [issue]);
    }
  return [...groups];
}

/** How the export tool is told to send what it wrote. The trial run is started in the app. */
export const sendCommand = (server: string) =>
  `npm start -- send ~/v2-export --to ${new URL(server).origin} --no-trial`;

/** What was joined, without half-filled lines, and with the last word on a name written twice. */
export function joinsOf(lines: readonly { from: string; to: string }[]): NonNullable<Options["customerMap"]> {
  const joined = new Map<string, { from: string; to: string }>();
  for (const { from, to } of lines) {
    const [was, now] = [from.trim(), to.trim().replace(/\s+/g, " ")];
    if (was && now) joined.set(sameName(was), { from: was, to: now });
  }
  return [...joined.values()];
}

/** v2's names are told apart as the server does: not by capitals or spaces. */
const sameName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** The names v2 itself has, as far as a run's report tells: what it joined goes by the new name there. */
export function v2Names(run: Pick<Run, "options">, report: Pick<Report, "customers">): string[] {
  const joins = run.options.customerMap ?? [];
  const made = new Set(joins.map(({ to }) => sameName(to)));
  const kept = report.customers.map(({ name }) => name).filter((name) => !made.has(sameName(name)));
  return [...kept, ...joins.map(({ from }) => from)].sort((a, b) => a.localeCompare(b));
}

type Unpaid = Report["unsettled"][number];

/** Whether driver pay v2 never marked as paid is still owed after an import, by the choice made. */
export const owed = ({ on }: Pick<Unpaid, "on">, payFrom: string) =>
  payFrom === "all" || (payFrom !== "none" && on >= payFrom);

/** v2's tables that weren't exported because the tool doesn't know them. Only the report's text names them. */
export const unknownTables = ({ text }: Pick<Report, "text">) =>
  /^v2 tables this tool does not know, not exported: (.+)$/m.exec(text)?.[1];

/** What somebody has to know before they import what a trial run showed. */
export const importWarning = ({ options: { replace, discardChanges } }: Pick<Run, "options">) =>
  [
    replace && "The earlier import is taken out first.",
    replace &&
      discardChanges &&
      "Everything changed in its records since is lost, including changes made after this trial run.",
    "This can't be undone. It can only be replaced by another import, and only until new records are added here.",
    "Nobody is notified.",
  ]
    .filter(Boolean)
    .join(" ");
