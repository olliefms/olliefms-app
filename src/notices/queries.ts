import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useInstall } from "../app.js";
import type { Me } from "../auth/session.js";
import { noteClosed } from "../export/closed.js";
import { can } from "../features/model.js";
import { gather } from "../live.js";
import { MINUTE } from "../time.js";
import type { Choice, Notice } from "./model.js";
import {
  clearShown,
  closeShown,
  dropPush,
  keepPush,
  PUSH_KEY,
  pushKey,
  pushState,
  showOpen,
  showsOpen,
  thisDevice,
  wantsPush,
} from "./push.js";

const MOST = 100;

/** How many are unread, up to a hundred, and the newest of them. */
export function useUnread(me: Me) {
  const { client } = useInstall().session;
  const allowed = can(me, "notifications.list");
  return useQuery({
    queryKey: ["notices", "unread"],
    enabled: allowed,
    refetchInterval: 5 * MINUTE,
    queryFn: async () => {
      const { items } = await client.notifications.list({ unread: "true", order: "newest", limit: MOST });
      return {
        count: items.length,
        newest: items[0]?.id,
        urgent: items.filter(({ urgency }) => urgency === "high"),
      };
    },
  });
}

/** Marks these read, or everything up to one. A refusal shows by their staying unread. */
export function useMarkRead() {
  const { client } = useInstall().session;
  const queries = useQueryClient();
  return useMutation({
    networkMode: "always",
    onMutate: (which) => void closeShown((id) => ("id" in which ? id === which.id : id <= which.upTo)),
    mutationFn: async (which: { id: number } | { upTo: number }): Promise<void> => {
      if ("id" in which) await client.notifications.markRead(String(which.id));
      else await client.notifications.markAllRead(which);
    },
    onSettled: () => queries.invalidateQueries({ queryKey: ["notices"] }),
  });
}

/** Keeps the count and the list up to date as notifications arrive: one stream for all open tabs. */
export function useNoticesLive(me: Me) {
  const { session, config } = useInstall();
  const queries = useQueryClient();
  const allowed = can(me, "notifications.stream");
  useEffect(() => {
    if (!allowed) return;
    const name = `olliefms.notices.2:${config.clientId}@${config.server}:${me.id}`;
    const stopped = new AbortController();
    const channel = new BroadcastChannel(name);
    const again = gather((all) => {
      queries.invalidateQueries({ queryKey: ["notices"] });
      // A driver may not read the journal, so this is how a trip on screen learns of its change.
      if (all.some(({ kind }) => kind.startsWith("trip.")))
        for (const key of ["trip-changes", "trips", "plans", "routes"])
          queries.invalidateQueries({ queryKey: [key] });
    });
    const take = (kind: string) => again.add({ id: 0, kind, entity: "" });
    // The tab that takes over goes on from the last one that any of them heard of.
    let last: number | undefined;
    channel.onmessage = ({ data }: MessageEvent<{ id: number; type: string }>) => {
      last = data.id;
      take(data.type);
    };
    const shown = async (notice: Notice) => {
      // As old as a push message may get before its service drops it.
      if (Date.now() - Date.parse(notice.createdAt) > 24 * 60 * MINUTE) return;
      const queryKey = ["notices", "choices"];
      const choices = await queries
        .fetchQuery({
          queryKey,
          queryFn: async () => (await session.client.notifications.settings()).items,
          staleTime: 5_000,
        })
        .catch(() => queries.getQueryData<Choice[]>(queryKey));
      const chosen = choices?.find(({ type }) => type === notice.type);
      // Read elsewhere meanwhile. A type kept out of the app arrives already read.
      if (notice.readAt && chosen?.inApp !== false) return;
      if (chosen?.push !== false) await showOpen(me.id, notice);
    };
    const hold = async () => {
      const stream = session.client.notifications.stream({
        signal: stopped.signal,
        ...(last === undefined ? {} : { lastEventId: last }),
        // What arrived before the stream was open is only found by reading again.
        onStatus: (status) => status === "open" && last === undefined && take("open"),
      });
      for await (const notice of stream) {
        last = notice.id;
        take(notice.type);
        channel.postMessage({ id: notice.id, type: notice.type });
        // Only the tab that listens gets here, so it shows once however many are open.
        if (showsOpen(me.id)) void shown(notice).catch(() => {});
      }
    };
    (navigator.locks ? navigator.locks.request(name, { signal: stopped.signal }, hold) : hold()).catch((e) =>
      noteClosed(queries, e),
    );
    return () => {
      stopped.abort();
      again.stop();
      channel.close();
    };
  }, [allowed, session, config, me.id, queries]);
  // The number on the app's icon, where the device shows one.
  const { data } = useUnread(me);
  const count = data?.count;
  useEffect(() => {
    if (count !== undefined) navigator.setAppBadge?.(count).catch(() => {});
  }, [count]);
}

/**
 * Whether this browser shows this person's notifications while the app is closed. Read each time the app comes into
 * view, and put right first where that needs no press. `key` is there only where they stopped and a press brings them back.
 */
export function useKeptPush(me: Me) {
  const { client } = useInstall().session;
  const allowed = can(me, "push.subscribe") && can(me, "push.list");
  useEffect(() => {
    // Whoever used this browser before gets nothing more on it.
    if (allowed) return;
    if (localStorage.getItem(PUSH_KEY)) void clearShown();
    void dropPush();
  }, [allowed]);
  return useQuery({
    queryKey: ["push", me.id],
    enabled: allowed,
    staleTime: 0,
    queryFn: async () => {
      await keepPush(client, me.id).catch(() => {});
      const state = await pushState(me.id);
      const lost = wantsPush(me.id) && (state === "off" || state === "blocked");
      return { state, lost, here: await thisDevice(), key: lost ? await pushKey(client) : null };
    },
  });
}
