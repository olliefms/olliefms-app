import { OllieApiError } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router";
import { NotFound, useInstall, useOnline, useTitle } from "../app.js";
import { money } from "../loads/model.js";
import { dayFull, dayOf } from "../time.js";
import { useCan, useNow } from "../trips/queries.js";
import { NamedDocuments } from "../ui/Documents.js";
import { Glyph } from "../ui/Glyph.js";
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

const Row = ({ name, children }: { name: string; children: ReactNode }) =>
  children ? (
    <>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </>
  ) : null;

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
              {holder.kind === "company" ? "The company" : holder.label}
            </Link>
          </p>
          <h1>{record.label}</h1>
          <p className={`say tone-${recordTone(record)}`}>
            {RECORD_STATUS[record.status]}
            {live && record.expiresOn && `, ${leftSays(record.expiresOn, today).title.toLowerCase()}`}
          </p>
        </div>
        <RecordActions record={record} />
      </header>
      {record.renewedById && (
        <p className="old">
          <Link to={`/compliance/records/${record.renewedById}`}>Its next term</Link> is on record.
        </p>
      )}
      <div className="trip">
        <div>
          <section className="card">
            <h2>About it</h2>
            <dl className="facts">
              <Row name="Kind">{KINDS[record.kind]}</Row>
              <Row name={insurance ? "Policy number" : "Number"}>{record.number}</Row>
              <Row name={insurance ? "Insurer" : "Issued by"}>{record.issuer}</Row>
              <Row name="Good in">{record.jurisdictions.join(", ")}</Row>
              <Row name="Good from">{record.validFrom && dayFull(record.validFrom, today)}</Row>
              <Row name="Runs out">
                {record.expiresOn ? dayFull(record.expiresOn, today) : "It doesn't run out"}
              </Row>
              <Row name="In the cab">{record.carryInCab ? "The driver carries it" : "Not needed"}</Row>
              <Row name="Once it runs out">
                {record.enforcement === "block"
                  ? "Trucks that need it can't be dispatched"
                  : "Whoever dispatches is warned"}
              </Row>
              <Row name="Before this">
                {record.renewedFromId && (
                  <Link to={`/compliance/records/${record.renewedFromId}`}>The term before</Link>
                )}
              </Row>
            </dl>
            {record.notes && <p className="notes">{record.notes}</p>}
          </section>
          {insurance && <Covered record={record} />}
          {insurance && (
            <section className="card">
              <h2>The policy</h2>
              <dl className="facts">
                <Row name="Named insured">{insurance.namedInsured}</Row>
                <Row name="Agent">{insurance.agentName}</Row>
                <Row name="Agent's email">{insurance.agentEmail}</Row>
                <Row name="Agent's phone">
                  {insurance.agentPhone && <a href={`tel:${insurance.agentPhone}`}>{insurance.agentPhone}</a>}
                </Row>
                <Row name="Premium">{insurance.premium !== null && money(insurance.premium)}</Row>
                <Row name="FMCSA filing">
                  {insurance.fmcsaFiling === null
                    ? "Not known"
                    : insurance.fmcsaFiling
                      ? "In place"
                      : "Missing"}
                </Row>
              </dl>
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
      <h2>What it covers</h2>
      {coverages.length ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Coverage</th>
              <th scope="col">Limit</th>
              <th scope="col">Whole term</th>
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
        <p className="muted">No coverages are on record.</p>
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
        <h2>Listed on it</h2>
        {live && may("compliance.schedule.add") && (
          <button
            type="button"
            className="button quiet"
            disabled={!online}
            onClick={() => show((close) => <AddToPolicy record={record} close={close} />)}
          >
            <Glyph>Add to it</Glyph>
          </button>
        )}
      </div>
      <Reading query={query} what="What is listed">
        {!items.length && (
          <p className="muted">
            {record.insurance?.schedulesUnits
              ? "Nothing is listed, so dispatch warns about every truck."
              : "Nobody is listed, so dispatch warns about every driver."}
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
                  <Glyph>Take off</Glyph>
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
