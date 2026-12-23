import type { Body } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { useInstall } from "../app.js";
import { openedOn, useSaveAbout } from "../save.js";
import { dayFull, dayOf } from "../time.js";
import { useCan } from "../trips/queries.js";
import { useBoxes } from "../ui/boxes.js";
import { fileNames, NamedDocuments, ScanBox } from "../ui/Documents.js";
import { Reading } from "../ui/Reading.js";
import { say } from "../ui/Said.js";
import { ReadingSheet, Sheet } from "../ui/Sheet.js";
import { Opens } from "../ui/Sheets.js";
import { type Factor, type CustomerFactoring as Factoring, MODES } from "./model.js";
import { useFactors } from "./queries.js";

const READS = ["customers", "factoring", "documents"];

function useCustomerFactoring(id: string, fresh = false) {
  const { client } = useInstall().session;
  const allowed = useCan()("customers.factoring");
  return useQuery({
    queryKey: ["factoring", "customer", id],
    enabled: allowed,
    refetchOnMount: fresh ? "always" : true,
    queryFn: () => client.customers.factoring(id),
  });
}

/** Whether a customer's invoices are sold, and whether it was told whom to pay. */
export function CustomerFactoring({ id, name }: { id: string; name: string }) {
  const may = useCan();
  const query = useCustomerFactoring(id);
  const { data: known, error: unknown } = useFactors();
  const factors = known ?? [];
  const today = dayOf(Date.now());
  const own = query.data;
  // Of no use to a fleet that sells no invoices.
  if (!own || (!known && !unknown) || (!factors.length && own.mode === "direct" && !own.notices.length))
    return null;
  const buyer =
    own.mode === "factored"
      ? (factors.find((factor) => (own.factorId ? factor.id === own.factorId : factor.isDefault)) ??
        undefined)
      : undefined;
  const notices = [...own.notices];
  // The one that matters most is the one that isn't sent yet.
  if (buyer && !notices.some((notice) => notice.factorId === buyer.id))
    notices.unshift({
      factorId: buyer.id,
      factorName: buyer.name,
      sentOn: null,
      acknowledgedOn: null,
      documentId: null,
      releasedOn: null,
      releaseDocumentId: null,
    });
  return (
    <>
      <section className="card">
        <h2>Factoring</h2>
        <Reading query={query} what="Factoring">
          <dl className="facts">
            <dt>Invoices</dt>
            <dd>
              {MODES[own.mode]}
              {own.mode === "factored" && (
                <>
                  {": "}
                  {buyer ? (
                    <Link to={`/billing/factoring/factors/${buyer.id}`}>{buyer.name}</Link>
                  ) : (
                    (own.notices.find((notice) => notice.factorId === own.factorId)?.factorName ??
                    (known && !own.factorId ? "no default factor" : "unavailable factor"))
                  )}
                </>
              )}
            </dd>
          </dl>
          {notices.map((notice) => (
            <div key={notice.factorId}>
              <h3>Notice of assignment: {notice.factorName}</h3>
              {notice.releasedOn ? (
                notice.factorId === buyer?.id ? (
                  <p className="late">
                    Released {dayFull(notice.releasedOn, today)}, but new invoices still remit to{" "}
                    {notice.factorName}. Update the remit-to below.
                  </p>
                ) : (
                  <p className="muted">Released {dayFull(notice.releasedOn, today)}. Remits to us again.</p>
                )
              ) : (
                <p className={notice.acknowledgedOn ? "muted" : "late"}>
                  {notice.acknowledgedOn
                    ? `Accepted ${dayFull(notice.acknowledgedOn, today)}.`
                    : notice.sentOn
                      ? `Sent ${dayFull(notice.sentOn, today)}, not accepted. ${name} may still pay us.`
                      : `Not sent. ${name} may still pay us.`}
                </p>
              )}
              {may("customers.setFactorNotice") && (
                <Opens
                  about={`to pay ${notice.factorName}`}
                  sheet={(close) => (
                    <NoticeSheet
                      id={id}
                      factorId={notice.factorId}
                      factorName={notice.factorName}
                      close={close}
                    />
                  )}
                >
                  Update notice
                </Opens>
              )}
            </div>
          ))}
          {may("customers.setFactoring") && (
            <div className="actions after">
              <Opens sheet={(close) => <ModeSheet id={id} name={name} close={close} />}>
                Change remit-to
              </Opens>
            </div>
          )}
        </Reading>
      </section>
      <NamedPapers notices={own.notices} />
    </>
  );
}

function NamedPapers({ notices }: { notices: Factoring["notices"] }) {
  const ids = notices
    .flatMap((notice) => [notice.documentId, notice.releaseDocumentId])
    .filter((id) => id !== null);
  return ids.length ? <NamedDocuments ids={ids} /> : null;
}

function ModeSheet({ id, name, close }: { id: string; name: string; close: () => void }) {
  const query = useCustomerFactoring(id, true);
  const factors = useFactors();
  const data = query.isFetchedAfterMount ? query.data : undefined;
  return (
    <ReadingSheet
      query={data ? factors : { ...query, data: undefined }}
      what={`Remit-to for ${name}`}
      close={close}
    >
      {data && factors.data && <ModeForm own={data} factors={factors.data} name={name} close={close} />}
    </ReadingSheet>
  );
}

