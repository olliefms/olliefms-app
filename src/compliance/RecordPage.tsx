import { OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useOnline, useTitle } from "../app.js";
import { money } from "../loads/model.js";
import { dayFull, dayOf } from "../time.js";
import { useCan, useNow } from "../trips/queries.js";
import { NamedDocuments } from "../ui/Documents.js";
import { Fact, FactGroup, FactGroups } from "../ui/Facts.js";
import { Glyph } from "../ui/Glyph.js";
import { dial } from "../ui/phone.js";
import { Reading } from "../ui/Reading.js";
import { useSheets } from "../ui/Sheets.js";
import { AddToPolicy, RecordActions, TakeOffPolicy } from "./Actions.js";
import {
  COVERAGES,
  type ComplianceRecord,
  holderPath,
  KINDS,
  leftSays,
  RECORD_STATUS,
  recordTone,
} from "./model.js";
import { useRecord } from "./queries.js";

export function RecordPage() {
  const { id = "" } = useParams();
  const query = useRecord(id);
  if (query.error instanceof OllieApiError && query.error.status === 404 && !query.data) return <NotFound />;
  return (
    <>
      <p>
        <Link to="/compliance">Compliance</Link>
      </p>
      <Reading query={query} what="Record">
        {query.data && <Detail key={id} record={query.data} />}
      </Reading>
    </>
  );
}

function Detail({ record }: { record: ComplianceRecord }) {
  const today = dayOf(useNow());
  const { holder, insurance } = record;
  const live = !["renewed", "archived"].includes(record.status);
  useTitle(record.label);
  return (
    <>
      <header className="top">
        <div>
          <p>
            <Link to={holderPath({ kind: holder.kind, id: holder.id ?? "company" })}>
              {holder.kind === "company" ? "Company" : holder.label}
            </Link>
          </p>
          <h1 className="record">{record.label}</h1>
          <p className={`say tone-${recordTone(record)}`}>
            {RECORD_STATUS[record.status]}
            {live && record.expiresOn && `, ${leftSays(record.expiresOn, today).title.toLowerCase()}`}
          </p>
        </div>
        <RecordActions record={record} />
      </header>
      {record.renewedById && (
        <p className="old">
          <Link to={`/compliance/records/${record.renewedById}`}>Next term</Link> added.
        </p>
      )}
      <div className="trip">
        <div>
          <section className="card">
            <h2>Details</h2>
            <FactGroups>
              <FactGroup title="Term">
                <Fact name="Effective">{record.validFrom && dayFull(record.validFrom, today)}</Fact>
                <Fact name="Expires">
                  {record.expiresOn ? dayFull(record.expiresOn, today) : "No expiration"}
                </Fact>
                <Fact name="When expired">
                  {record.enforcement === "block" ? "Blocks dispatch" : "Warns at dispatch"}
                </Fact>
                <Fact name="Previous">
                  {record.renewedFromId && (
                    <Link to={`/compliance/records/${record.renewedFromId}`}>Previous term</Link>
                  )}
                </Fact>
              </FactGroup>
              <FactGroup title={insurance ? "Policy" : "Document"}>
                <Fact name="Kind">{KINDS[record.kind]}</Fact>
                <Fact name="Number">{record.number}</Fact>
                <Fact name={insurance ? "Insurer" : "Issued by"}>{record.issuer}</Fact>
                <Fact name="Valid in">{record.jurisdictions.join(", ")}</Fact>
                <Fact name="Kept in cab">{record.carryInCab ? "Yes" : "Not needed"}</Fact>
              </FactGroup>
            </FactGroups>
            {record.notes && <p className="notes">{record.notes}</p>}
          </section>
          {insurance && <Covered record={record} />}
          {insurance && (
            <section className="card">
              <h2>Agent and premium</h2>
              <FactGroups>
                <FactGroup title="Agent">
                  <Fact name="Name">{insurance.agentName}</Fact>
                  <Fact name="Phone">
                    {insurance.agentPhone && <a href={dial(insurance.agentPhone)}>{insurance.agentPhone}</a>}
                  </Fact>
                  <Fact name="Email">
                    {insurance.agentEmail && (
                      <a href={`mailto:${insurance.agentEmail}`}>{insurance.agentEmail}</a>
                    )}
                  </Fact>
                </FactGroup>
                <FactGroup title="Insured">
                  <Fact name="Named insured">{insurance.namedInsured}</Fact>
                  <Fact name="Premium">{insurance.premium !== null && money(insurance.premium)}</Fact>
                  <Fact name="FMCSA filing">
                    {insurance.fmcsaFiling === null
                      ? "Unknown"
                      : insurance.fmcsaFiling
                        ? "In place"
                        : "Missing"}
                  </Fact>
                </FactGroup>
              </FactGroups>
            </section>
          )}
        </div>
        <div>
          {(insurance?.schedulesUnits || insurance?.schedulesDrivers) && <Listed record={record} />}
          <NamedDocuments ids={record.documentIds} />
        </div>
      </div>
    </>
  );
}

