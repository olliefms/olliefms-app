import { OllieApiError, type OllieClient, type Query } from "@olliefms/sdk";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useInstall } from "../app.js";
import { useSaveAbout } from "../save.js";
import { MINUTE } from "../time.js";
import { useCan, useEvery } from "../trips/queries.js";
import type { Account, Bill } from "./model.js";

/** More than this and the page says that it shows only some. */
export const MOST = 500;

/** Reads a list to its end, or to as many as a page shows. */
async function upTo<T>(items: AsyncIterable<T>, most = MOST): Promise<{ items: T[]; more: boolean }> {
  const all: T[] = [];
  for await (const item of items) {
    if (all.length === most) return { items: all, more: true };
    all.push(item);
  }
  return { items: all, more: false };
}

/** One of the section's reads. Everything here follows the same records, so all of it is read again together. */
function useRead<T>(
  key: unknown[],
  read: (client: OllieClient, signal: AbortSignal) => Promise<T>,
  more: { enabled?: boolean; keep?: boolean; fresh?: boolean; every?: number } = {},
) {
  const { client } = useInstall().session;
  const every = useEvery();
  return useQuery({
    queryKey: ["accounting", ...key],
    enabled: more.enabled ?? true,
    ...(more.keep ? { placeholderData: keepPreviousData } : {}),
    refetchOnMount: more.fresh ? "always" : true,
    refetchInterval: more.every ?? every,
    queryFn: ({ signal }) => read(client, signal),
  });
}

/** The books, or null until somebody opens them. */
export function useBooks(fresh = false) {
  const { client } = useInstall().session;
  const every = useEvery();
  return useQuery({
    queryKey: ["accounting", "books"],
    refetchOnMount: fresh ? "always" : true,
    // The first posting can go on for a while after they are opened.
    refetchInterval: (query) => (query.state.data?.posting.waiting ? MINUTE / 6 : every),
    queryFn: () =>
      client.accounting.getBooks().catch((e: unknown) => {
        if (e instanceof OllieApiError && e.code === "books-not-open") return null;
        throw e;
      }),
  });
}

export const useAccounts = (fresh = false) =>
  useRead(["accounts"], async (client) => (await client.accounting.listAccounts({ archived: "any" })).items, {
    fresh,
  });
export function useAccountNames(): Map<string, string> {
  const { data } = useAccounts();
  return useMemo(
    () => new Map((data ?? []).map(({ id, number, name }: Account) => [id, `${number} ${name}`])),
    [data],
  );
}
export const useRules = () =>
  useRead(["rules"], async (client) => (await client.accounting.listRules()).items);
export const useCloses = () =>
  useRead(["closes"], async (client) => (await client.accounting.listCloses()).items);
export const useChecklist = (enabled = true) =>
  useRead(["checklist"], (client) => client.accounting.closeChecklist({}), { enabled });
export const useExports = () =>
  useRead(["exports"], (client, signal) =>
    upTo(client.accounting.listExportsAll({ limit: 100 }, { signal })),
  );

export type Journal = Pick<
  Query<"accounting.listEntries">,
  "from" | "to" | "kind" | "accountId" | "q" | "late"
>;
export const useEntries = (asked: Journal) =>
  useRead(["entries", asked], (client, signal) =>
    upTo(client.accounting.listEntriesAll({ ...asked, limit: 100 }, { signal }), 200),
  );
export const useEntry = (id: string) => useRead(["entry", id], (client) => client.accounting.getEntry(id));

export const useLedger = (
  id: string,
  asked: { from: string; to: string; basis?: "accrual" | "cash" },
  enabled = true,
) =>
  useRead(
    ["ledger", id, asked],
    async (client, signal) => {
      const first = await client.accounting.accountLedger(id, { ...asked, limit: 200 }, { signal });
      const items = [...first.items];
      let { nextCursor } = first;
      while (nextCursor && items.length < MOST) {
        const page = await client.accounting.accountLedger(
          id,
          { ...asked, limit: 200, cursor: nextCursor },
          { signal },
        );
        items.push(...page.items);
        nextCursor = page.nextCursor;
      }
      return { ...first, items, more: !!nextCursor };
    },
    { enabled, keep: true },
  );

// ---- vendors, bills and payments ----

export const useVendors = (q: string, archived: "false" | "true") =>
  useRead(
    ["vendors", q, archived],
    (client, signal) =>
      upTo(client.accounting.listVendorsAll({ archived, limit: 200, ...(q ? { q } : {}) }, { signal })),
    { keep: true },
  );
export const useVendor = (id: string, fresh = false, enabled = true) =>
  useRead(["vendor", id], (client) => client.accounting.getVendor(id), { fresh, enabled });

const OPEN = ["open", "partial"] as const;
/** Every bill with something left to pay, the first due first. */
export const useOpenBills = (vendorId = "", fresh = false, enabled = true) =>
  useRead(
    ["bills", "open", vendorId],
    async (client, signal) => {
      const lists = await Promise.all(
        OPEN.map((status) =>
          upTo(
            client.accounting.listBillsAll(
              { status, limit: 200, ...(vendorId ? { vendorId } : {}) },
              { signal },
            ),
            // The server gives the newest first, and the oldest are the ones to pay.
            2_000,
          ),
        ),
      );
      // A bill paid in part between the two reads is in both.
      const bills = new Map<string, Bill>(lists.flatMap(({ items }) => items.map((bill) => [bill.id, bill])));
      return {
        items: [...bills.values()].sort((a, b) => a.dueOn.localeCompare(b.dueOn)),
        more: lists.some(({ more }) => more),
      };
    },
    { fresh, enabled },
  );
