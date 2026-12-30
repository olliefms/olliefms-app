import type { Body } from "@olliefms/sdk";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useTitle } from "../app.js";
import { useFleetClock, useNames } from "../expenses/queries.js";
import { money } from "../loads/model.js";
import { dayFull, dayOf } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { Fact, FactGroup, FactGroups } from "../ui/Facts.js";
import { Paged, Pager, usePages, usePiece } from "../ui/Pages.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { Sure } from "../ui/Sure.js";
import { PlainTable } from "../ui/Table.js";
import { ZONES, zoneName } from "../ui/zones.js";
import { type Account, charges, heldSays, type Loaded } from "./model.js";
import { READS, useAccounts, useTags, useTollSave } from "./queries.js";
import { TagSheet, whereIs } from "./Tags.js";
import { StatementUnder } from "./Under.js";

/** Adds a toll company's account, or changes one. */
export function AccountSheet(props: {
  account?: Account;
  close: () => void;
  after?: (account: Account) => void;
}) {
  const { account, close, after } = props;
  const { client } = useInstall().session;
  const { zone } = useFleetClock();
  const boxes = useBoxes({
    name: account?.name ?? "",
    accountNumber: account?.accountNumber ?? "",
    timezone: account?.timezone ?? "",
  });
  const save = useTollSave((body: Body<"tolls.createAccount">, idempotencyKey) =>
    account
      ? client.tolls.updateAccount(account.id, body, { idempotencyKey })
      : client.tolls.createAccount(body, { idempotencyKey }),
  );
  const zones = Object.fromEntries(ZONES) as Record<string, string>;
  const own = account?.timezone;
  if (own && !zones[own]) zones[own] = zoneName(own);
  return (
    <Sheet
      title={account ? `Edit ${account.name}` : "Add toll account"}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            name: boxes.typed("name"),
            accountNumber: boxes.typed("accountNumber") || null,
            timezone: boxes.typed("timezone") || null,
          },
          {
            onSuccess: (saved) => {
              say("Account saved.");
              close();
              after?.(saved);
            },
          },
        )
      }
    >
      {boxes.line("name", "Toll company", { required: true, most: 100 })}
      {boxes.line("accountNumber", "Account number", { most: 60 })}
      {boxes.choice("timezone", "Time zone of its statements", {
        "": `Company's: ${zoneName(zone)}`,
        ...zones,
      })}
      {!!account?.charged && boxes.changed("timezone") && (
        <p className="old">
          Tolls already loaded keep their times. Undo their statements and load them again, or a later file
          adds the same tolls twice.
        </p>
      )}
    </Sheet>
  );
}

export function AccountPage() {
  const { id = "" } = useParams();
  const accounts = useAccounts();
  const account = accounts.data?.find((one) => one.id === id);
  if (accounts.data && !account) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/expenses/tolls/accounts">Toll accounts</Link>
      </p>
      <Reading query={accounts} what="Account">
        {account && <Detail key={id} account={account} />}
      </Reading>
    </>
  );
}

function Detail({ account }: { account: Account }) {
  const { client } = useInstall().session;
  const may = useCan();
  const { zone } = useFleetClock();
  const { id, name, archived } = account;
  useTitle(name);
  const writes = may("tolls.updateAccount");
  return (
    <>
      <header className="top">
        <div>
          <h1 className="record">{name}</h1>
          {archived && <p className="muted">Archived</p>}
        </div>
        {writes && (
          <div className="actions">
            {!archived && (
              <Link className="button" to={`/expenses/tolls/load?account=${id}`}>
                Load statement
              </Link>
            )}
            <Opens sheet={(close) => <AccountSheet account={account} close={close} />}>Edit</Opens>
            <Opens
              sheet={(close) => (
                <Sure
                  title={archived ? `Restore ${name}?` : `Archive ${name}?`}
                  submit={archived ? "Restore" : "Archive"}
                  dismiss="Cancel"
                  words={
                    archived
                      ? "Statements can be loaded to it again."
                      : "No more statements can be loaded. Its tolls stay."
                  }
                  done={archived ? "Restored." : "Archived."}
                  reads={READS}
                  change={(idempotencyKey) =>
                    client.tolls.updateAccount(id, { archived: !archived }, { idempotencyKey })
                  }
                  close={close}
                />
              )}
            >
              {archived ? "Restore" : "Archive"}
            </Opens>
          </div>
        )}
      </header>
      <div className="trip">
        <div>
          <Statements account={account} />
          <Tags account={account} />
        </div>
        <div>
          <section className="card">
            <h2>Details</h2>
            <FactGroups>
              <FactGroup>
                <Fact name="Charged">{money(account.charged)}</Fact>
                <Fact name="Paid in">{!!account.paidIn && money(account.paidIn)}</Fact>
                <Fact name="Balance">{heldSays(account)}</Fact>
              </FactGroup>
              <FactGroup>
                <Fact name="Account number">{account.accountNumber}</Fact>
                <Fact name="Statement time zone">{zoneName(account.timezone ?? zone)}</Fact>
              </FactGroup>
            </FactGroups>
            <p className="actions">
              <Link to={`/expenses/tolls/all?account=${id}`}>Tolls</Link>
            </p>
          </section>
          <Payments account={account} />
        </div>
      </div>
    </>
  );
}

