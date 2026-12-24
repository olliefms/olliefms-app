import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { useInstall, useMe } from "../app.js";
import { can } from "../features/model.js";
import { Glyph } from "../ui/Glyph.js";
import { arrived, noticePage } from "./model.js";
import { dropPush, pushProblem, turnOn } from "./push.js";
import { useKeptPush, useMarkRead, useUnread } from "./queries.js";

/** The button that was pressed goes with its banner, so the keyboard goes to the page. */
const toMain = () => document.getElementById("main")?.focus({ preventScroll: true });

/** Says that this device lost its notifications, where only a press or the browser's settings bring them back. */
export function Stopped() {
  const { client } = useInstall().session;
  const me = useMe();
  const queries = useQueryClient();
  const { data } = useKeptPush(me);
  const change = useMutation({
    networkMode: "always",
    mutationFn: async (key: string | null): Promise<unknown> =>
      key ? turnOn(client, me.id, key) : dropPush(client),
    onSuccess: toMain,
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
        {change.isError && ` ${pushProblem(change.error)}`}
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
  const listed = /^\/notifications(\/all)?\/?$/.test(pathname);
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
    <div role="status" className={first && "banner"}>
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
          <button
            type="button"
            className="button quiet"
            onClick={() => {
              setUpTo(newest);
              toMain();
            }}
          >
            <Glyph>Close</Glyph>
          </button>
        </>
      )}
    </div>
  );
}