export type BillFilter = Pick<Query<"accounting.listBills">, "status" | "vendorId" | "q" | "from" | "to">;
/** Bills by number or note, and by the name of who sent them, which the server looks for among vendors. */
export const useBills = (asked: BillFilter) =>
  useRead(["bills", "list", asked], async (client, signal) => {
    const read = (filter: BillFilter) =>
      upTo(client.accounting.listBillsAll({ ...filter, limit: 200 }, { signal }));
    const { q, ...others } = asked;
    if (!q) return read(asked);
    const named = await Promise.all(
      (["false", "true"] as const).map((archived) =>
        client.accounting.listVendors({ q, archived, limit: 10 }, { signal }),
      ),
    );
    const lists = await Promise.all([
      read(asked),
      ...named.flatMap(({ items }) => items.map(({ id }) => read({ ...others, vendorId: id }))),
    ]);
    const bills = new Map(lists.flatMap(({ items }) => items.map((bill) => [bill.id, bill] as const)));
    return {
      items: [...bills.values()].sort((a, b) => b.billedOn.localeCompare(a.billedOn)),
      more: lists.some(({ more }) => more) || named.some(({ nextCursor }) => nextCursor),
    };
  });
export const useBill = (id: string, fresh = false, enabled = true) =>
  useRead(["bill", id], (client) => client.accounting.getBill(id), { fresh, enabled });
export const useBillPayments = (vendorId = "", enabled = true) =>
  useRead(
    ["bill-payments", vendorId],
    (client, signal) =>
      upTo(
        client.accounting.listBillPaymentsAll({ limit: 200, ...(vendorId ? { vendorId } : {}) }, { signal }),
        vendorId ? MOST : 200,
      ),
    { enabled },
  );
export const useBillPayment = (id: string) =>
  useRead(["bill-payment", id], (client) => client.accounting.getBillPayment(id));
/** What the company paid for that is on no bill yet, by part of the vendor's name. */
export const useUnbilled = (vendor: string, enabled: boolean) =>
  useRead(
    ["unbilled", vendor],
    (client, signal) =>
      upTo(
        client.accounting.listUnbilledExpensesAll({ limit: 200, ...(vendor ? { vendor } : {}) }, { signal }),
      ),
    { enabled, keep: true },
  );

// ---- bank ----

export const useBankAccounts = () =>
  useRead(
    ["bank", "accounts"],
    async (client) => (await client.accounting.listBankAccounts({ archived: "any" })).items,
  );
export const useWorksheet = (id: string, through: string, enabled = true) =>
  useRead(["bank", "worksheet", id, through], (client) => client.accounting.bankWorksheet(id, { through }), {
    enabled: enabled && !!through,
  });
/** A page of open lines with what each most likely is, the oldest first. */
export const useSuggestions = (id: string, cursor: string) =>
  useRead(["bank", "suggestions", id, cursor], (client) =>
    client.accounting.suggestBankMatches(id, { limit: SUGGESTED, ...(cursor ? { cursor } : {}) }),
  );
export const SUGGESTED = 50;
export type LineFilter = Pick<Query<"accounting.listBankLines">, "status" | "q" | "from" | "to">;
export const useBankLines = (id: string, asked: LineFilter, enabled = true) =>
  useRead(
    ["bank", "lines", id, asked],
    (client, signal) => upTo(client.accounting.listBankLinesAll(id, { ...asked, limit: 200 }, { signal })),
    { enabled },
  );
export const useImports = (id: string) =>
  useRead(["bank", "imports", id], (client) => client.accounting.listBankImports(id, { limit: 20 }));
export const useByHand = (id: string) =>
  useRead(["bank", "by-hand", id], (client, signal) =>
    upTo(client.accounting.listBankMatchesAll(id, { byHand: "true", limit: 200 }, { signal })),
  );
export const useReconciliations = (id: string) =>
  useRead(
    ["bank", "reconciliations", id],
    async (client) => (await client.accounting.listBankReconciliations(id)).items,
  );
export const useReconciliation = (id: string) =>
  useRead(["bank", "reconciliation", id], (client) => client.accounting.getBankReconciliation(id));

// ---- reports ----

export type Asked = { from: string; to: string; basis?: "accrual" | "cash" };
export const useProfit = (
  asked: Asked & { groupBy?: Query<"accounting.profitAndLoss">["groupBy"] },
  enabled = true,
) => useRead(["profit", asked], (client) => client.accounting.profitAndLoss(asked), { enabled });
type AsOf = { asOf: string; basis?: "accrual" | "cash" };
export const useBalanceSheet = (asked: AsOf) =>
  useRead(["balance-sheet", asked], (client) => client.accounting.balanceSheet(asked));
export const useTrialBalance = (asked: AsOf) =>
  useRead(["trial-balance", asked], (client) => client.accounting.trialBalance(asked));
export const useAging = (asOf: string) =>
  useRead(["aging", asOf], (client) => client.accounting.payablesAging({ asOf }));
export const use1099 = (year: number) =>
  useRead(["1099", year], (client) => client.accounting.totals1099({ year }));
export const useChecks = (asOf: string) =>
  useRead(["checks", asOf], (client) => client.accounting.checks({ asOf }));

/** What says something else once the books changed. A bill holds the expenses on it as they are. */
export const READS = ["accounting", "expenses", "attention"];
export const useBooksSave = <T, R>(change: (input: T, idempotencyKey: string) => Promise<R>, reads = READS) =>
  useSaveAbout(reads, change);
export const useWritesBooks = (): boolean => useCan()("accounting.createEntry");
