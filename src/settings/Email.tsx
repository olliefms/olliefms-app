import type { Body, Result } from "@olliefms/sdk";
import { useState } from "react";
import { Link } from "react-router";
import { useInstall, useTitle } from "../app.js";
import { openedOn } from "../save.js";
import { when } from "../time.js";
import { useAsked } from "../ui/asked.js";
import { useBoxes } from "../ui/boxes.js";
import { readMore } from "../ui/more.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { type MessageStatus, READS, useEmail, useMessages, useRefusals, useSettingsSave } from "./queries.js";

type Settings = Result<"email.settings">;

export function Email() {
  const query = useEmail();
  useTitle("Email");
  return (
    <>
      <h1>Email</h1>
      <Reading query={query} what="Email">
        {query.data && <Sending settings={query.data} />}
      </Reading>
      <Messages />
      <Refusals />
    </>
  );
}

function Sending({ settings }: { settings: Settings }) {
  const { client } = useInstall().session;
  const { available, own, server, sendsAs, tenantSmtpAllowed } = settings;
  return (
    <section className="card">
      <h2>{available ? "Sending" : "Email isn't set up"}</h2>
      {!available && (
        <p className="old">
          Invoices, statements and tracking links can't be emailed.{" "}
          {tenantSmtpAllowed
            ? "Add a mail server below, or ask your server operator."
            : "Ask your server operator to set it up."}
        </p>
      )}
      {available && server.provider === "log" && !own && <p className="old">Emails are logged, not sent.</p>}
      {available && (
        <dl className="facts">
          <div>
            <dt>From</dt>
            <dd>
              {sendsAs.name}, {sendsAs.address}
            </dd>
          </div>
          <div>
            <dt>Reply-to</dt>
            <dd>{sendsAs.replyTo ?? sendsAs.address}</dd>
          </div>
          <div>
            <dt>Mail server</dt>
            <dd>{own && tenantSmtpAllowed ? own.host : "Server default"}</dd>
          </div>
        </dl>
      )}
      <p className="muted">
        Name and reply-to are set in <Link to="/settings/company">Company</Link>.
      </p>
      <div className="actions">
        {available && <Opens sheet={(close) => <TestForm close={close} />}>Send test</Opens>}
        {tenantSmtpAllowed && (
          <Opens sheet={(close) => <OwnServer close={close} />}>
            {own ? "Edit mail server" : "Add mail server"}
          </Opens>
        )}
        {own && (
          <Opens
            sheet={(close) => (
              <Sure
                title="Remove your mail server?"
                submit="Remove mail server"
                dismiss="Cancel"
                words={
                  server.provider === "off"
                    ? "Your server has no default, so email will stop."
                    : `Email will be sent by the server default, from ${server.fromAddress}.`
                }
                done="Mail server removed."
                change={() => client.email.smtpUnset()}
                reads={READS}
                close={close}
              />
            )}
          >
            Remove mail server
          </Opens>
        )}
      </div>
    </section>
  );
}

function TestForm({ close }: { close: () => void }) {
  const { client } = useInstall().session;
  const [to, setTo] = useState("");
  // The server takes no key for this one: a second try sends a second test, which harms nobody.
  const save = useSettingsSave((address: string) => client.email.test({ to: address }));
  return (
    <Sheet
      title="Send test"
      submit="Send"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(to.trim(), {
          onSuccess: () => {
            say("Test queued. See Recent email for the result.");
            close();
          },
        })
      }
    >
      <label className="field">
        To
        <input type="email" required maxLength={254} value={to} onChange={(e) => setTo(e.target.value)} />
      </label>
    </Sheet>
  );
}

const PORTS = {
  "587": "587, the usual one",
  "465": "465 (TLS)",
  "2525": "2525",
  "25": "25",
};

function OwnServer({ close }: { close: () => void }) {
  const query = useEmail(true);
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <ReadingSheet query={fresh} what="Mail server" close={close}>
      {fresh.data && <OwnServerForm own={fresh.data.own} close={close} />}
    </ReadingSheet>
  );
}