const Block = ({ title, act, children }: { title: string; act?: ReactNode; children: ReactNode }) => (
  <section className="card">
    <header className="top">
      <h2>{title}</h2>
      {act && <div className="actions">{act}</div>}
    </header>
    {children}
  </section>
);

function Statements({ account }: { account: Account }) {
  const { client } = useInstall().session;
  const { today, zone } = useFleetClock();
  const may = useCan();
  const accountId = account.id;
  const list = usePages<Loaded>({
    queryKey: ["tolls", "imports", accountId],
    local: true,
    read: (paging, options) => client.tolls.listImports({ accountId, ...paging }, options),
  });
  const nameOf = ({ statementNumber, name }: Loaded) => statementNumber || name || "Statement";
  return (
    <Block title="Statements">
      <Paged list={list} what="Statements">
        {list.rows.length ? (
          <PlainTable
            title="Statements"
            rows={list.rows}
            columns={[
              {
                name: "Statement",
                cell: (one) => <Link to={`/expenses/tolls/all?import=${one.id}`}>{nameOf(one)}</Link>,
              },
              {
                name: "Date",
                cell: ({ statementOn, createdAt }) => dayFull(statementOn ?? dayOf(createdAt, zone), today),
              },
              { name: "Due", cell: ({ dueOn }) => dueOn && dayFull(dueOn, today) },
              { name: "New tolls", amount: true, cell: ({ added }) => added.toLocaleString("en-US") },
              { name: "Total", amount: true, cell: ({ total }) => money(total) },
              {
                name: "Amount due",
                amount: true,
                cell: ({ amountDue, total }) =>
                  amountDue !== null && (
                    <>
                      {money(amountDue)}
                      {Math.round(amountDue * 100) !== Math.round(total * 100) && (
                        <span className="flag late">{money(Math.abs(amountDue - total))} off</span>
                      )}
                    </>
                  ),
              },
              {
                name: "Actions",
                acts: true,
                cell: (one) => (
                  <div className="actions">
                    {may("tolls.putUnderExpense") && (
                      <Opens
                        about={` ${nameOf(one)}`}
                        sheet={(close) => <StatementUnder statement={one} name={nameOf(one)} close={close} />}
                      >
                        Put under an expense
                      </Opens>
                    )}
                    {may("tolls.undoImport") && (
                      <Opens
                        about={` ${nameOf(one)}`}
                        sheet={(close) => (
                          <Sure
                            title={`Undo ${nameOf(one)}?`}
                            submit="Undo statement"
                            dismiss="Cancel"
                            words={`${one.added || one.payments ? `Removes the ${charges(one.added)}${one.payments ? " and payments" : ""} it added. ` : ""}${one.changed ? "Amounts it changed go back. " : ""}You can load the file again.`}
                            done="Statement removed."
                            reads={READS}
                            change={() => client.tolls.undoImport(one.id)}
                            close={close}
                          />
                        )}
                      >
                        Undo
                      </Opens>
                    )}
                  </div>
                ),
              },
            ]}
          />
        ) : (
          <p className="muted">None loaded.</p>
        )}
      </Paged>
    </Block>
  );
}