function ModeForm(props: { own: Factoring; factors: Factor[]; name: string; close: () => void }) {
  const { factors, name, close } = props;
  const { client } = useInstall().session;
  const [own] = useState(props.own);
  const { typed, choice } = useBoxes({ mode: own.mode, factorId: own.factorId ?? "" });
  const [guard] = useState(() => openedOn("customer"));
  const save = useSaveAbout(READS, async (body: Body<"customers.setFactoring">, idempotencyKey) => {
    await guard(idempotencyKey, async () => {
      const now = await client.customers.factoring(own.customerId);
      return now.mode !== own.mode || now.factorId !== own.factorId;
    });
    return client.customers.setFactoring(own.customerId, body, { idempotencyKey });
  });
  const mode = typed("mode") as Factoring["mode"];
  const usual = factors.find((factor) => factor.isDefault);
  const names = Object.fromEntries(factors.map((factor) => [factor.id, factor.name]));
  return (
    <Sheet
      title={`Remit-to for ${name}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() =>
        save.mutate(
          { mode, factorId: mode === "factored" ? typed("factorId") || null : null },
          {
            onSuccess: () => {
              say("Saved. Applies to new invoices.");
              close();
            },
          },
        )
      }
    >
      {choice("mode", "Invoices", MODES)}
      {mode === "factored" &&
        (usual
          ? choice("factorId", "Factor", { "": `Default, ${usual.name}`, ...names })
          : choice("factorId", "Factor", names, "Choose one"))}
      <p className="muted">Applies to new invoices only.</p>
    </Sheet>
  );
}

function NoticeSheet(props: { id: string; factorId: string; factorName: string; close: () => void }) {
  const query = useCustomerFactoring(props.id, true);
  const data = query.isFetchedAfterMount ? query.data : undefined;
  return (
    <ReadingSheet
      query={{ ...query, data }}
      what={`Notice of assignment: ${props.factorName}`}
      close={props.close}
    >
      {data && (
        <NoticeForm {...props} was={data.notices.find((notice) => notice.factorId === props.factorId)} />
      )}
    </ReadingSheet>
  );
}

const DAYS = ["sentOn", "acknowledgedOn", "releasedOn"] as const;

function NoticeForm(props: {
  id: string;
  factorId: string;
  factorName: string;
  was: Factoring["notices"][number] | undefined;
  close: () => void;
}) {
  const { id, factorId, factorName, close } = props;
  const { client } = useInstall().session;
  const mayFile = useCan()("documents.create");
  const [was] = useState(props.was);
  const today = dayOf(Date.now());
  const boxes = useBoxes(Object.fromEntries(DAYS.map((name) => [name, was?.[name] ?? ""])));
  const [signed, setSigned] = useState<File[]>([]);
  const [release, setRelease] = useState<File[]>([]);
  const [guard] = useState(() => openedOn("notice"));
  const save = useSaveAbout(
    READS,
    async (
      { days }: { days: Body<"customers.setFactorNotice">; files: string[][] },
      idempotencyKey: string,
    ) => {
      await guard(idempotencyKey, async () => {
        const now = (await client.customers.factoring(id)).notices.find((n) => n.factorId === factorId);
        return DAYS.some((name) => name in days && (now?.[name] ?? null) !== (was?.[name] ?? null));
      });
      const file = async (pages: File[], type: "notice_of_assignment" | "letter_of_release") =>
        (
          await client.documents.create(
            { metadata: { type, links: [{ kind: "customer", id }] }, pages },
            { idempotencyKey: `${idempotencyKey}-${type}` },
          )
        ).id;
      return client.customers.setFactorNotice(
        id,
        factorId,
        {
          ...days,
          ...(signed.length ? { documentId: await file(signed, "notice_of_assignment") } : {}),
          ...(release.length ? { releaseDocumentId: await file(release, "letter_of_release") } : {}),
        },
        { idempotencyKey },
      );
    },
  );
  return (
    <Sheet
      title={`Notice of assignment: ${factorName}`}
      submit="Save"
      busy={save.isPending}
      problem={save.error?.message}
      close={close}
      onSubmit={() => {
        const days = Object.fromEntries(
          DAYS.filter(boxes.changed).map((name) => [name, boxes.typed(name) || null]),
        );
        if (!Object.keys(days).length && !signed.length && !release.length) return close();
        save.mutate({ days, files: [fileNames(signed), fileNames(release)] }, { onSuccess: close });
      }}
    >
      <p className="muted">
        Notice of assignment directing payment to {factorName}. Until accepted, the customer may still pay us.
      </p>
      <div className="pair">
        {boxes.day("sentOn", "Sent on", { max: today, required: !!boxes.typed("acknowledgedOn") })}
        {boxes.day("acknowledgedOn", "Accepted on", { min: boxes.typed("sentOn"), max: today })}
      </div>
      {mayFile && <ScanBox label="Signed notice" onChange={setSigned} />}
      {boxes.day("releasedOn", "Released on", { min: boxes.typed("sentOn"), max: today })}
      {mayFile && boxes.typed("releasedOn") && <ScanBox label="Release letter" onChange={setRelease} />}
    </Sheet>
  );
}
