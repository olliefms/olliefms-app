import { useInfiniteQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect } from "react";
import { Link, Navigate, NavLink, Route, Routes, useNavigate, useSearchParams } from "react-router";
import { NotFound, useInstall, useMe, useOnline, useTitle } from "../app.js";
import { clock, dayFull, dayOf, here } from "../time.js";
import { useCan } from "../trips/queries.js";
import { Glyph } from "../ui/Glyph.js";
import { Icon } from "../ui/Icon.js";
import { readMore } from "../ui/more.js";
import { Reading } from "../ui/Reading.js";
import { Choices } from "./Choices.js";
import { type Notice, noticePage, pageOf } from "./model.js";
import { useMarkRead, useUnread } from "./queries.js";
import { WebhookPage, Webhooks } from "./Webhooks.js";

const VIEWS = { unread: "Unread", all: "All", choices: "Settings" };

function Views({ view, children }: { view: keyof typeof VIEWS; children: ReactNode }) {
  useTitle("Notifications");
  const may = useCan();
  const online = useOnline();
  const { data } = useUnread(useMe());
  const mark = useMarkRead();
  const newest = data?.newest;
  return (
    <>
      <header className="top">
        <h1>Notifications</h1>
        <div className="actions">
          <nav className="views" aria-label="Views">
            <NavLink to="/notifications" end>
              {VIEWS.unread}
            </NavLink>
            <NavLink to="/notifications/all">{VIEWS.all}</NavLink>
            <NavLink to="/notifications/choices">{VIEWS.choices}</NavLink>
          </nav>
          {view !== "choices" && newest !== undefined && may("notifications.markRead") && (
            <button
              type="button"
              className="button quiet"
              disabled={!online || mark.isPending}
              onClick={() => mark.mutate({ upTo: newest })}
            >
              <Glyph>Mark all read</Glyph>
            </button>
          )}
        </div>
      </header>
      {mark.error && (
        <p className="problem" role="alert">
          {mark.error.message}
        </p>
      )}
      {children}
    </>
  );
}

function List({ unread }: { unread: boolean }) {
  const { client } = useInstall().session;
  const query = useInfiniteQuery({
    queryKey: ["notices", "list", unread],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) =>
      client.notifications.list(
        {
          order: "newest",
          limit: 50,
          ...(unread ? { unread: "true" as const } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
  const today = dayOf(Date.now());
  const days = new Map<string, Notice[]>();
  for (const notice of query.data?.pages.flatMap((page) => page.items) ?? []) {
    const day = dayOf(notice.createdAt);
    days.set(day, [...(days.get(day) ?? []), notice]);
  }
  return (
    <Reading query={query} what="Notifications">
      {[...days].map(([day, notices]) => (
        <section key={day} className="card list">
          <h2>{day === today ? "Today" : dayFull(day, today)}</h2>
          <ul>
            {notices.map((notice) => (
              <Row key={notice.id} notice={notice} />
            ))}
          </ul>
        </section>
      ))}
      {!days.size && (
        <p className="card">
          {unread ? "No unread notifications." : "None yet."} Change what you receive in{" "}
          <Link to="/notifications/choices">Settings</Link>.
        </p>
      )}
      {query.hasNextPage && (
        <button
          type="button"
          className="button quiet"
          disabled={query.isFetchingNextPage}
          onClick={() => readMore(query)}
        >
          {query.isFetchingNextPage ? "Loading…" : "Show older"}
        </button>
      )}
    </Reading>
  );
}

function Row({ notice }: { notice: Notice }) {
  const me = useMe();
  const may = useCan()("notifications.markRead");
  const online = useOnline();
  const mark = useMarkRead();
  const page = noticePage(notice, me);
  const read = () => may && !notice.readAt && mark.mutate({ id: notice.id });
  return (
    <li className={`notice-row${notice.readAt ? "" : " unread"}`}>
      <div>
        <p>
          {notice.urgency === "high" && (
            <span className="urgent">
              <Icon name="warn" size={18} />
              <span className="hidden">Urgent: </span>
            </span>
          )}
          {page ? (
            <Link to={page} onClick={read}>
              {notice.title}
            </Link>
          ) : (
            <strong>{notice.title}</strong>
          )}
          {!notice.readAt && <span className="hidden"> (unread)</span>}
        </p>
        {notice.body && <p>{notice.body}</p>}
        <p className="muted">
          <time dateTime={notice.createdAt}>{clock(notice.createdAt, here)}</time>
        </p>
      </div>
      {may && !notice.readAt && (
        <button type="button" className="button quiet" disabled={!online || mark.isPending} onClick={read}>
          <Glyph>Mark read</Glyph>
          <span className="hidden">, {notice.title}</span>
        </button>
      )}
    </li>
  );
}

export function NoticesSection() {
  const may = useCan();
  return (
    <Routes>
      {may("webhooks.list") && (
        <>
          <Route path="webhooks" element={<Webhooks />} />
          <Route path="webhooks/:id" element={<WebhookPage />} />
        </>
      )}
      <Route
        index
        element={
          <Views view="unread">
            <List unread />
          </Views>
        }
      />
      <Route
        path="all"
        element={
          <Views view="all">
            <List unread={false} />
          </Views>
        }
      />
      <Route
        path="choices"
        element={
          <Views view="choices">
            <Choices />
          </Views>
        }
      />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

/** Where a pressed notification lands (public/push.js): it counts as read, and its page opens. */
export function OpenNotice() {
  const me = useMe();
  const [asked] = useSearchParams();
  const { mutate } = useMarkRead();
  const id = Number(asked.get("id"));
  useEffect(() => {
    if (Number.isSafeInteger(id) && id > 0) mutate({ id });
  }, [id, mutate]);
  const own = pageOf({ path: asked.get("self") }, me);
  const page =
    own ?? pageOf({ path: asked.get("path"), entityKind: asked.get("kind"), entityId: asked.get("of") }, me);
  return <Navigate to={page ?? "/notifications/all"} replace />;
}

/** Goes where a pressed notification asks, unless a form is open: then the worker opens another window. */
export function useOpened() {
  const navigate = useNavigate();
  useEffect(() => {
    const heard = ({ data, ports }: MessageEvent) => {
      if (typeof data?.open !== "string" || !data.open.startsWith("/open?")) return;
      if (document.querySelector("main form, dialog[open]")) return;
      ports[0]?.postMessage(true);
      navigate(data.open);
    };
    navigator.serviceWorker?.addEventListener("message", heard);
    return () => navigator.serviceWorker?.removeEventListener("message", heard);
  }, [navigate]);
}