function Tags({ account }: { account: Account }) {
  const { client } = useInstall().session;
  const may = useCan();
  const names = useNames();
  const query = useTags({ accountId: account.id });
  const list = usePiece(
    [...(query.data ?? [])].sort((a, b) => a.number.localeCompare(b.number, "en", { numeric: true })),
    account.id,
    true,
  );
  return (
    <Block
      title="Transponders"
      act={
        may("tolls.createTag") && (
          <Opens sheet={(close) => <TagSheet accountId={account.id} close={close} />}>Add transponder</Opens>
        )
      }
    >
      <Reading query={query} what="Transponders">
        {list.rows.length ? (
          <PlainTable
            title="Transponders"
            rows={list.rows}
            columns={[
              { name: "Number", cell: ({ number }) => number },
              { name: "Vehicle", cell: (tag) => whereIs(tag, names) || <span className="muted">None</span> },
              { name: "Note", cell: ({ note }) => note },
              {
                name: "Actions",
                acts: true,
                cell: (tag) => (
                  <div className="actions">
                    {may("tolls.updateTag") && (
                      <Opens
                        about={` transponder ${tag.number}`}
                        sheet={(close) => <TagSheet accountId={account.id} tag={tag} close={close} />}
                      >
                        Edit
                      </Opens>
                    )}
                    {may("tolls.deleteTag") && (
                      <Opens
                        about={` transponder ${tag.number}`}
                        sheet={(close) => (
                          <Sure
                            title={`Delete transponder ${tag.number}?`}
                            submit="Delete"
                            dismiss="Cancel"
                            words="Its tolls not in an expense yet lose their truck. To stop using it, edit it and clear the vehicle."
                            done="Deleted."
                            reads={READS}
                            change={() => client.tolls.deleteTag(tag.id)}
                            close={close}
                          />
                        )}
                      >
                        Delete
                      </Opens>
                    )}
                  </div>
                ),
              },
            ]}
          />
        ) : (
          <p className="muted">None. Tolls are then matched by plate or truck number.</p>
        )}
        <Pager list={list} what="transponders" />
      </Reading>
    </Block>
  );
}

function Payments({ account }: { account: Account }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const may = useCan();
  const list = usePages({
    queryKey: ["tolls", "payments", account.id],
    local: true,
    read: (paging, options) => client.tolls.listPayments(account.id, paging, options),
  });
  return (
    <Block
      title="Payments into the account"
      act={
        may("tolls.addPayment") &&
        !account.archived && (
          <Opens sheet={(close) => <PaymentSheet account={account} close={close} />}>Add payment</Opens>
        )
      }
    >
      <Paged list={list} what="Payments">
        {list.rows.length ? (
          <PlainTable
            title="Payments into the account"
            rows={list.rows}
            columns={[
              { name: "Date", cell: ({ paidOn }) => dayFull(paidOn, today) },
              { name: "Reference", cell: ({ reference, note }) => reference || note },
              { name: "Amount", amount: true, cell: ({ amount }) => money(amount) },
              {
                name: "Actions",
                acts: true,
                cell: ({ id, importId, amount }) =>
                  // One from a statement goes with the statement.
                  may("tolls.removePayment") &&
                  !importId && (
                    <Opens
                      about={` payment, ${money(amount)}`}
                      sheet={(close) => (
                        <Sure
                          title="Remove payment?"
                          submit="Remove"
                          dismiss="Cancel"
                          words={`${money(amount)} is taken off the account's balance.`}
                          done="Removed."
                          reads={READS}
                          change={() => client.tolls.removePayment(id)}
                          close={close}
                        />
                      )}
                    >
                      Remove
                    </Opens>
                  ),
              },
            ]}
          />
        ) : (
          <p className="muted">None. For prepaid accounts only.</p>
        )}
      </Paged>
    </Block>
  );
}

function PaymentSheet({ account, close }: { account: Account; close: () => void }) {
  const { client } = useInstall().session;
  const { today } = useFleetClock();
  const boxes = useBoxes({ paidOn: today });
  const save = useTollSave((body: Body<"tolls.addPayment">, idempotencyKey) =>
    client.tolls.addPayment(account.id, body, { idempotencyKey }),
  );
  return (
    <Sheet
      title={`Payment to ${account.name}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          {
            paidOn: boxes.typed("paidOn"),
            amount: Number(boxes.typed("amount")),
            reference: boxes.typed("reference") || null,
          },
          {
            onSuccess: () => {
              say("Payment added.");
              close();
            },
          },
        )
      }
    >
      <p className="muted">Adds to a prepaid balance. Not an expense: the tolls are.</p>
      <div className="pair">
        {boxes.day("paidOn", "Date", { required: true })}
        {boxes.dollars("amount", "Amount, $", { required: true })}
      </div>
      {boxes.line("reference", "Reference", { most: 100 })}
    </Sheet>
  );
}
