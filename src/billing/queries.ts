import type { Query } from "@olliefms/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useInstall } from "../app.js";
import { useSave } from "../save.js";
import { MINUTE } from "../time.js";
import { useCan } from "../trips/queries.js";
import type { Invoice, Payment } from "./model.js";

/** More than this and the page says that it shows only some. */
const MOST = 1000;
const useEvery = () => (useCan()("events.stream") ? 5 * MINUTE : MINUTE);

/** Every invoice still owed, or one customer's, by the day it is due. */
export function useOwed(customerId?: string) {
  const { client } = useInstall().session;
  const allowed = useCan()("invoices.list");
  return useQuery({
    queryKey: ["invoices", "owed", customerId ?? ""],
    enabled: allowed && customerId !== "",
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const invoices: Invoice[] = [];
      let more = false;
      for (const status of ["issued", "partial"] as const)
        for await (const invoice of client.invoices.listAll(
          { status, limit: 200, ...(customerId ? { customerId } : {}) },
          { signal },
        )) {
          if (invoices.length === MOST) {
            more = true;
            break;
          }
          invoices.push(invoice);
        }
      invoices.sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.invoicedOn.localeCompare(b.invoicedOn));
      return { invoices, more };
    },
  });
}

export function useInvoice(id: string) {
  const { client } = useInstall().session;
  return useQuery({
    queryKey: ["invoices", "one", id],
    refetchInterval: useEvery(),
    queryFn: () => client.invoices.get(id),
  });
}

/** Payments, the newest first. */
export function usePayments(
  filter: Pick<Query<"payments.list">, "receivedFrom" | "receivedTo" | "unapplied" | "q">,
) {
  const { client } = useInstall().session;
  const allowed = useCan()("payments.list");
  return useQuery({
    queryKey: ["payments", "list", filter],
    enabled: allowed,
    refetchInterval: useEvery(),
    queryFn: async ({ signal }) => {
      const payments: Payment[] = [];
      let more = false;
      for await (const payment of client.payments.listAll({ ...filter, limit: 200 }, { signal })) {
        if (payments.length === MOST) {
          more = true;
          break;
        }
        payments.push(payment);
      }
      return { payments: payments.reverse(), more };
    },
  });
}

/** One change about money, and what to read again after it. */
export function useBillingSave<T, R>(change: (input: T, idempotencyKey: string) => Promise<R>) {
  const queries = useQueryClient();
  return useSave(change, () => {
    for (const key of ["invoices", "payments", "loads", "attention", "customers", "receivables"])
      queries.invalidateQueries({ queryKey: [key] });
  });
}
