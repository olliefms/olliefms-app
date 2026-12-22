import type { Body, Result } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useInstall, useOnline } from "../app.js";
import { plain } from "../problem.js";
import { useSaveAbout } from "../save.js";
import { dayFull, dayOf } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { download } from "../ui/download.js";
import { Glyph } from "../ui/Glyph.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";

type Customer = Result<"customers.get">;
type Statement = Result<"customers.statements">["items"][number];
const FEW = 5;

const nameOf = (customer: Customer, statement: Statement) =>
  `Statement ${customer.name} ${statement.asOf}.pdf`;

/** What was sent to a customer of all it owes, and a new one. */
export function Statements({ customer }: { customer: Customer }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const [all, setAll] = useState(false);
  const [problem, setProblem] = useState("");
  const query = useQuery({
    queryKey: ["customers", "statements", customer.id],
    enabled: may("customers.statements"),
    queryFn: async () =>
      (await client.customers.statements(customer.id)).items.sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
  });
  if (!may("customers.statements")) return null;
  const today = dayOf(Date.now());
  const statements = query.data ?? [];
  const get = async (statement: Statement) => {
    setProblem("");
    try {
      await download(client.customers.statementPdf(customer.id, statement.id), nameOf(customer, statement));
    } catch (e) {
      setProblem(plain(e, "It can't be downloaded."));
    }
  };
  return (
    <section className="card list">
      <h2>Statements</h2>
      <Reading query={query} what="Statements">
        {!statements.length && <p className="muted">None was made yet.</p>}
        <ul>
          {(all ? statements : statements.slice(0, FEW)).map((statement) => (
            <li key={statement.id}>
              <div className="split">
                <strong>As of {dayFull(statement.asOf, today)}</strong>
                <button
                  type="button"
                  className="button quiet"
                  disabled={!online}
                  onClick={() => get(statement)}
                >
                  <Glyph>Download</Glyph>
                  <span className="hidden"> the one as of {dayFull(statement.asOf, today)}</span>
                </button>
              </div>
              <p className="muted">
                {statement.recipients.length
                  ? `Emailed to ${statement.recipients.join(", ")}`
                  : "Not emailed"}
              </p>
            </li>
          ))}
        </ul>
        {!all && statements.length > FEW && (
          <button type="button" className="button quiet" onClick={() => setAll(true)}>
            <Glyph>Show all {statements.length}</Glyph>
          </button>
        )}
      </Reading>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {may("customers.createStatement") && (
        <div className="actions">
          <Opens sheet={(close) => <NewStatement customer={customer} close={close} />}>
            Make a statement
          </Opens>
        </div>
      )}
    </section>
  );
}

function NewStatement({ customer, close }: { customer: Customer; close: () => void }) {
  const { client } = useInstall().session;
  const today = dayOf(Date.now());
  const usual = customer.invoiceEmails.join(", ");
  const [send, setSend] = useState(false);
  const { typed, changed, line, day } = useBoxes({ asOf: "", to: usual });
  const save = useSaveAbout(["customers"], (body: Body<"customers.createStatement">, idempotencyKey) =>
    client.customers.createStatement(customer.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Statement for ${customer.name}`}
      submit={send ? "Make it and email it" : "Make it"}
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            ...(typed("asOf") ? { asOf: typed("asOf") } : {}),
            ...(send
              ? {
                  send,
                  ...(changed("to")
                    ? {
                        to: typed("to")
                          .split(/[\s,;]+/)
                          .filter(Boolean),
                      }
                    : {}),
                }
              : {}),
          },
          {
            onSuccess: () => {
              say(send ? "The statement is on its way." : "The statement is made. Download it below.");
              close();
            },
          },
        )
      }
    >
      <p className="muted">
        It lists every invoice still owed, how late each one is, and any money on account.
      </p>
      {day("asOf", "As of the end of, empty for today", { max: today })}
      <label>
        <input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} />
        Email it
      </label>
      {send && line("to", "To, separated by commas", { required: true, most: 2000 })}
    </Sheet>
  );
}
