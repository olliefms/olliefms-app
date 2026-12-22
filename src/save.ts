import { OllieApiError } from "@olliefms/sdk";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

/** Whether trying again unchanged could still be the same request, or this one was turned down. */
const refused = (e: Error) =>
  e instanceof OllieApiError &&
  e.status < 500 &&
  ![408, 425, 429].includes(e.status) &&
  e.code !== "idempotency-in-progress";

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
