import type { Body, Result } from "@olliefms/sdk";
import { useState } from "react";
import { Link } from "react-router";
import { useInstall, useTitle } from "../app.js";
import { openedOn } from "../save.js";
import { when } from "../time.js";
import { useAsked } from "../ui/asked.js";
import { useBoxes } from "../ui/boxes.js";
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
      <p>
        <Link to="/settings">Settings</Link>
      </p>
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
      <h2>{available ? "How your email goes out" : "Email isn't set up"}</h2>
      {!available && (
        <p className="old">
          Invoices, statements and tracking links can't be emailed yet.{" "}
          {tenantSmtpAllowed
            ? "Set up a mail server of your own below, or ask whoever runs your OllieFMS server."
            : "Ask whoever runs your OllieFMS server to set it up."}
        </p>
      )}
      {available && server.provider === "log" && !own && (
        <p className="old">Your server only writes emails to its log. Nobody receives them.</p>
      )}
      {available && (
        <dl className="facts">
          <div>
            <dt>From</dt>
            <dd>
              {sendsAs.name}, {sendsAs.address}
            </dd>
          </div>
          <div>
            <dt>Replies go to</dt>
            <dd>{sendsAs.replyTo ?? sendsAs.address}</dd>
          </div>
          <div>
            <dt>Through</dt>
            <dd>{own && tenantSmtpAllowed ? own.host : "Your OllieFMS server's mail server"}</dd>
          </div>
        </dl>
      )}
      <p className="muted">
        The name and the address for replies are set under <Link to="/settings/company">Company</Link>.
      </p>
      <div className="actions">
        {available && <Opens sheet={(close) => <TestForm close={close} />}>Send a test</Opens>}
        {tenantSmtpAllowed && (
          <Opens sheet={(close) => <OwnServer close={close} />}>
            {own ? "Change your mail server" : "Use your own mail server"}
          </Opens>
        )}
        {own && (
          <Opens
            sheet={(close) => (
              <Sure
                title="Stop using your own mail server?"
                submit="Stop using it"
                dismiss="Keep it"
                words={
                  server.provider === "off"
                    ? "Your OllieFMS server has none of its own, so nothing can be emailed after this."
                    : `Email goes out through your OllieFMS server's again, from ${server.fromAddress}.`
                }
                done="Your own mail server is no longer used."
                change={() => client.email.smtpUnset()}
                reads={READS}
                close={close}
              />
            )}
          >
            Stop using it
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
      title="Send a test"
      submit="Send it"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(to.trim(), {
          onSuccess: () => {
            say("The test is on its way. How it goes shows in the list below.");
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
  "465": "465, encrypted from the start",
  "2525": "2525",
  "25": "25",
};

function OwnServer({ close }: { close: () => void }) {
  const query = useEmail(true);
  const fresh = query.isFetchedAfterMount ? query : { ...query, data: undefined };
  return (
    <ReadingSheet query={fresh} what="Your own mail server" close={close}>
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
      title="Your own mail server"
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
              say("Your mail server is saved. Send a test to see that it works.");
              close();
            },
          },
        )
      }
    >
      <p className="muted">
        The email service you already use has a page with these, often called SMTP settings. The connection is
        always encrypted.
      </p>
      <div className="pair">
        {boxes.line("host", "Server, such as smtp.example.com", { required: true })}
        {boxes.choice("port", "Port", PORTS)}
      </div>
      <div className="pair">
        <label className="field">
          User name, if it asks for one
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
            placeholder={keeps ? "Leave empty to keep it" : ""}
            value={typed("user") ? password : ""}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
      </div>
      <label className="field">
        Send from the address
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
  queued: "On its way",
  sent: "Sent",
  failed: "Failed",
  suppressed: "Not sent, the address is on the list below",
  cancelled: "Cancelled",
};

function Messages() {
  const { params, set } = useAsked();
  const asked = params.get("status") ?? "";
  const status = asked in STATUS ? (asked as MessageStatus) : "";
  const query = useMessages(status);
  const rows = query.data?.pages.flatMap(({ items }) => items) ?? [];
  return (
    <section className="card list" aria-labelledby="messages">
      <h2 id="messages">What was sent lately</h2>
      <search className="filters">
        <label className="field">
          Show
          <select value={status} onChange={(e) => set("status", e.target.value)}>
            <option value="">Everything</option>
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
                {message.status === "queued" && message.attempts > 0 && ", to be tried again"}
              </span>
              <span />
              <span className="muted">{when(message.sentAt ?? message.createdAt)}</span>
            </li>
          ))}
        </ul>
        {!rows.length && (
          <p className="muted" role="status">
            Nothing.
          </p>
        )}
        {query.hasNextPage && (
          <button
            type="button"
            className="button quiet"
            disabled={query.isFetchingNextPage}
            onClick={() => query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? "Reading…" : "Show more"}
          </button>
        )}
      </Reading>
    </section>
  );
}

const WHY = {
  rejected: "Its mail server turned an email away for good",
  unsubscribed: "Whoever reads it asked for no more",
  manual: "Somebody put it here",
};

function Refusals() {
  const { client } = useInstall().session;
  const query = useRefusals();
  const rows = query.data?.pages.flatMap(({ items }) => items) ?? [];
  if (query.data && !rows.length) return null;
  return (
    <section className="card list" aria-labelledby="refusals">
      <h2 id="refusals">Addresses nothing is sent to</h2>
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
                    title={`Send to ${address} again?`}
                    submit="Send to it again"
                    dismiss="Cancel"
                    words={
                      reason === "unsubscribed"
                        ? "Its reader asked for no more email. Only do this if they have told you they want it after all."
                        : "What wasn't sent meanwhile isn't sent now. If its mail server still turns email away, it comes back here."
                    }
                    done={`Email goes to ${address} again.`}
                    change={() => client.email.unsuppress(address)}
                    reads={READS}
                    close={close}
                  />
                )}
              >
                Send again
              </Opens>
            </li>
          ))}
        </ul>
        {query.hasNextPage && (
          <button type="button" className="button quiet" onClick={() => query.fetchNextPage()}>
            Show more
          </button>
        )}
      </Reading>
    </section>
  );
}
