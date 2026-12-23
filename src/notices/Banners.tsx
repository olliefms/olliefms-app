import { can } from "@olliefms/sdk";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { useInstall, useMe } from "../app.js";
import { Glyph } from "../ui/Glyph.js";
import { arrived, noticePage } from "./model.js";
import { turnOff, turnOn } from "./push.js";
import { useKeptPush, useMarkRead, useUnread } from "./queries.js";

/** Says that this device lost its notifications, where only a press or the browser's settings bring them back. */
export function Stopped() {
  const { client } = useInstall().session;
  const me = useMe();
  const queries = useQueryClient();
  const { data } = useKeptPush(me);
  const change = useMutation({
    networkMode: "always",
    mutationFn: async (key: string | null): Promise<unknown> =>
      key ? turnOn(client, me.id, key) : turnOff(client),
    onSettled: () => queries.invalidateQueries({ queryKey: ["push"] }),
  });
  // Without a key the server's push is off, for everybody.
  if (!data?.lost || !data.key) return null;
  const { key, state } = data;
  return (
    <div className="banner" role="status">
      <span>
        Notifications stopped on this device.
        {state === "blocked" && " Allow them for this site in the browser's settings."}
        {change.isError && " Couldn't turn them on. Try again."}
      </span>
      {state === "off" && (
        <button
          type="button"
          className="button quiet"
          disabled={change.isPending}
          onClick={() => change.mutate(key)}
        >
          Turn on
        </button>
      )}
      <button
        type="button"
        className="button quiet"
        disabled={change.isPending}
        onClick={() => change.mutate(null)}
      >
        Leave off
      </button>
    </div>
  );
}

/** Urgent notifications that came while the app was open. The menu counts the others. */
export function Arrived() {
  const me = useMe();
  const { data } = useUnread(me);
  const mark = useMarkRead();
  const { pathname } = useLocation();
  const listed = pathname.startsWith("/notifications");
  const [upTo, setUpTo] = useState<number>();
  const newest = data?.newest ?? 0;
  // What was there at the opening isn't news, nor is what the list on screen shows.
  const known = !!data && (upTo === undefined || (listed && newest > upTo));
  useEffect(() => {
    if (known) setUpTo(newest);
  }, [known, newest]);

  const fresh = known ? [] : arrived(data?.urgent, upTo);
  const [first] = fresh;
  const one = fresh.length === 1 ? first : undefined;
  return (
    <div role="status" className={first && "banner said"}>
      {first && (
        <>
          <span>
            <Link
              to={(one && noticePage(one, me)) ?? "/notifications"}
              onClick={() => {
                setUpTo(newest);
                if (one && can(me, "notifications.markRead")) mark.mutate({ id: one.id });
              }}
            >
              {one ? one.title : `${fresh.length} urgent notifications`}
            </Link>{" "}
            {one ? one.body : first.title}
          </span>
          <button type="button" className="button quiet" onClick={() => setUpTo(newest)}>
            <Glyph>Close</Glyph>
          </button>
        </>
      )}
    </div>
  );
}