function OwnServerForm({ own, close }: { own: Settings["own"]; close: () => void }) {
  const { client } = useInstall().session;
  const [was] = useState(own);
  const [guard] = useState(() => openedOn("mail server"));
  const [password, setPassword] = useState("");
  const boxes = useBoxes({
    host: was?.host ?? "",
    port: String(was?.port ?? 587),
    user: was?.user ?? "",
    fromAddress: was?.fromAddress ?? "",
  });
  const { typed, changed } = boxes;
  // The password kept for one server or sign-in is never sent to another.
  const keeps = !!was?.hasPassword && !changed("host") && !changed("user");
  const save = useSettingsSave(async (body: Body<"email.smtpSet">, attempt) => {
    // A kept password belongs to the server it was typed for, which somebody else may have changed.
    await guard(attempt, async () => (await client.email.settings()).own?.updatedAt !== was?.updatedAt);
    return client.email.smtpSet(body);
  });
  return (
    <Sheet
      title="Mail server"
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            host: typed("host"),
            port: Number(typed("port")) as Body<"email.smtpSet">["port"],
            tls: was && !changed("port") ? was.tls : typed("port") === "465" ? "implicit" : "starttls",
            user: typed("user") || null,
            fromAddress: typed("fromAddress"),
            ...(!typed("user") ? { password: null } : password ? { password } : {}),
          },
          {
            onSuccess: () => {
              say("Mail server saved. Send a test to verify it.");
              close();
            },
          },
        )
      }
    >
      <p className="muted">SMTP settings from your email provider.</p>
      <div className="pair">
        {boxes.line("host", "Server, such as smtp.example.com", { required: true })}
        {boxes.choice("port", "Port", PORTS)}
      </div>
      <div className="pair">
        <label className="field">
          Username
          <input
            autoComplete="off"
            maxLength={254}
            value={boxes.now.user ?? ""}
            onChange={(e) => boxes.set("user", e.target.value)}
          />
        </label>
        <label className="field">
          Password
          <input
            type="password"
            autoComplete="new-password"
            maxLength={1000}
            disabled={!typed("user")}
            required={!!typed("user") && !keeps}
            placeholder={keeps ? "Unchanged if blank" : ""}
            value={typed("user") ? password : ""}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
      </div>
      <label className="field">
        From address
        <input
          type="email"
          required
          maxLength={254}
          value={boxes.now.fromAddress ?? ""}
          onChange={(e) => boxes.set("fromAddress", e.target.value)}
        />
      </label>
    </Sheet>
  );
}

const STATUS: Record<MessageStatus, string> = {
  queued: "Sending",
  sent: "Sent",
  failed: "Failed",
  suppressed: "Not sent (suppressed)",
  cancelled: "Canceled",
};

function Messages() {
  const { params, set } = useAsked();
  const asked = params.get("status") ?? "";
  const status = asked in STATUS ? (asked as MessageStatus) : "";
  const query = useMessages(status);
  const rows = query.data?.pages.flatMap(({ items }) => items) ?? [];
  return (
    <section className="card list" aria-labelledby="messages">
      <h2 id="messages">Recent email</h2>
      <search className="filters">
        <label className="field">
          Show
          <select value={status} onChange={(e) => set("status", e.target.value)}>
            <option value="">All</option>
            {Object.entries(STATUS).map(([key, words]) => (
              <option key={key} value={key}>
                {words}
              </option>
            ))}
          </select>
        </label>
      </search>
      <Reading query={query} what="Emails">
        <ul>
          {rows.map((message) => (
            <li key={message.id} className="load">
              <span>
                <strong>{message.subject}</strong>
                <span className="muted">{message.to}</span>
                {message.lastError && message.status !== "sent" && (
                  <span className="muted">{message.lastError}</span>
                )}
              </span>
              <span
                className={message.status === "failed" || message.status === "suppressed" ? "late" : "muted"}
              >
                {STATUS[message.status]}
                {message.status === "queued" && message.attempts > 0 && ", retrying"}
              </span>
              <span />
              <span className="muted">{when(message.sentAt ?? message.createdAt)}</span>
            </li>
          ))}
        </ul>
        {!rows.length && (
          <p className="muted" role="status">
            None.
          </p>
        )}
        {query.hasNextPage && (
          <button
            type="button"
            className="button quiet"
            disabled={query.isFetchingNextPage}
            onClick={() => readMore(query)}
          >
            {query.isFetchingNextPage ? "Loading…" : "Show more"}
          </button>
        )}
      </Reading>
    </section>
  );
}

const WHY = {
  rejected: "Rejected by the mail server",
  unsubscribed: "Unsubscribed",
  manual: "Added manually",
};

function Refusals() {
  const { client } = useInstall().session;
  const query = useRefusals();
  const rows = query.data?.pages.flatMap(({ items }) => items) ?? [];
  if (query.data && !rows.length) return null;
  return (
    <section className="card list" aria-labelledby="refusals">
      <h2 id="refusals">Suppressed addresses</h2>
      <Reading query={query} what="Addresses">
        <ul>
          {rows.map(({ address, reason, detail, createdAt }) => (
            <li key={address} className="load acts">
              <span>
                <strong>{address}</strong>
                <span className="muted">{detail}</span>
              </span>
              <span className="muted">{WHY[reason]}</span>
              <span className="muted">{when(createdAt)}</span>
              <Opens
                about={address}
                sheet={(close) => (
                  <Sure
                    title={`Unsuppress ${address}?`}
                    submit="Unsuppress"
                    dismiss="Cancel"
                    words={
                      reason === "unsubscribed"
                        ? "They unsubscribed. Only continue if they asked to receive email again."
                        : "Earlier emails won't be sent. If the server rejects the address again, it returns to this list."
                    }
                    done={`${address} can receive email again.`}
                    change={() => client.email.unsuppress(address)}
                    reads={READS}
                    close={close}
                  />
                )}
              >
                Unsuppress
              </Opens>
            </li>
          ))}
        </ul>
        {query.hasNextPage && (
          <button type="button" className="button quiet" onClick={() => readMore(query)}>
            Show more
          </button>
        )}
      </Reading>
    </section>
  );
}
