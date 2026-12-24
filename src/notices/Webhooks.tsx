import type { Result } from "@olliefms/sdk";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { NotFound, useInstall, useMe, useTitle } from "../app.js";
import { isOn } from "../features/model.js";
import { openedOn, refused, useSaveAbout } from "../save.js";
import { when } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { Glyph } from "../ui/Glyph.js";
import { readMore } from "../ui/more.js";
import { Once } from "../ui/Once.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens, useSheets } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { kindSays, kindsOf } from "./model.js";

type Hook = Result<"webhooks.list">["items"][number];
type Delivery = Result<"webhooks.deliveries">["items"][number];

const READS = ["notices", "settings"];
/** How many kinds the server takes by name. */
const MOST = 20;
const nameOf = (hook: Hook) => hook.description || new URL(hook.url).host;

export function useHooks() {
  const { client } = useInstall().session;
  const allowed = useCan()("webhooks.list");
  return useQuery({
    queryKey: ["notices", "webhooks"],
    enabled: allowed,
    refetchOnMount: "always",
    queryFn: async ({ signal }) => {
      const hooks: Hook[] = [];
      for await (const hook of client.webhooks.listAll({ limit: 200 }, { signal })) hooks.push(hook);
      return hooks;
    },
  });
}

/** Where this person's own notifications are sent besides the app: to another program, over the web. */
export function Webhooks() {
  const may = useCan();
  const query = useHooks();
  useTitle("Webhooks");
  return (
    <>
      <p>
        <Link to="/notifications/choices">Settings</Link>
      </p>
      <header className="top">
        <h1>Webhooks</h1>
        {may("webhooks.create") && (
          <Opens main sheet={(close) => <HookForm close={close} />}>
            Add webhook
          </Opens>
        )}
      </header>
      <p className="lead">Sends your notifications to another program, such as a chat channel.</p>
      <Reading query={query} what="Webhooks">
        {query.data?.length ? (
          <section className="card list" aria-label="Webhooks">
            <ul>
              {query.data.map((hook) => (
                <li key={hook.id} className="load">
                  <span>
                    <Link to={`/notifications/webhooks/${hook.id}`}>
                      <strong>{nameOf(hook)}</strong>
                    </Link>
                    <span className="muted address">{hook.url}</span>
                  </span>
                  <span className="muted">
                    {hook.lastSuccessAt ? `Last reached ${when(hook.lastSuccessAt)}` : "No deliveries yet"}
                  </span>
                  <span className="late">{!hook.enabled ? "Off" : hook.failedInRow ? "Failing" : ""}</span>
                  <span />
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <p className="card">No webhooks.</p>
        )}
      </Reading>
    </>
  );
}

export function WebhookPage() {
  const { id = "" } = useParams();
  const query = useHooks();
  const hook = query.data?.find((one) => one.id === id);
  if (query.data && !hook) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/notifications/webhooks">Webhooks</Link>
      </p>
      <Reading query={query} what="This webhook">
        {hook && <Detail hook={hook} />}
      </Reading>
    </>
  );
}

function Detail({ hook }: { hook: Hook }) {
  const { client } = useInstall().session;
  const may = useCan();
  const go = useNavigate();
  const { id, enabled } = hook;
  const name = nameOf(hook);
  useTitle(name);
  const change = may("webhooks.update");
  return (
    <>
      <header className="top">
        <h1>{name}</h1>
        {change && (
          <div className="actions">
            <Opens sheet={(close) => <HookForm hook={hook} close={close} />}>Edit</Opens>
          </div>
        )}
      </header>
      {!enabled && (
        <p className="old">
          Off{hook.disabledAt && ` ${when(hook.disabledAt)}`}
          {hook.disabledReason && `: ${hook.disabledReason}`}.
        </p>
      )}
      <div className="trip">
        <div>
          <Log hook={hook} />
        </div>
        <div>
          <section className="card">
            <h2>Events</h2>
            <dl className="facts">
              <div>
                <dt>To</dt>
                <dd className="address">{hook.url}</dd>
              </div>
              <div>
                <dt>What</dt>
                <dd>{hook.types ? hook.types.map(kindSays).join("; ") : "All notifications"}</dd>
              </div>
              {hook.previousSecretExpiresAt && (
                <div>
                  <dt>Old secret</dt>
                  <dd>Valid until {when(hook.previousSecretExpiresAt)}</dd>
                </div>
              )}
            </dl>
            {change && (
              <div className="actions">
                {may("webhooks.rotateSecret") && (
                  <Opens sheet={(close) => <NewSecret hook={hook} close={close} />}>New secret</Opens>
                )}
                <Opens
                  sheet={(close) => (
                    <Sure
                      title={enabled ? `Turn ${name} off?` : `Turn ${name} on?`}
                      submit={enabled ? "Turn off" : "Turn on"}
                      dismiss="Cancel"
                      words={
                        enabled
                          ? "Stops sending until turned on again."
                          : "Also sends what was missed in the last 3 days."
                      }
                      done={enabled ? `${name} is off.` : `${name} is on.`}
                      change={(idempotencyKey) =>
                        client.webhooks.update(id, { enabled: !enabled }, { idempotencyKey })
                      }
                      reads={READS}
                      close={close}
                    />
                  )}
                >
                  {enabled ? "Turn off" : "Turn on"}
                </Opens>
                {may("webhooks.delete") && (
                  <Opens
                    sheet={(close) => (
                      <Sure
                        title={`Remove ${name}?`}
                        submit="Remove"
                        dismiss="Cancel"
                        words="It stops receiving notifications."
                        done={`${name} removed.`}
                        change={(idempotencyKey) => client.webhooks.delete(id, { idempotencyKey })}
                        after={() => go("/notifications/webhooks")}
                        reads={READS}
                        close={close}
                      />
                    )}
                  >
                    Remove
                  </Opens>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

const STATES: Record<Delivery["status"], string> = {
  pending: "Sending",
  succeeded: "Delivered",
  failed: "Failed",
  skipped: "Not sent",
};

/** What was sent lately and what came back, so that whoever sets up the other side can see what is wrong. */
function Log({ hook }: { hook: Hook }) {
  const { client } = useInstall().session;
  const may = useCan();
  const query = useInfiniteQuery({
    queryKey: ["notices", "webhooks", hook.id, "log"],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) =>
      client.webhooks.deliveries(
        hook.id,
        { limit: 25, ...(pageParam ? { cursor: pageParam } : {}) },
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: ({ state }) =>
      state.data?.pages.some(({ items }) => items.some(({ status }) => status === "pending")) ? 3_000 : false,
  });
  const ping = useSaveAbout(READS, (_: null, idempotencyKey) =>
    client.webhooks.ping(hook.id, { idempotencyKey }),
  );
  const again = useSaveAbout(READS, (delivery: string, idempotencyKey) =>
    client.webhooks.retryDelivery(hook.id, delivery, { idempotencyKey }),
  );
  const rows = query.data?.pages.flatMap(({ items }) => items) ?? [];
  const error = ping.error ?? again.error;
  return (
    <section className="card">
      <div className="top">
        <h2>Deliveries</h2>
        {hook.enabled && may("webhooks.ping") && (
          <button
            type="button"
            className="button quiet"
            disabled={ping.isPending}
            onClick={() => ping.mutate(null, { onSuccess: () => say("Test sent.") })}
          >
            <Glyph>Send test</Glyph>
          </button>
        )}
      </div>
      {error && (
        <p className="problem" role="alert">
          {error.message}
        </p>
      )}
      <Reading query={query} what="Deliveries">
        <ul className="plain sent">
          {rows.map((row) => (
            <li key={row.id}>
              <div className="top">
                <span>
                  <strong className={row.status === "failed" ? "late" : undefined}>
                    {row.status === "pending" && row.attempts ? "Retrying" : STATES[row.status]}
                  </strong>{" "}
                  <span className="muted">
                    {row.deliveryId.startsWith("ping_") ? "A test, " : ""}
                    {when(row.createdAt)}
                    {row.attempts > 1 && `, tried ${row.attempts} times`}
                  </span>
                </span>
                {hook.enabled && row.status !== "pending" && may("webhooks.retryDelivery") && (
                  <button
                    type="button"
                    className="button quiet"
                    disabled={again.isPending}
                    onClick={() => again.mutate(row.id, { onSuccess: () => say("Resent.") })}
                  >
                    <Glyph>Resend</Glyph>
                    <span className="hidden">, from {when(row.createdAt)}</span>
                  </button>
                )}
              </div>
              {(row.lastError || row.lastStatusCode) && row.status !== "succeeded" && (
                <p className="muted address">
                  {row.lastError ?? `Response: ${row.lastStatusCode}`}
                  {row.responseSnippet && `. It said: ${row.responseSnippet}`}
                </p>
              )}
            </li>
          ))}
        </ul>
        {!rows.length && <p className="muted">No deliveries yet.</p>}
        {query.hasNextPage && (
          <button
            type="button"
            className="button quiet"
            disabled={query.isFetchingNextPage}
            onClick={() => readMore(query)}
          >
            Show older
          </button>
        )}
      </Reading>
    </section>
  );
}

const SECRET = "Enter this in the other program to verify deliveries. It won't be shown again.";
const showSecret = (show: ReturnType<typeof useSheets>, hook: Hook & { secret: string }) =>
  show((shut) => (
    <Once title={`Set up ${nameOf(hook)}`} items={[["Secret", hook.secret]]} words={SECRET} close={shut} />
  ));

function NewSecret({ hook, close }: { hook: Hook; close: () => void }) {
  const { client } = useInstall().session;
  const show = useSheets();
  const save = useSaveAbout(READS, (_: null) => client.webhooks.rotateSecret(hook.id));
  // Read again after a lost answer, which may have made one all the same.
  const older = useHooks().data?.find(({ id }) => id === hook.id)?.previousSecretExpiresAt;
  return (
    <Sheet
      title={`New secret for ${nameOf(hook)}?`}
      submit="Create"
      busy={save.isPending}
      problem={
        save.error && !refused(save.error)
          ? `${save.error.message} The secret may have changed. Create another.`
          : save.error?.message
      }
      close={close}
      onSubmit={() =>
        save.mutate(null, {
          onSuccess: (made) => {
            close();
            showSecret(show, made);
          },
        })
      }
    >
      {older ? (
        <p className="old">
          A new secret was created in the last 24 hours. Creating another stops the oldest one immediately.
        </p>
      ) : (
        <p>The old secret works for 24 more hours.</p>
      )}
    </Sheet>
  );
}

function HookForm({ hook, close }: { hook?: Hook; close: () => void }) {
  const me = useMe();
  const { client } = useInstall().session;
  const show = useSheets();
  const [was] = useState(hook);
  const boxes = useBoxes({ url: was?.url ?? "", description: was?.description ?? "" });
  const [all, setAll] = useState(!was?.types);
  const [types, setTypes] = useState(was?.types ?? []);
  const [wrong, setWrong] = useState("");
  const [guard] = useState(() => openedOn("webhook"));
  const offered = useQuery({
    queryKey: ["notices", "choices"],
    queryFn: async () => (await client.notifications.settings()).items,
  });
  const mine = offered.data?.filter(({ webhookOffered }) => webhookOffered);
  const kinds = kindsOf(mine ?? [], (feature) => isOn(me, feature));
  // The server refuses a kind this person no longer gets, and there is no box to untick it by.
  const sent = types.filter((type) => mine?.some((choice) => choice.type === type));
  const save = useSaveAbout(
    READS,
    async (
      body: { url: string; description: string | null; types: string[] | null },
      idempotencyKey,
    ): Promise<Hook & { secret?: string }> => {
      if (!was) return client.webhooks.create(body);
      await guard(idempotencyKey, async () => {
        const now = await client.webhooks.get(was.id);
        const parts = ({ url, description, types }: Hook) => JSON.stringify([url, description, types]);
        return parts(now) !== parts(was);
      });
      return client.webhooks.update(was.id, body, { idempotencyKey });
    },
  );
  return (
    <Sheet
      title={was ? "Edit webhook" : "Add webhook"}
      submit={was ? "Save" : "Add"}
      busy={save.isPending}
      problem={
        wrong ||
        (save.error && !was && !refused(save.error)
          ? `${save.error.message} Check the list first: if it was added, open it and create a new secret.`
          : save.error?.message)
      }
      close={close}
      onSubmit={() => {
        const problem = all
          ? ""
          : !mine
            ? "Still loading. Try again in a moment."
            : !sent.length
              ? "Select at least one event, or all."
              : sent.length > MOST
                ? `Select up to ${MOST} events, or all.`
                : "";
        setWrong(problem);
        if (problem) return;
        save.mutate(
          {
            url: boxes.typed("url"),
            description: boxes.typed("description") || null,
            types: all ? null : sent,
          },
          {
            onSuccess: (made) => {
              say(was ? "Webhook saved." : "Webhook added.");
              close();
              if (made.secret) showSecret(show, { ...made, secret: made.secret });
            },
          },
        );
      }}
    >
      <label className="field">
        URL
        <input
          type="url"
          required
          maxLength={2000}
          placeholder="https://"
          value={boxes.now.url ?? ""}
          onChange={(e) => boxes.set("url", e.target.value)}
        />
      </label>
      <p className="muted">From the other program. Anyone with access there can read what you send.</p>
      {boxes.line("description", "Name")}
      <fieldset>
        <legend>Events</legend>
        <label>
          <input type="radio" name="what" checked={all} onChange={() => setAll(true)} />
          All events, including future ones
        </label>
        <label>
          <input type="radio" name="what" checked={!all} onChange={() => setAll(false)} />
          Selected events
        </label>
      </fieldset>
      {!all &&
        kinds.map(([group, of]) => (
          <fieldset key={group} className="access">
            <legend>{group}</legend>
            {of.map(({ type, label, choice }) => (
              <label key={type}>
                <input
                  type="checkbox"
                  checked={types.includes(type)}
                  onChange={(e) =>
                    setTypes(e.target.checked ? [...types, type] : types.filter((other) => other !== type))
                  }
                />
                <span>
                  {label}
                  {!choice.webhook && <span className="muted about">Off in Settings</span>}
                </span>
              </label>
            ))}
          </fieldset>
        ))}
    </Sheet>
  );
}
