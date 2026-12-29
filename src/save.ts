import { OllieApiError } from "@olliefms/sdk";
import { type UseMutationResult, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

/** Whether trying again unchanged could still be the same request, or this one was turned down. */
export const refused = (e: Error) =>
  e instanceof Outdated ||
  (e instanceof OllieApiError &&
    e.status < 500 &&
    ![408, 425, 429].includes(e.status) &&
    e.code !== "idempotency-in-progress");

/** Not sent at all, because it went by what is no longer so. */
export class Outdated extends Error {}

/**
 * A request's key, kept while the same thing is asked for again after a lost answer. The server
 * goes by the key alone, so anything changed since then needs a new one.
 */
export function requestKeys() {
  let last: { asked: string; key: string } | undefined;
  return {
    for(input: unknown): string {
      const asked = JSON.stringify(input);
      if (last?.asked !== asked) last = { asked, key: crypto.randomUUID() };
      return last.key;
    },
    done(e?: Error) {
      if (!e || refused(e)) last = undefined;
    },
  };
}

/** One change, sent once however often it has to be asked for, and what to read again after it. */
export function useSave<T, R>(
  change: (input: T, idempotencyKey: string) => Promise<R>,
  after: (result: R) => void,
) {
  const [keys] = useState(requestKeys);
  return useMutation({
    networkMode: "always",
    mutationFn: (input: T) => change(input, keys.for(input)),
    onSuccess: (result) => {
      keys.done();
      after(result);
    },
    onError: (e) => keys.done(e),
  });
}

/**
 * What was sent, held as it was until its answer is known: after a lost answer, only the very same
 * request again is sure not to do the thing twice.
 */
export function useHeld<T, R>(save: UseMutationResult<R, Error, T>) {
  const [sent, setSent] = useState<{ body: T }>();
  return {
    held: !!sent,
    problem:
      sent && save.error
        ? `${save.error instanceof OllieApiError ? save.error.message : "No response."} It may already be saved. Try again here: it won't be duplicated. If you close this, check the list first.`
        : save.error?.message,
    send: (body: T, onSuccess: (result: R) => void) => {
      const now = sent ?? { body };
      setSent(now);
      save.mutate(now.body, {
        onSuccess,
        onError: (e) => {
          if (refused(e)) setSent(undefined);
        },
      });
    },
  };
}

/** One change, and the reads to do again after it, or after it was refused: then it went by what was old. */
export function useSaveAbout<T, R>(
  reads: string[],
  change: (input: T, idempotencyKey: string) => Promise<R>,
) {
  const queries = useQueryClient();
  const read = () => {
    for (const key of reads) queries.invalidateQueries({ queryKey: [key] });
  };
  return useSave(async (input: T, idempotencyKey) => {
    try {
      return await change(input, idempotencyKey);
    } catch (e) {
      read();
      throw e;
    }
  }, read);
}

/**
 * Refuses to write over what others changed since a form was opened. Asking again with the same
 * key after a lost answer isn't checked: the change it would find can be this form's own.
 */
export function openedOn(what: string) {
  let sent: string | undefined;
  return async (idempotencyKey: string, changed: () => Promise<boolean>) => {
    if (sent !== idempotencyKey && (await changed()))
      throw new Outdated(`Someone else changed this ${what}. Not saved. Reopen it to see the changes.`);
    sent = idempotencyKey;
  };
}