function Covered({ record }: { record: ComplianceRecord }) {
  const coverages = record.insurance?.coverages ?? [];
  const sum = (amount: number | null) => (amount === null ? "" : money(amount));
  return (
    <section className="card scroll">
      <h2>Coverages</h2>
      {coverages.length ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Coverage</th>
              <th scope="col">Limit</th>
              <th scope="col">Aggregate</th>
              <th scope="col">Deductible</th>
            </tr>
          </thead>
          <tbody>
            {coverages.map((cover) => (
              <tr key={cover.type}>
                <th scope="row">{COVERAGES[cover.type]}</th>
                <td>{sum(cover.limit)}</td>
                <td>{sum(cover.aggregate)}</td>
                <td>{sum(cover.deductible)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">No coverages.</p>
      )}
    </section>
  );
}

/** The trucks, trailers and drivers a policy names. */
function Listed({ record }: { record: ComplianceRecord }) {
  const { client } = useInstall().session;
  const may = useCan();
  const online = useOnline();
  const show = useSheets();
  const today = dayOf(useNow());
  const query = useQuery({
    queryKey: ["compliance", "schedule", record.id],
    enabled: may("compliance.schedule.list"),
    queryFn: async () => (await client.compliance.schedule.list(record.id)).items,
  });
  const live = !["expired", "renewed", "archived"].includes(record.status);
  const items = (query.data ?? []).filter((entry) => !entry.removedOn || entry.removedOn > today);
  return (
    <section className="card list">
      <div className="split">
        <h2>Listed equipment and drivers</h2>
        {live && may("compliance.schedule.add") && (
          <button
            type="button"
            className="button quiet"
            disabled={!online}
            onClick={() => show((close) => <AddToPolicy record={record} close={close} />)}
          >
            <Glyph>Add</Glyph>
          </button>
        )}
      </div>
      <Reading query={query} what="Listed">
        {!items.length && (
          <p className="muted">
            {record.insurance?.schedulesUnits
              ? "No equipment listed: dispatch warns for every truck."
              : "No drivers listed: dispatch warns for every driver."}
          </p>
        )}
        <ul>
          {items.map((entry) => (
            <li key={entry.id} className="split">
              <div>
                <Link to={holderPath({ kind: entry.holder.kind, id: entry.holder.id ?? "company" })}>
                  {entry.holder.label}
                </Link>
                <p className="muted">
                  From {dayFull(entry.addedOn, today)}
                  {entry.removedOn && ` until ${dayFull(entry.removedOn, today)}`}
                  {entry.statedValue !== null && `, insured for ${money(entry.statedValue)}`}
                </p>
              </div>
              {live && !entry.removedOn && may("compliance.schedule.remove") && (
                <button
                  type="button"
                  className="button quiet"
                  disabled={!online}
                  onClick={() =>
                    show((close) => (
                      <TakeOffPolicy
                        record={record.id}
                        entry={entry}
                        name={entry.holder.label}
                        close={close}
                      />
                    ))
                  }
                >
                  <Glyph>Remove</Glyph>
                  <span className="hidden"> {entry.holder.label}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      </Reading>
    </section>
  );
}
